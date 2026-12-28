import type { TaskItem } from "./types";

/** Keep open tasks first, then sort each group by earliest calendar date, undated last. */
export function sortTasksForSidebar(
	tasks: readonly TaskItem[],
	sortByDueDate: boolean,
): TaskItem[] {
	return tasks.slice().sort((a, b) => {
		if (a.status !== b.status) return a.status === "completed" ? 1 : -1;
		if (!sortByDueDate) return 0;

		const aDate = a.dueDate?.slice(0, 10);
		const bDate = b.dueDate?.slice(0, 10);
		if (!aDate) return bDate ? 1 : 0;
		if (!bDate) return -1;
		return aDate.localeCompare(bDate);
	});
}
