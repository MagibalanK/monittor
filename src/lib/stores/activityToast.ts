import { writable } from 'svelte/store';

export interface ActivityToastMessage {
	message: string;
	/** Distinguishes repeated identical messages so each show restarts the toast. */
	id: number;
}

export const activityToast = writable<ActivityToastMessage | null>(null);

let nextId = 0;

export function showActivityToast(message: string): void {
	activityToast.set({ message, id: ++nextId });
}
