"use client";

import { LightbulbIcon } from "lucide-react";
import {
	MEANING_CLUE_RELATION_LABEL_FR,
	type MeaningClueRelation,
	type MeaningInferNoteDetails,
} from "@/src/core";

const RELATION_BORDER: Record<MeaningClueRelation, string> = {
	"refers-to": "border-l-blue-500",
	"same-idea": "border-l-emerald-500",
	opposite: "border-l-orange-500",
	example: "border-l-violet-500",
	cause: "border-l-zinc-500",
};

export function MeaningInferNoteCard({ data }: { data: MeaningInferNoteDetails }) {
	const { pointer, guess, target, directGloss, helperHint, clues, definition, example, caveat } = data;
	return (
		<div
			data-testid="meaning-infer-note-card"
			className="my-2 rounded-r-md border-l-2 border-violet-500/70 bg-muted/30 py-2 pl-3 pr-3"
		>
			<div className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
				<LightbulbIcon className="size-3" />
				Deviner — {target || pointer}
			</div>
			{pointer && (
				<div className="mb-1.5 text-xs italic text-muted-foreground">&ldquo;{pointer}&rdquo;</div>
			)}
			{directGloss?.trim() && (
				<div className="mb-2 text-sm text-foreground">
					<span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">En bref · </span>
					{directGloss}
				</div>
			)}
			{helperHint?.trim() && <p className="mb-2 text-xs text-muted-foreground">{helperHint}</p>}
			{clues.length > 0 && (
				<ul className="mb-2 flex flex-col gap-1.5">
					{clues.map((clue, i) => (
						<li key={i} className={`border-l-4 pl-2 text-xs ${RELATION_BORDER[clue.relation]}`}>
							<span className="font-medium uppercase tracking-wide text-muted-foreground">
								{MEANING_CLUE_RELATION_LABEL_FR[clue.relation]}
							</span>
							<blockquote className="text-foreground">&ldquo;{clue.quote}&rdquo;</blockquote>
							<p className="text-muted-foreground">{clue.nudge}</p>
						</li>
					))}
				</ul>
			)}
			{guess.trim() && (
				<div className="mb-1 text-xs">
					<span className="font-medium text-muted-foreground">Ta réponse : </span>
					{guess.trim()}
				</div>
			)}
			<div className="text-sm text-foreground">{definition}</div>
			{example.trim() && <div className="mt-1 text-xs text-muted-foreground">{example}</div>}
			{caveat?.trim() && (
				<p className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">{caveat}</p>
			)}
		</div>
	);
}