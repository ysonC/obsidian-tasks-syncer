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
