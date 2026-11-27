/**
 * Read-aloud DOM extraction (per-message French read-aloud).
 * The pure seam runs under linkedom: collectReadable walks the message's
 * `.lh-source-passage` blocks and maps every displayed character back to
 * its DOM Text node; rangeForSpan turns a word span into a Range. The
 * audio/highlight playback itself is browser-verified on the live page,
 * not re-implemented here.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { collectReadable, rangeForSpan } from "../components/read-aloud-dom.ts";

const dom = parseHTML("<html><body></body></html>");
const doc = dom.document;

/** Build an assistant-message lookalike: a wrapper with N passage blocks. */
function message(blocks: string[]): Element {
	const root = doc.createElement("div");
	root.setAttribute("data-source-message-id", "msg1");
	for (const block of blocks) {
		const passage = doc.createElement("div");
		passage.className = "lh-source-passage";
		passage.innerHTML = block;
		root.appendChild(passage);
	}
	return root;
}

describe("collectReadable (answer prose extraction)", () => {
	it("reads passage text and joins separate blocks with a space", () => {
		const root = message(["<p>Bonjour le monde.</p>", "<p>Comment vas-tu ?</p>"]);
		const out = collectReadable(root, 5000);
		assert.equal(out.text, "Bonjour le monde. Comment vas-tu ?");
		assert.equal(out.truncated, false);
		assert.equal(out.characters.length, out.text.length, "character map is parallel to text");
	});

	it("skips code blocks (pre/code) — answer prose only", () => {
		const root = message([
			"<p>Voici le code :</p><pre><code>const x = 1;</code></pre><p>Fin.</p>",
		]);
		const out = collectReadable(root, 5000);
		assert.ok(out.text.includes("Voici le code"));
		assert.ok(out.text.includes("Fin."));
		assert.ok(!out.text.includes("const x"), "code is never spoken");
	});

	it("collapses inline markup into readable text (strong/em spans)", () => {
		const root = message(["<p>Un <strong>mot</strong> important.</p>"]);
		const out = collectReadable(root, 5000);
		assert.equal(out.text, "Un mot important.");
	});

	it("falls back to walking the root when there are no passage wrappers", () => {
		const root = doc.createElement("div");
		root.innerHTML = "<p>Texte direct.</p>";
		const out = collectReadable(root, 5000);
		assert.equal(out.text, "Texte direct.");
	});

	it("truncates to the cap, keeping the character map in lockstep", () => {
		const root = message(["<p>abcdefghij</p>"]);
		const out = collectReadable(root, 4);
		assert.equal(out.text, "abcd");
		assert.equal(out.characters.length, 4);
		assert.equal(out.truncated, true);
	});

	it("empty message yields empty text and no truncation", () => {
		const out = collectReadable(message([]), 5000);
		assert.equal(out.text, "");
		assert.equal(out.truncated, false);
	});
});

describe("rangeForSpan (word → DOM Range)", () => {
	it("maps a word span to a Range over the right text", () => {
		const root = message(["<p>Bonjour le monde.</p>"]);
		const out = collectReadable(root, 5000);
		// "le" is at index 8..10 of "Bonjour le monde."
		const range = rangeForSpan(doc, out.characters, 8, 10);
		assert.ok(range);
		assert.equal(range!.toString(), "le");
	});

	it("maps a span across inline markup (cross-node)", () => {
		const root = message(["<p>Un <strong>mot</strong> important.</p>"]);
		const out = collectReadable(root, 5000);
		const start = out.text.indexOf("mot");
		const range = rangeForSpan(doc, out.characters, start, start + "mot".length);
		assert.ok(range);
		assert.equal(range!.toString(), "mot");
	});

	it("returns null for empty or out-of-range spans", () => {
		const root = message(["<p>Court.</p>"]);
		const out = collectReadable(root, 5000);
		assert.equal(rangeForSpan(doc, out.characters, 3, 3), null, "empty span");
		assert.equal(rangeForSpan(doc, out.characters, 999, 1000), null, "unmapped span");
	});
});
