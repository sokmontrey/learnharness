/**
 * /api/tts/align — model audio WITH word timings for the practice panel's
 * "hear the model" (slowed + realtime highlighting) AND the per-message
 * French read-aloud (word-by-word highlighting).
 *
 * GET  ?text=&language=  — the practice panel's small selections.
 * POST { text, language } — the read-aloud path: a full assistant message
 *                           can approach TTS_MAX_CHARS, too long for a URL.
 *
 * Both call ElevenLabs' with-timestamps endpoint and return
 * { audioBase64, alignment } — the client decodes the audio and maps the
 * character alignment onto reference words. Same key/cap/cache doctrine
 * as POST /api/tts (separate cache entries: alignment responses are JSON,
 * not MP3). A null alignment (model gave none) is NOT an error — callers
 * fall back to proportional timing.
 */
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	TTS_MAX_CHARS,
	TTS_MODEL,
	TTS_VOICE_ID,
	parseTtsLanguage,
	ttsTextError,
} from "@/lib/tts";
import { keyValue } from "@/src/server";

export const dynamic = "force-dynamic";

const CACHE_DIR = join(tmpdir(), "learnharness-tts");

/** Shared synthesis body: validate, cache, call ElevenLabs, cache-on-miss. */
async function synthesize(rawText: string | undefined, rawLanguage: unknown): Promise<Response> {
	const language = parseTtsLanguage(rawLanguage);
	const invalid = ttsTextError(rawText);
	if (invalid) {
		const overCap = typeof rawText === "string" && rawText.length > TTS_MAX_CHARS;
		return Response.json({ error: invalid }, { status: overCap ? 413 : 400 });
	}
	if (!language) {
		return Response.json({ error: "language must be fr or en" }, { status: 400 });
	}

	const key = keyValue("ELEVENLABS_API_KEY");
	if (!key) {
		return Response.json(
			{ message: "No ELEVENLABS_API_KEY — add it in Settings → Providers → Read-aloud." },
			{ status: 503 },
		);
	}

	const digest = createHash("sha256")
		.update(`${TTS_MODEL}|${TTS_VOICE_ID}|${language}|${rawText as string}|align`)
		.digest("hex");
	const cached = join(CACHE_DIR, `${digest}.json`);
	try {
		const hit = await fs.readFile(cached, "utf-8");
		return Response.json(JSON.parse(hit), {
			headers: { "X-LH-TTS-Cache": "HIT" },
		});
	} catch {
		// Cache miss — synthesize below.
	}

	try {
		const res = await fetch(
			`https://api.elevenlabs.io/v1/text-to-speech/${TTS_VOICE_ID}/with-timestamps?output_format=mp3_44100_128`,
			{
				method: "POST",
				headers: { "xi-api-key": key, "content-type": "application/json" },
				body: JSON.stringify({
					text: rawText,
					model_id: TTS_MODEL,
					language_code: language,
				}),
			},
		);
		if (!res.ok) {
			const detail = await res.text();
			console.error(`[tts-align] ElevenLabs ${res.status}`);
			return Response.json(
				{ message: `ElevenLabs synthesis failed (${res.status}): ${detail.slice(0, 200)}` },
				{ status: 502 },
			);
		}
		const data = (await res.json()) as {
			audio_base64?: unknown;
			alignment?: unknown;
		};
		const payload = {
			audioBase64: typeof data.audio_base64 === "string" ? data.audio_base64 : null,
			alignment: data.alignment ?? null,
		};
		if (!payload.audioBase64) {
			return Response.json(
				{ message: "ElevenLabs returned no audio" },
				{ status: 502 },
			);
		}
		try {
			await fs.mkdir(CACHE_DIR, { recursive: true });
			await fs.writeFile(cached, JSON.stringify(payload));
		} catch {
			// Uncached this time; the audio still plays.
		}
		return Response.json(payload, {
			headers: { "X-LH-TTS-Cache": "MISS" },
		});
	} catch {
		console.error("[tts-align] ElevenLabs unreachable");
		return Response.json({ message: "ElevenLabs unreachable" }, { status: 502 });
	}
}

export async function GET(req: Request) {
	const params = new URL(req.url).searchParams;
	return synthesize(params.get("text") ?? undefined, params.get("language"));
}

export async function POST(req: Request) {
	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return Response.json({ error: "body must be JSON" }, { status: 400 });
	}
	return synthesize(
		(body as { text?: unknown })?.text as string | undefined,
		(body as { language?: unknown })?.language,
	);
}
