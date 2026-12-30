import { TIMETABLE_IMPORT_PROMPT } from '$lib/utils/courseImport';
import type { AllowedTimetableImageMime } from './timetableImage';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_FALLBACK_MODELS = [
	'gemini-3.5-flash-lite',
	'gemini-3.1-flash-lite'
] as const;
const PER_MODEL_TIMEOUT_MS = 18_000;
const RETRYABLE_STATUS_CODES = new Set([404, 429, 500, 502, 503, 504]);

export function resolveGeminiModelChain(primaryModel?: string): string[] {
	const clean = (m: string) => m.trim().replace(/^models\//, '');
	const seen = new Set<string>();
	const chain: string[] = [];
	for (const raw of [primaryModel ?? DEFAULT_GEMINI_MODEL, ...DEFAULT_GEMINI_FALLBACK_MODELS]) {
		const model = clean(raw);
		if (model && !seen.has(model)) {
			seen.add(model);
			chain.push(model);
		}
	}
	return chain;
}

export class TimetableParseError extends Error {
	readonly status: number;

	constructor(message: string, status = 502) {
		super(message);
		this.name = 'TimetableParseError';
		this.status = status;
	}
}

export function buildGeminiRequestBody(params: {
	base64Data: string;
	mimeType: AllowedTimetableImageMime;
}) {
	return {
		contents: [
			{
				parts: [
					{ text: TIMETABLE_IMPORT_PROMPT },
					{
						inlineData: {
							mimeType: params.mimeType,
							data: params.base64Data
						}
					}
				]
			}
		],
		generationConfig: {
			responseMimeType: 'application/json'
		}
	};
}

interface GeminiResponsePayload {
	candidates?: Array<{
		finishReason?: string;
		content?: {
			parts?: Array<{ text?: string }>;
		};
	}>;
	promptFeedback?: {
		blockReason?: string;
	};
	error?: {
		message?: string;
	};
}

export function extractGeminiText(payload: GeminiResponsePayload | null | undefined): string {
	const parts = payload?.candidates?.[0]?.content?.parts;
	if (!Array.isArray(parts)) return '';
	return parts
		.map((part) => (typeof part?.text === 'string' ? part.text : ''))
		.join('')
		.trim();
}

export async function parseTimetableImageWithGemini(params: {
	bytes: Uint8Array;
	mimeType: AllowedTimetableImageMime;
	apiKey: string;
	model?: string;
	fetchImpl?: typeof fetch;
}): Promise<string> {
	const apiKey = params.apiKey.trim();
	if (!apiKey) {
		throw new TimetableParseError("Timetable scanning isn't configured yet.", 503);
	}

	const models = resolveGeminiModelChain(params.model);
	const fetchFn = params.fetchImpl ?? fetch;
	const requestBody = JSON.stringify(
		buildGeminiRequestBody({
			base64Data: Buffer.from(params.bytes).toString('base64'),
			mimeType: params.mimeType
		})
	);

	let lastError: TimetableParseError | null = null;

	for (let i = 0; i < models.length; i += 1) {
		const model = models[i]!;
		const isLast = i === models.length - 1;
		const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), PER_MODEL_TIMEOUT_MS);

		let response: Response;
		try {
			response = await fetchFn(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-goog-api-key': apiKey
				},
				body: requestBody,
				signal: controller.signal
			});
		} catch (err) {
			if (err instanceof Error && err.name === 'AbortError') {
				lastError = new TimetableParseError(
					'Reading the timetable took too long. Please try again.',
					504
				);
			} else {
				lastError = new TimetableParseError(
					'Could not reach the timetable reader. Please try again.',
					502
				);
			}
			if (!isLast) continue;
			throw lastError;
		} finally {
			clearTimeout(timer);
		}

		const payload = (await response.json().catch(() => null)) as GeminiResponsePayload | null;

		if (!response.ok) {
			if (response.status === 401 || response.status === 403) {
				throw new TimetableParseError("Timetable scanning isn't configured properly.", 502);
			}
			if (response.status === 429) {
				lastError = new TimetableParseError(
					'Scanning is busy right now. Please try again in a minute.',
					429
				);
			} else {
				lastError = new TimetableParseError(
					payload?.error?.message
						? 'Could not read that timetable photo. Try a clearer image.'
						: `Timetable reading failed (${response.status}).`,
					502
				);
			}
			if (!isLast && RETRYABLE_STATUS_CODES.has(response.status)) continue;
			throw lastError;
		}

		if (payload?.promptFeedback?.blockReason) {
			throw new TimetableParseError(
				'Could not process that image. Please try another photo.',
				422
			);
		}

		const text = extractGeminiText(payload);
		if (!text) {
			throw new TimetableParseError('No courses were detected. Try a clearer photo.', 422);
		}

		return text;
	}

	throw (
		lastError ??
		new TimetableParseError('Could not read that timetable photo. Please try again.', 502)
	);
}
