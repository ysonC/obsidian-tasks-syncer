import { describe, expect, it } from "vitest";
import { matchRemoteTask, noteIdentity, matchLinkedTask } from "../src/task-matching";
import type { TaskItem } from "../src/types";

const task = (id: string, title: string, status: "open" | "completed" = "open"): TaskItem => ({ id, listId: "list", title, status });

describe("remote task matching", () => {
	it("refuses duplicate normalized titles instead of choosing one", () => {
		expect(matchRemoteTask([task("1", "Deploy"), task("2", " deploy  ")], " DEPLOY ")).toEqual({ status: "ambiguous", matches: 2 });
	});
	it("returns the one unique normalized match", () => {
		expect(matchRemoteTask([task("1", "Deploy")], " deploy ")).toEqual({ status: "matched", task: task("1", "Deploy") });
	});
	it("reports no match", () => {
		expect(matchRemoteTask([task("1", "Deploy")], "Ship")).toEqual({ status: "none" });
	});
});

it("binds explicit IDs across title changes and isolates lists", () => {
	const key = noteIdentity("Deploy ^sync-prod", "microsoft", "a", "note.md").key;
	expect(key).toBeTruthy();
	expect(noteIdentity("Ship ^sync-prod", "microsoft", "a", "note.md")).toEqual({ title: "Ship", key });
	expect(noteIdentity("Ship ^sync-prod", "microsoft", "b", "note.md").key).not.toBe(key);
	const items = [task("1", "Deploy"), task("2", "Ship")];
	expect(matchLinkedTask(items, "1")).toEqual({ status: "matched", task: items[0] });
	expect(matchLinkedTask(items, null)).toEqual({ status: "none" });
	expect(() => matchLinkedTask(items, "3")).toThrow(/unavailable/);
});
