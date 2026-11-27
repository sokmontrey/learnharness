import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { newMeaningInferNoteMessage, toLlmMessages } from "../src/core/native-messages.ts";
import type { MeaningInferNoteDetails } from "../src/core/meaning-infer.ts";

const DETAILS: MeaningInferNoteDetails = {
	targetMessageId: "msg_1",
	pointer: "prête",
	guess: "il donne le livre",
	target: "prête",
	directGloss: "Quelqu'un laisse emprunter son livre à un voisin.",
	clues: [{ quote: "Il prête son livre.", relation: "example", nudge: "Regarde l'action." }],
	definition: "Donner quelque chose pour un moment.",
	example: "Il prête son livre à ses voisins.",
};

describe("meaning-infer-note", () => {
	it("newMeaningInferNoteMessage stamps meaning-infer-note", () => {
		const m = newMeaningInferNoteMessage(DETAILS);
		assert.equal(m.customType, "meaning-infer-note");
		assert.equal(m.content, "");
	});

	it("toLlmMessages omits meaning-infer-note from model context", () => {
		const marker = newMeaningInferNoteMessage(DETAILS);
		const out = toLlmMessages([{ role: "user", content: "hi", id: "u1" } as never, marker]);
		assert.equal(out.length, 1);
		assert.equal(out[0]?.role, "user");
	});
});