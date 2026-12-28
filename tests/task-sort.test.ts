import { describe, expect, it } from "vitest";
import { sortTasksForSidebar } from "../src/task-sort";
import { TaskItem } from "../src/types";

function task(id: string, dueDate?: string, status: "open" | "completed" = "open"): TaskItem {
	return { id, listId: "list", title: id, status, ...(dueDate ? { dueDate } : {}) };
}

describe("sidebar task sorting", () => {
	it("orders overdue tasks oldest first, then today, upcoming and undated", () => {
		const tasks = [
			task("undated"),
			task("later", "2026-07-20T00:00:00+0000"),
			task("overdue", "2026-07-16T00:00:00+0000"),
			task("today", "2026-07-17"),
			task("oldest", "2026-06-30"),
			task("next", "2026-07-18T00:00:00+0000"),
		];

		expect(sortTasksForSidebar(tasks, true).map(item => item.id))
			.toEqual(["oldest", "overdue", "today", "next", "later", "undated"]);
	});

	it("preserves provider order when sorting is off and for equal dates", () => {
		const tasks = [task("later", "2026-07-20"), task("b", "2026-07-01"), task("a", "2026-07-01")];
		expect(sortTasksForSidebar(tasks, true).map(item => item.id)).toEqual(["b", "a", "later"]);
		expect(sortTasksForSidebar(tasks, false).map(item => item.id)).toEqual(["later", "b", "a"]);
	});

	it("keeps completed tasks below open tasks", () => {
		const tasks = [
			task("completed-next", "2026-07-18T00:00:00+0000", "completed"),
			task("open-later", "2026-07-20T00:00:00+0000"),
		];

		expect(sortTasksForSidebar(tasks, true).map(item => item.id))
			.toEqual(["open-later", "completed-next"]);
	});
});
