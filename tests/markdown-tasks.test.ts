import { expect, it } from "vitest";
import { parseMarkdownTasks } from "../src/markdown-tasks";

it("never takes a title from the next line or a fenced example", () => {
	const note = "- [ ] \r\nPrivate\n- [x]\nSecret\n~~~~js\n- [ ] example\n~~~\n- [ ] hidden\n~~~~\n- [X] ok";
	for (const nested of [true, false])
		expect(parseMarkdownTasks(note, nested)).toEqual([{ title: "ok", completed: true, line: 9 }]);
});

it("includes nested tasks only for organization", () => {
	expect(parseMarkdownTasks("  - [ ] nested")).toEqual([]);
	expect(parseMarkdownTasks("  - [ ] nested", true)).toHaveLength(1);
});
