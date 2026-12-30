import { describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_GEMINI_MODEL,
	TimetableParseError,
	buildGeminiRequestBody,
	extractGeminiText,
	parseTimetableImageWithGemini,
	resolveGeminiModelChain
} from './timetableParser';

const WEBP_BYTES = new Uint8Array([
	0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50
]);

describe('Gemini timetable parser', () => {
	it('builds a JSON-mode inline image request using the shared import prompt', () => {
		const body = buildGeminiRequestBody({
			base64Data: 'QUJD',
			mimeType: 'image/webp'
		});
		expect(body.generationConfig.responseMimeType).toBe('application/json');
		expect(body.contents[0]?.parts[1]).toEqual({
			inlineData: {
				mimeType: 'image/webp',
				data: 'QUJD'
			}
		});
		expect(body.contents[0]?.parts[0]?.text).toContain('"courses"');
	});

	it('dedupes the model fallback chain starting with the requested model', () => {
		expect(resolveGeminiModelChain()).toEqual([DEFAULT_GEMINI_MODEL, 'gemini-3.1-flash-lite']);
		expect(resolveGeminiModelChain('models/gemini-3.8-flash')).toEqual([
			'gemini-3.8-flash',
			'gemini-3.5-flash-lite',
			'gemini-3.1-flash-lite'
		]);
		expect(resolveGeminiModelChain('gemini-3.1-flash-lite')).toEqual([
			'gemini-3.1-flash-lite',
			'gemini-3.5-flash-lite'
		]);
	});

	it('extracts multi-part text safely', () => {
		expect(
			extractGeminiText({
				candidates: [{ content: { parts: [{ text: '{"courses":' }, { text: '[]}' }] } }]
			})
		).toBe('{"courses":[]}');
		expect(extractGeminiText({})).toBe('');
	});

	it('falls back to the next model on 503 and returns clean errors on 429 or empty responses', async () => {
		const fallbackFetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ error: { message: 'High demand' } }), { status: 503 })
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						candidates: [{ content: { parts: [{ text: '{"courses":[]}' }] } }]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);
		const text = await parseTimetableImageWithGemini({
			bytes: WEBP_BYTES,
			mimeType: 'image/webp',
			apiKey: 'test-key',
			model: 'gemini-3.8-flash',
			fetchImpl: fallbackFetch as unknown as typeof fetch
		});
		expect(text).toBe('{"courses":[]}');
		expect(fallbackFetch).toHaveBeenNthCalledWith(
			1,
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
			expect.objectContaining({
				method: 'POST',
				headers: expect.objectContaining({ 'x-goog-api-key': 'test-key' })
			})
		);
		expect(fallbackFetch).toHaveBeenNthCalledWith(
			2,
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
			expect.any(Object)
		);

		const rateLimitFetch = vi.fn(async () => new Response('{}', { status: 429 }));
		await expect(
			parseTimetableImageWithGemini({
				bytes: WEBP_BYTES,
				mimeType: 'image/webp',
				apiKey: 'test-key',
				fetchImpl: rateLimitFetch as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			name: 'TimetableParseError',
			status: 429
		} satisfies Partial<TimetableParseError>);

		const emptyFetch = vi.fn(
			async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 })
		);
		await expect(
			parseTimetableImageWithGemini({
				bytes: WEBP_BYTES,
				mimeType: 'image/webp',
				apiKey: 'test-key',
				fetchImpl: emptyFetch as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			name: 'TimetableParseError',
			status: 422
		} satisfies Partial<TimetableParseError>);
	});
});
