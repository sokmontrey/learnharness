import type { Usage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../models.ts";
import {
	meaningInferProblems,
	meaningInferSubmitObject,
	type MeaningInferResult,
	type MeaningInferSuccess,
} from "../../core/meaning-infer.ts";
import { runSubmitAgent } from "./submit-agent.ts";

/**
 * Synchronous meaning-inference sub-agent: reads the same last-two-turns window
 * as the explainer, returns structured French-only clues + definition for the
 * staged "Deviner le sens" panel. No tools beyond submit; no L1.
 */

const INSTRUCTIONS = `You help a French learner infer the meaning of a word or phrase. Output has TWO layers:

**A) directGloss (primary)** — Explain the selection in **simple French prose only**. No quotes, no "réfère à", no English.
Infer what vocabulary the learner likely already has from the last-two-turns window (reuse words from the lesson when possible).
Match complexity to the lesson (meta-heavy English lesson with one French line → very short gloss with high-frequency French).
Sense-disambiguate to the passage only.

**B) clues (helper, optional 0–3)** — Verbatim lesson quotes + French nudges. These are **scaffolding when directGloss is still hard**, not the main explanation.
- Locate the sentence containing the selection; clue #1 should quote it when it exists in French (relation example or same-idea).
- Never quote English methodology about morphology/syllables unless it states meaning.
- Nudges never give the target's definition.

## Hard rules

- **Never use English or any L1** in directGloss, helperHint, nudges, definition, example, guessPrompt, caveat.
- \`helperHint\`: optional one French line steering to clues if gloss may be tough (e.g. "Si ce n'est pas clair, regarde les passages ci-dessous.").
- \`definition\`: slightly fuller confirmation French (shown after the learner guesses) — may overlap directGloss but can add one nuance.
- \`example\`: one short French sentence — prefer the lesson line.
- \`guessPrompt\`: invite a guess in French.
- If there is no situational material for either layer, \`insufficient: true\`.

## Relation types (clues[].relation)

- refers-to — coreference / who or what "il, elle, ce, dont" points to
- same-idea — synonym, paraphrase, cohesion
- opposite — contrast
- example — instance or illustration
- cause — cause or consequence

Submit exactly one \`meaning_infer\` tool call with the complete payload.`;

const TOOL_DESCRIPTION =
	"Submit the meaning-inference payload: clues, guess prompt, French definition, and example — or insufficient:true when context is too thin.";

function fillMeaningInfer(input: MeaningInferResult): MeaningInferResult {
	if ("insufficient" in input && input.insufficient === true) {
		return { insufficient: true, messageFr: input.messageFr.trim() };
	}
	const success = input as MeaningInferSuccess;
	return {
		...success,
		target: success.target.trim(),
		directGloss: success.directGloss.trim(),
		helperHint: success.helperHint?.trim() || undefined,
		guessPrompt: success.guessPrompt.trim(),
		definition: success.definition.trim(),
		example: success.example.trim(),
		caveat: success.caveat?.trim() || undefined,
		expectedSense: success.expectedSense?.trim() || undefined,
		clues: success.clues.map((c) => ({
			quote: c.quote.trim(),
			relation: c.relation,
			nudge: c.nudge.trim(),
		})),
	};
}

export interface MeaningInferRunOptions {
	engine?: PiEngine;
	abortSignal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
	chatId?: string;
}

export async function runMeaningInferer(
	contextProse: string,
	pointer: string,
	opts: MeaningInferRunOptions = {},
): Promise<MeaningInferResult> {
	const prompt = `## Lesson context (last two turns)

${contextProse || "(none — this is very early in the session)"}

## Selected span (infer meaning in this passage)

${pointer.trim()}`;

	return runSubmitAgent<MeaningInferResult>({
		role: "explainer",
		toolName: "meaning_infer",
		toolDescription: TOOL_DESCRIPTION,
		parameters: meaningInferSubmitObject,
		fill: fillMeaningInfer,
		systemPrompt: INSTRUCTIONS,
		prompt,
		engine: opts.engine,
		signal: opts.abortSignal,
		maxTurns: 4,
		chatId: opts.chatId,
		neverSubmitted: "meaning_infer was not submitted",
		validate: (value) => {
			const problems = meaningInferProblems(value, { pointer, lessonProse: contextProse });
			return problems.length > 0 ? problems.join(" ") : null;
		},
		onStep: (usage) => opts.onUsage?.(usage),
	});
}

/** Type guard for downstream callers that branch on success. */
export function meaningInferSuccess(r: MeaningInferResult): r is MeaningInferSuccess {
	return !("insufficient" in r && r.insufficient === true);
}