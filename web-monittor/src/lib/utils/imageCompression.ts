export const MAX_TIMETABLE_UPLOAD_BYTES = 1024 * 1024; // 1 MiB
export const TARGET_TIMETABLE_BYTES = 450 * 1024; // 450 KiB soft target for crisp text
export const DEFAULT_MAX_LONG_EDGE = 1800;
export const FALLBACK_MAX_LONG_EDGE = 1400;

export const COMPRESSION_LADDER: ReadonlyArray<{ maxEdge: number; quality: number }> = [
	{ maxEdge: DEFAULT_MAX_LONG_EDGE, quality: 0.82 },
	{ maxEdge: DEFAULT_MAX_LONG_EDGE, quality: 0.74 },
	{ maxEdge: DEFAULT_MAX_LONG_EDGE, quality: 0.65 },
	{ maxEdge: DEFAULT_MAX_LONG_EDGE, quality: 0.56 },
	{ maxEdge: FALLBACK_MAX_LONG_EDGE, quality: 0.72 },
	{ maxEdge: FALLBACK_MAX_LONG_EDGE, quality: 0.6 }
];

const SUPPORTED_PASSTHROUGH_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);

export interface CompressedTimetableImage {
	blob: Blob;
	mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
	width: number;
	height: number;
}

export function fitDimensionsWithinMaxEdge(
	width: number,
	height: number,
	maxEdge: number
): { width: number; height: number } {
	if (width <= 0 || height <= 0) return { width: 1, height: 1 };
	const longEdge = Math.max(width, height);
	if (longEdge <= maxEdge) {
		return { width: Math.round(width), height: Math.round(height) };
	}
	const scale = maxEdge / longEdge;
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

export function shouldKeepOriginalImage(params: {
	originalMime: string;
	originalSize: number;
	originalWidth: number;
	originalHeight: number;
	bestCompressedSize: number;
}): boolean {
	if (!SUPPORTED_PASSTHROUGH_MIMES.has(params.originalMime)) return false;
	if (params.originalSize > TARGET_TIMETABLE_BYTES) return false;
	if (Math.max(params.originalWidth, params.originalHeight) > DEFAULT_MAX_LONG_EDGE) return false;
	return params.originalSize <= params.bestCompressedSize;
}

async function decodeImageSource(
	file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
	if (typeof createImageBitmap === 'function') {
		try {
			const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
			return {
				width: bitmap.width,
				height: bitmap.height,
				draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
				close: () => bitmap.close()
			};
		} catch {
			// Fall back to HTMLImageElement below for browsers/formats where options fail.
		}
	}

	const url = URL.createObjectURL(file);
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.onload = () => resolve(el);
			el.onerror = () => reject(new Error('Could not decode the selected image.'));
			el.src = url;
		});
		return {
			width: img.naturalWidth || img.width,
			height: img.naturalHeight || img.height,
			draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
			close: () => URL.revokeObjectURL(url)
		};
	} catch (err) {
		URL.revokeObjectURL(url);
		throw err;
	}
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), mimeType, quality);
	});
}

async function encodeCandidate(
	source: Awaited<ReturnType<typeof decodeImageSource>>,
	maxEdge: number,
	quality: number,
	preferredMime: 'image/webp' | 'image/jpeg'
): Promise<CompressedTimetableImage | null> {
	const { width, height } = fitDimensionsWithinMaxEdge(source.width, source.height, maxEdge);
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;

	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = 'high';
	// Fill white background before JPEG fallback so transparent PNG timetables stay legible.
	if (preferredMime === 'image/jpeg') {
		ctx.fillStyle = 'white';
		ctx.fillRect(0, 0, width, height);
	}
	source.draw(ctx, width, height);

	let blob = await canvasToBlob(canvas, preferredMime, quality);
	if (!blob) return null;

	// Some browsers silently fall back to PNG if WebP encoding isn't supported.
	if (preferredMime === 'image/webp' && blob.type !== 'image/webp') {
		ctx.fillStyle = 'white';
		ctx.fillRect(0, 0, width, height);
		source.draw(ctx, width, height);
		blob = await canvasToBlob(canvas, 'image/jpeg', quality);
		if (!blob) return null;
	}

	const mimeType =
		blob.type === 'image/webp' || blob.type === 'image/jpeg' || blob.type === 'image/png'
			? blob.type
			: preferredMime;

	return { blob, mimeType, width, height };
}

/**
 * Compresses a timetable photo or screenshot client-side so text stays sharp
 * while keeping database payloads small (WebP preferred, JPEG fallback, <= 1 MiB).
 */
export async function compressTimetableImage(file: File): Promise<CompressedTimetableImage> {
	if (!file.type.startsWith('image/')) {
		throw new Error('Please choose an image file.');
	}

	const source = await decodeImageSource(file);
	try {
		let best: CompressedTimetableImage | null = null;
		let preferredMime: 'image/webp' | 'image/jpeg' = 'image/webp';

		for (const step of COMPRESSION_LADDER) {
			const candidate = await encodeCandidate(source, step.maxEdge, step.quality, preferredMime);
			if (!candidate) continue;
			if (preferredMime === 'image/webp' && candidate.mimeType !== 'image/webp') {
				preferredMime = 'image/jpeg';
			}
			if (!best || candidate.blob.size < best.blob.size) {
				best = candidate;
			}
			if (candidate.blob.size <= TARGET_TIMETABLE_BYTES) {
				best = candidate;
				break;
			}
		}

		if (!best) {
			throw new Error('Could not compress the selected image.');
		}

		if (
			shouldKeepOriginalImage({
				originalMime: file.type,
				originalSize: file.size,
				originalWidth: source.width,
				originalHeight: source.height,
				bestCompressedSize: best.blob.size
			})
		) {
			return {
				blob: file,
				mimeType: file.type as CompressedTimetableImage['mimeType'],
				width: Math.round(source.width),
				height: Math.round(source.height)
			};
		}

		if (best.blob.size > MAX_TIMETABLE_UPLOAD_BYTES) {
			throw new Error('Image is still over 1 MB after compression. Try cropping it or using a clearer screenshot.');
		}

		return best;
	} finally {
		source.close();
	}
}
