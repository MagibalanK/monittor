import {
	deleteCachedNativeTimetableImage,
	getCachedNativeTimetableImage,
	saveCachedNativeTimetableImage
} from './autoAttendance';
import { isNativeAndroid } from './platform';

const IDB_NAME = 'monittor-timetable-cache';
const IDB_STORE = 'images';
const IDB_VERSION = 1;

interface CachedWebRecord {
	semesterId: string;
	version: string;
	mimeType: string;
	blob: Blob;
}

function base64ToBlob(dataBase64: string, mimeType: string): Blob {
	const binary = atob(dataBase64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return new Blob([bytes], { type: mimeType });
}

function blobToBase64(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onloadend = () => {
			const result = typeof reader.result === 'string' ? reader.result : '';
			const comma = result.indexOf(',');
			resolve(comma >= 0 ? result.slice(comma + 1) : result);
		};
		reader.onerror = () => reject(reader.error ?? new Error('Failed to encode image.'));
		reader.readAsDataURL(blob);
	});
}

function openCacheDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return Promise.resolve(null);
	return new Promise((resolve) => {
		try {
			const req = indexedDB.open(IDB_NAME, IDB_VERSION);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (!db.objectStoreNames.contains(IDB_STORE)) {
					db.createObjectStore(IDB_STORE, { keyPath: 'semesterId' });
				}
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

export async function getCachedTimetableImage(
	semesterId: string,
	version: string
): Promise<Blob | null> {
	if (!semesterId || !version) return null;

	if (isNativeAndroid()) {
		const cached = await getCachedNativeTimetableImage(semesterId, version);
		if (!cached) return null;
		try {
			return base64ToBlob(cached.dataBase64, cached.mimeType);
		} catch {
			return null;
		}
	}

	const db = await openCacheDb();
	if (!db) return null;
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, 'readonly');
			const req = tx.objectStore(IDB_STORE).get(semesterId);
			req.onsuccess = () => {
				const record = req.result as CachedWebRecord | undefined;
				if (record && record.version === version && record.blob instanceof Blob) {
					resolve(record.blob);
				} else {
					resolve(null);
				}
			};
			req.onerror = () => resolve(null);
			tx.oncomplete = () => db.close();
		} catch {
			db.close();
			resolve(null);
		}
	});
}

export async function saveCachedTimetableImage(params: {
	semesterId: string;
	version: string;
	blob: Blob;
}): Promise<void> {
	const { semesterId, version, blob } = params;
	if (!semesterId || !version) return;
	const mimeType = blob.type || 'image/webp';

	if (isNativeAndroid()) {
		try {
			const dataBase64 = await blobToBase64(blob);
			await saveCachedNativeTimetableImage({
				semesterId,
				version,
				mimeType,
				dataBase64
			});
		} catch {
			// Ignore local cache write errors; image still displays from memory.
		}
		return;
	}

	const db = await openCacheDb();
	if (!db) return;
	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, 'readwrite');
			const record: CachedWebRecord = { semesterId, version, mimeType, blob };
			tx.objectStore(IDB_STORE).put(record);
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}

export async function deleteCachedTimetableImage(semesterId: string): Promise<void> {
	if (!semesterId) return;

	if (isNativeAndroid()) {
		await deleteCachedNativeTimetableImage(semesterId);
		return;
	}

	const db = await openCacheDb();
	if (!db) return;
	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, 'readwrite');
			tx.objectStore(IDB_STORE).delete(semesterId);
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}

export async function clearWebTimetableImageCache(): Promise<void> {
	const db = await openCacheDb();
	if (!db) return;
	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, 'readwrite');
			tx.objectStore(IDB_STORE).clear();
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}
