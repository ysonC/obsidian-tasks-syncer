import type { TaskItem } from "./types";

export function normalizedTitle(title: string): string {
	return title.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export type TaskMatch =
	| { status: "none" }
	| { status: "matched"; task: TaskItem }
	| { status: "ambiguous"; matches: number };

/** Title matching is only a duplicate guard; ambiguous remote identity fails closed. */
export function matchRemoteTask(tasks: readonly TaskItem[], title: string): TaskMatch {
	const key = normalizedTitle(title);
	const matches = tasks.filter(task => normalizedTitle(task.title) === key);
	if (matches.length === 0) return { status: "none" };
	if (matches.length > 1) return { status: "ambiguous", matches: matches.length };
	return { status: "matched", task: matches[0] };
}

export function noteIdentity(title: string, provider: string, list: string, path: string) {
	const marker = /[ \t]+\^(sync-[a-zA-Z0-9-]+)$/.exec(title);
	if (!marker) return { title, key: undefined };
	return {
		title: title.slice(0, marker.index),
		key: "task-syncer:" + JSON.stringify([provider, list, path, marker[1]]),
	};
}

export function matchLinkedTask(tasks: readonly TaskItem[], id: unknown): TaskMatch {
	if (id == null) return { status: "none" };
	const task = tasks.find(item => item.id === id);
	if (!task) throw new Error("Linked task unavailable. Check the remote list before assigning a new block ID.");
	return { status: "matched", task };
}
