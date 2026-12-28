import { updateManagedTaskSection, GENERATED_START } from "../src/task-organizer";
import { expect, it, vi } from "vitest";
import { pushNote } from "../src/note-push";
import type { TaskItem } from "../src/types";

it("uses the saved link after both titles change, even with a conflicting title", async () => {
	const links = new Map<string, string>();
	const tasks: TaskItem[] = [];
	const service = {
		fetchTasks: async () => tasks,
		createTask: vi.fn(async (listId: string, { title }: { title: string }) => {
			const item: TaskItem = { listId, title, id: "original", status: "open" };
			tasks.push(item);
			return item;
		}),
		completeTask: vi.fn(),
	};
	const context = {
		provider: "ticktick" as const, listId: "list", service,
		loadLink: (key: string) => links.get(key),
		saveLink: (key: string, id: string) => links.set(key, id),
		assertCurrent: vi.fn(), written: vi.fn(), refresh: vi.fn(),
	};
	await pushNote("- [ ] Deploy ^sync-prod", "a.md", context);
	expect(tasks[0].title).toBe("Deploy");
	tasks[0].title = "Remote rename";
	tasks.push({ ...tasks[0], title: "Ship", id: "other" });
	await pushNote("- [x] Ship ^sync-prod", "a.md", context);
	expect(service.createTask).toHaveBeenCalledOnce();
	expect(service.completeTask).toHaveBeenCalledWith("list", "original");
});

function fixture() {
	const links = new Map<string, string>();
	const tasks: TaskItem[] = [];
	const service = {
		fetchTasks: vi.fn(async () => structuredClone(tasks)),
		createTask: vi.fn(async (listId: string, { title }: { title: string }) => {
			const item: TaskItem = { listId, title, id: String(tasks.length + 1), status: "open" };
			tasks.push(item);
			return item;
		}),
		completeTask: vi.fn(async (_list: string, id: string) => {
			const item = tasks.find(task => task.id === id);
			if (!item) throw new Error("Missing task");
			item.status = "completed";
		}),
	};
	const context = {
		provider: "ticktick" as const, listId: "list", service,
		loadLink: (key: string) => links.get(key),
		saveLink: (key: string, id: string) => links.set(key, id),
		assertCurrent: vi.fn(), written: vi.fn(), refresh: vi.fn(),
	};
	return { tasks, service, context, push: (text: string, path = "a.md") => pushNote(text, path, context) };
}

it.each(["Ship", "Ship ^sync-prod"])("serializes concurrent pushes of %s", async title => {
	const { push, tasks, service } = fixture();
	await Promise.all([push("- [ ] " + title), push("- [x] " + title), push("- [x] " + title)]);
	expect(tasks).toHaveLength(1);
	expect(tasks[0].status).toBe("completed");
	expect(service.completeTask).toHaveBeenCalledOnce();
});

it("releases the queue after a partial failure and retries using the saved ID", async () => {
	const { push, tasks, service } = fixture();
	service.completeTask.mockRejectedValueOnce(new Error("offline"));
	const note = "- [x] Ship ^sync-prod";
	const first = push(note);
	const retry = push(note);
	await expect(first).rejects.toThrow(/offline/);
	await expect(retry).resolves.toMatchObject({ created: 0, completed: 1 });
	expect(tasks).toHaveLength(1);
});

it("skips organized copies but pushes handwritten tasks on both sides", async () => {
	const { push, tasks } = fixture();
	const original = "- [ ] Ship ^sync-prod";
	await push(original);
	const generated = updateManagedTaskSection("- [ ] Before", original + "\n- [x] Ship");
	await push(generated + "- [ ] After", "Tasks List.md");
	expect(tasks.map(t => t.title)).toEqual(["Ship", "Before", "After"]);
	expect(tasks[0].status).toBe("open");
});

it("does not contact the provider for generated-only notes or corrupt markers", async () => {
	const { push, service } = fixture();
	await expect(push(updateManagedTaskSection("", "- [ ] Ship ^sync-prod"), "Tasks List.md"))
		.rejects.toThrow(/Generated sections/);
	await expect(push(GENERATED_START + "\n- [x] Ship")).rejects.toThrow(/markers/);
	expect(service.fetchTasks).not.toHaveBeenCalled();
});

it.each([true, false])("keeps linked and title-matched tasks distinct, tagged first = %s", async first => {
	const { push, tasks, service } = fixture();
	const tagged = "- [ ] Ship ^sync-prod";
	await push(tagged);
	const note = [tagged, "- [x] SHIP"];
	if (!first) note.reverse();
	await push(note.join("\n"));
	await push(note.join("\n"));
	expect(tasks.map(t => t.status)).toEqual(["open", "completed"]);
	expect(service.completeTask).toHaveBeenCalledExactlyOnceWith("list", "2");
});

it("reserves a linked ID in other notes, including after a remote rename", async () => {
	const { push, tasks } = fixture();
	await push("- [ ] Ship ^sync-prod");
	tasks[0].title = "Release";
	await push("- [x] Release", "other.md");
	expect(tasks.map(t => t.status)).toEqual(["open", "completed"]);
});

it("backfills existing links before resolving an earlier untagged checkbox", async () => {
	const { context, push, tasks } = fixture();
	tasks.push({ id: "1", title: "Ship", listId: "list", status: "open" });
	context.saveLink('task-syncer:["ticktick","list","a.md","sync-prod"]', "1");
	await push("- [x] Ship\n- [ ] Ship ^sync-prod");
	expect(tasks.map(t => t.status)).toEqual(["open", "completed"]);
});
