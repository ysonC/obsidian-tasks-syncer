export function parseMarkdownTasks(content: string, includeIndented = false) {
	const tasks: { title: string; completed: boolean; line: number }[] = [];
	let fence = "";
	for (const [line, raw] of content.split(/\r\n?|\n/).entries()) {
		const text = raw.trimStart();
		if (fence) {
			const closing = text.trimEnd();
			if (closing.startsWith(fence) && [...closing].every(c => c === fence[0])) fence = "";
			continue;
		}
		const opening = /^(`{3,}|~{3,})/.exec(text);
		if (opening) {
			fence = opening[1];
			continue;
		}
		if (!includeIndented && text !== raw) continue;
		const match = /^-[ \t]*\[([ xX])\][ \t]+(.+)$/.exec(text);
		const title = match?.[2].trim();
		if (match && title) tasks.push({ title, completed: match[1] !== " ", line });
	}
	return tasks;
}
