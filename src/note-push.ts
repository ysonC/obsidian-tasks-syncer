import { withoutManagedTasks } from "./task-organizer";
import { queuePush } from "./push-queue";
import { parseMarkdownTasks } from "./markdown-tasks";
import { indexRemoteTasks, normalizedTitle, noteIdentity, matchLinkedTask } from "./task-matching";
import type { ProviderId, TaskService } from "./types";

interface PushContext {
	provider: ProviderId;
	listId: string;
	service: Pick<TaskService, "fetchTasks" | "createTask" | "completeTask">;
	assertCurrent(): void;
	loadLink(key: string): unknown;
	saveLink(key: string, id: string): void;
	written(): void;
	refresh(): Promise<void>;
}

export function pushNote(content: string, path: string, context: PushContext) {
	return queuePush(context, () => executeNotePush(content, path, context));
}

async function executeNotePush(content: string, path: string, context: PushContext) {
	const noteTasks = parseMarkdownTasks(withoutManagedTasks(content)).map(task => ({
		...task,
		...noteIdentity(task.title, context.provider, context.listId, path),
	}));
	const keys = noteTasks.flatMap(task => task.key ? [task.key] : []);
	if (new Set(keys).size !== keys.length) throw new Error("Duplicate sync block ID in note.");
	if (!noteTasks.length)
		throw new Error("No tasks to push. Generated sections are skipped.");
	context.assertCurrent();
	const existing = await context.service.fetchTasks(context.listId, true);
	context.assertCurrent();
	// Reverse links protect tagged tasks even when pushing a different note.
	const ownerKey = (id: string) => "task-syncer:owner:" + JSON.stringify([context.provider, context.listId, id]);
	const reserved = new Set<string>();
	for (const key of keys) {
		const id = context.loadLink(key);
		if (typeof id !== "string") continue;
		reserved.add(id);
		// Backfill links created before reverse lookups were available.
		if (context.loadLink(ownerKey(id)) == null) context.saveLink(ownerKey(id), key);
	}
	for (const task of existing) {
		if (context.loadLink(ownerKey(task.id)) != null) reserved.add(task.id);
	}
	const index = indexRemoteTasks(existing, reserved);
	const plan = new Map<string, { title: string; key?: string; id?: string; complete: boolean; line: number }>();
	for (const task of noteTasks) {
		const found = task.key
			? matchLinkedTask(index.byId, context.loadLink(task.key))
			: index.match(task.title);
		if (found.status === "ambiguous")
			throw new Error(`Multiple remote matches on line ${task.line + 1}. Nothing was pushed.`);
		const remote = found.status === "matched" ? found.task : undefined;
		const complete = task.completed && remote?.status !== "completed";
		if (remote && !complete) continue;
		const key = remote ? "id:" + remote.id : task.key ?? "title:" + normalizedTitle(task.title);
		const prior = plan.get(key);
		if (prior) prior.complete ||= complete;
		else plan.set(key, { ...task, id: remote?.id, complete });
	}

	const summary = { created: 0, completed: 0, skipped: noteTasks.length - plan.size };
	let processed = 0;
	for (const task of plan.values()) {
		try {
			context.assertCurrent();
			let id = task.id;
			if (!id) {
				const made = await context.service.createTask(context.listId, { title: task.title });
				id = made.id;
				summary.created++;
				context.written();
				if (task.key) {
					context.saveLink(task.key, id);
					context.saveLink(ownerKey(id), task.key);
				}
				context.assertCurrent();
			}
			if (task.complete) {
				await context.service.completeTask(context.listId, id);
				summary.completed++;
				context.written();
				context.assertCurrent();
			}
			processed++;
		} catch (error) {
			let refreshWarning = "";
			try {
				context.assertCurrent();
				await context.refresh();
			} catch {
				refreshWarning = " Cache not refreshed.";
			}
			const reason = error instanceof Error ? error.message : "Unknown error";
			throw new Error(`Push stopped at line ${task.line + 1}. ${summary.created} created, ${summary.completed} completed, ${summary.skipped} skipped, ${plan.size - processed - 1} remaining. ${reason}${refreshWarning}`);
		}
	}
	return summary;
}
