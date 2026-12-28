import type { ProviderId } from "./types";

const pending = new Map<string, Promise<void>>();

/** Serialize the full read/check/write cycle, including retries after failed pushes. */
export async function queuePush<T>(
	{ provider, listId }: { provider: ProviderId; listId: string },
	work: () => Promise<T>,
): Promise<T> {
	const key = JSON.stringify([provider, listId]);
	const previous = pending.get(key);
	let release!: () => void;
	const current = new Promise<void>(resolve => { release = resolve; });
	pending.set(key, current);
	try {
		if (previous) await previous;
		return await work();
	} finally {
		release();
		if (pending.get(key) === current) pending.delete(key);
	}
}
