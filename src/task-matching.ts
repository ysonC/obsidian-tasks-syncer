import type { TaskItem } from "./types";

export function normalizedTitle(title: string): string {
	return title.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export type TaskMatch =
	| { status: "none" }
	| { status: "matched"; task: TaskItem }
	| { status: "ambiguous"; matches: number };

export function indexRemoteTasks(tasks: readonly TaskItem[], reserved: ReadonlySet<string> = new Set()) {
	const byId = new Map<string, TaskItem>();
	const byTitle = new Map<string, TaskItem[]>();
	for (const task of tasks) {
		byId.set(task.id, task);
		if (reserved.has(task.id)) continue;
		const key = normalizedTitle(task.title);
		const group = byTitle.get(key);
		if (group) group.push(task);
		else byTitle.set(key, [task]);
	}
	return {
		byId,
		match(title: string): TaskMatch {
			const matches = byTitle.get(normalizedTitle(title));
			if (!matches) return { status: "none" };
			if (matches.length > 1) return { status: "ambiguous", matches: matches.length };
			return { status: "matched", task: matches[0] };
		},
	};
}

export function matchRemoteTask(tasks: readonly TaskItem[], title: string): TaskMatch {
	return indexRemoteTasks(tasks).match(title);
}

export function noteIdentity(title: string, provider: string, list: string, path: string) {
	const marker = /[ \t]+\^(sync-[a-zA-Z0-9-]+)$/.exec(title);
	if (!marker) return { title, key: undefined };
	return {
		title: title.slice(0, marker.index),
		key: "task-syncer:" + JSON.stringify([provider, list, path, marker[1]]),
	};
}

export function matchLinkedTask(tasks: ReadonlyMap<string, TaskItem>, id: unknown): TaskMatch {
	if (id == null) return { status: "none" };
	const task = typeof id === "string" && tasks.get(id);
	if (!task) throw new Error("Linked task unavailable. Check the remote list before assigning a new block ID.");
	return { status: "matched", task };
}
