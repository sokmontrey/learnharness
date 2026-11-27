/**
 * Read-aloud DOM extraction (per-message French read-aloud).
 *
 * Turns one assistant message's ANSWER PROSE into (a) plain text for the
 * TTS request and (b) a per-character map back into the DOM, so the player
 * can highlight the word currently being spoken. Reuses
 * `displayRuns` from session-find-dom — the same whitespace-collapsing
 * walk the Find bar uses, now with an extra `pre, code` exclusion so code
 * blocks and their copy chrome never get read (answer prose only).
 *
 * Pure DOM logic, no React/audio imports: safe for tests.
 */
import { displayRuns, StaticRangeLike, type DisplayCharacter } from "@/components/session-find-dom";

/** The selector read-aloud never speaks. */
const SKIP_SELECTOR = "pre, code";

export interface ReadableText {
	/** The text sent to TTS — display runs joined by single spaces. */
	text: string;
	/** Per-character DOM points, PARALLEL to `text` (same length). Separator
	 *  characters between blocks collapse to the previous character's end. */
	characters: DisplayCharacter[];
	/** True when the source exceeded the cap and `text` was truncated. */
	truncated: boolean;
}

/**
 * Collect the readable prose inside `root` (an assistant message element).
 * Each `.lh-source-passage` block is walked independently — the passage
 * wrappers already isolate answer text from reasoning/tool cards — and
 * blocks are joined with a space. Falls back to walking `root` itself when
 * no passages are found (SSR/test surfaces). Truncates to `maxChars`,
 * keeping `characters` in lockstep so span→Range mapping stays valid.
 */
export function collectReadable(root: Element, maxChars: number): ReadableText {
	const passageNodes = root.querySelectorAll(".lh-source-passage");
	const blocks: Element[] = passageNodes.length ? Array.from(passageNodes) : [root];

	let text = "";
	const characters: DisplayCharacter[] = [];
	let lastEnd: DisplayCharacter["end"] | null = null;

	for (const block of blocks) {
		for (const run of displayRuns(block, SKIP_SELECTOR)) {
			// A space joins consecutive runs (block/paragraph boundaries);
			// it maps to the previous character's end so Range building on
			// word spans (which never include spaces) ignores it.
			if (text && lastEnd) {
				text += " ";
				characters.push({ start: lastEnd, end: lastEnd, collapsedSpace: true });
			}
			text += run.text;
			for (const character of run.characters) characters.push(character);
			lastEnd = run.characters.at(-1)?.end ?? lastEnd;
		}
	}

	if (text.length > maxChars) {
		return {
			text: text.slice(0, maxChars),
			characters: characters.slice(0, maxChars),
			truncated: true,
		};
	}
	return { text, characters, truncated: false };
}

/** A DOM Range covering [start, end) of the collected text, or null when
 *  the span is empty or unmapped (a truncated/edge span). */
export function rangeForSpan(
	doc: Document,
	characters: readonly DisplayCharacter[],
	start: number,
	end: number,
): Range | null {
	if (end <= start) return null;
	const first = characters[start];
	const last = characters[end - 1];
	if (!first || !last) return null;
	const native = doc.createRange?.();
	const range = (typeof native?.setStart === "function" ? native : new StaticRangeLike()) as Range;
	range.setStart(first.start.node, first.start.offset);
	range.setEnd(last.end.node, last.end.offset);
	return range;
}
