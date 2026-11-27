/**
 * POST /api/chats/:id/meaning-infer-note — keep a Deviner run in the transcript.
 */
import { insertMeaningInferNote } from "@/src/server";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
	const { id } = await ctx.params;
	const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body.targetMessageId !== "string" || !body.targetMessageId) {
		return Response.json({ error: "Missing targetMessageId" }, { status: 400 });
	}
	const details = {
		targetMessageId: body.targetMessageId,
		pointer: typeof body.pointer === "string" ? body.pointer : "",
		guess: typeof body.guess === "string" ? body.guess : "",
		target: typeof body.target === "string" ? body.target : "",
		directGloss: typeof body.directGloss === "string" ? body.directGloss : "",
		helperHint: typeof body.helperHint === "string" ? body.helperHint : undefined,
		clues: Array.isArray(body.clues) ? body.clues : [],
		definition: typeof body.definition === "string" ? body.definition : "",
		example: typeof body.example === "string" ? body.example : "",
		caveat: typeof body.caveat === "string" ? body.caveat : undefined,
	};
	const outcome = insertMeaningInferNote(id, details);
	if (!outcome.ok) return Response.json(outcome.body, { status: outcome.status });
	return Response.json({ ok: true });
}