"use client";
/**
 * Per-message French read-aloud (owner feature, 2026-11).
 *
 * A hover-reveal corner button on every assistant message reads that
 * message's ANSWER PROSE aloud in French, at a configurable speed
 * (Settings → General → Read-aloud speed, default 0.7×), highlighting the
 * word currently being spoken.
 *
 * Reuses the app's existing seams end to end:
 * - synthesis + word timings: POST /api/tts/align (ElevenLabs
 *   with-timestamps; the same endpoint the pronunciation panel uses);
 * - word→DOM mapping: collectReadable/rangeForSpan (read-aloud-dom.ts);
 * - highlighting: the CSS Custom Highlight API, exactly like the Find bar
 *   (components/session-find.tsx) — ::highlight rules ship outside the
 *   PostCSS pipeline via an injected <style>;
 * - timing windows: alignWordsToAudio + wordSpans (lib/pronounce.ts).
 *
 * Reads the text AS-IS with a French voice (no translation). A message over
 * the TTS cost cap (TTS_MAX_CHARS) reads only its first 5000 characters
 * with a quiet notice.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2Icon, SquareIcon, Volume2Icon } from "lucide-react";
import { useSettingsDialog } from "@/components/settings/settings-dialog";
import { useSettingsSaved } from "@/components/settings-signal";
import { resolveSettings, type UserSettings } from "@/src/core";
import { TTS_MAX_CHARS } from "@/lib/tts";
import { alignWordsToAudio, wordSpans, type CharAlignment } from "@/lib/pronounce";
import { collectReadable, rangeForSpan } from "@/components/read-aloud-dom";

/** The keys-section row the keyless deep-link lands on (same as the selection toolbar). */
const ELEVENLABS_KEY_ID = "ELEVENLABS_API_KEY";

const HIGHLIGHT_NAME = "lh-read-aloud";
const HIGHLIGHT_STYLE_ID = "lh-read-aloud-style";

/** ::highlight() rules live outside globals.css (the Tailwind/PostCSS
 *  pipeline rejects the custom-highlight pseudo as a parse error — see the
 *  Find bar's note). Injected once on first client mount. */
function injectReadAloudStyles(): void {
	if (typeof document === "undefined" || document.getElementById(HIGHLIGHT_STYLE_ID)) return;
	const style = document.createElement("style");
	style.id = HIGHLIGHT_STYLE_ID;
	style.textContent = `::highlight(${HIGHLIGHT_NAME}) { background-color: color-mix(in oklab, var(--primary) 22%, transparent); }`;
	document.head.appendChild(style);
}

function publishHighlight(range: Range | null): void {
	if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
	if (!range) {
		CSS.highlights.delete(HIGHLIGHT_NAME);
		return;
	}
	const highlight = new Highlight();
	highlight.add(range);
	CSS.highlights.set(HIGHLIGHT_NAME, highlight);
}

interface ReadAloudValue {
	/** The message id currently playing (null = idle). */
	playingId: string | null;
	/** True while the audio is being synthesized (before playback). */
	busy: boolean;
	/** Start (or stop, if already playing) this message. */
	toggle: (root: HTMLElement, messageId: string) => void;
	stop: () => void;
}

const ReadAloudContext = createContext<ReadAloudValue | null>(null);

/** Trigger inside a ReadAloudProvider — throws otherwise (a wiring bug). */
export function useReadAloud(): ReadAloudValue {
	const ctx = useContext(ReadAloudContext);
	if (!ctx) throw new Error("useReadAloud called outside ReadAloudProvider");
	return ctx;
}

export function ReadAloudProvider({ children }: { children: ReactNode }) {
	const { open: openSettings } = useSettingsDialog();
	const [playingId, setPlayingId] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	const [rate, setRate] = useState<number>(resolveSettings(null).general.readAloudRate);

	const audioRef = useRef<HTMLAudioElement | null>(null);
	const objectUrlRef = useRef<string | null>(null);
	const generationRef = useRef(0);
	const rateRef = useRef(rate);
	const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	rateRef.current = rate;

	useEffect(injectReadAloudStyles, []);

	const showNotice = useCallback((message: string) => {
		setNotice(message);
		if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current);
		noticeTimer.current = setTimeout(() => setNotice(null), 4000);
	}, []);

	// Speed: read once on mount, then follow every General settings write
	// (the dialog's notifySettingsSaved signal).
	const loadRate = useCallback(() => {
		fetch("/api/settings")
			.then((r) => (r.ok ? r.json() : null))
			.then((body: { settings?: UserSettings | null } | null) => {
				setRate(resolveSettings(body?.settings ?? null).general.readAloudRate);
			})
			.catch(() => {});
	}, []);
	useEffect(loadRate, [loadRate]);
	useSettingsSaved((section) => {
		if (section === "general") loadRate();
	});

	const stop = useCallback(() => {
		generationRef.current++;
		const audio = audioRef.current;
		if (audio) {
			audio.onended = null;
			audio.onerror = null;
			audio.ontimeupdate = null;
			audio.onloadedmetadata = null;
			audio.pause();
			audioRef.current = null;
		}
		if (objectUrlRef.current) {
			URL.revokeObjectURL(objectUrlRef.current);
			objectUrlRef.current = null;
		}
		publishHighlight(null);
		setPlayingId(null);
		setBusy(false);
	}, []);

	const toggle = useCallback(
		(root: HTMLElement, messageId: string) => {
			if (playingId === messageId) {
				stop();
				return;
			}
			stop();
			if (!messageId) return;

			const collected = collectReadable(root, TTS_MAX_CHARS);
			if (!collected.text.trim()) return;
			if (collected.truncated) {
				showNotice(`Message is long — reading the first ${TTS_MAX_CHARS.toLocaleString()} characters.`);
			}

			const generation = ++generationRef.current;
			setPlayingId(messageId);
			setBusy(true);

			void fetch("/api/tts/align", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: collected.text, language: "fr" }),
			})
				.then(async (res) => {
					if (generation !== generationRef.current) return;
					if (!res.ok) {
						const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
						const detail = typeof body?.message === "string" ? body.message : undefined;
						setPlaybackError(res.status, detail);
						return null;
					}
					return (await res.json()) as { audioBase64?: unknown; alignment?: unknown };
				})
				.then((body) => {
					if (generation !== generationRef.current || !body) return;
					if (typeof body.audioBase64 !== "string") {
						stop();
						showNotice("Read-aloud failed — try again.");
						return;
					}
					const bytes = Uint8Array.from(atob(body.audioBase64), (c) => c.charCodeAt(0));
					const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: "audio/mpeg" }));
					objectUrlRef.current = url;
					const audio = new Audio(url);
					audioRef.current = audio;
					audio.playbackRate = rateRef.current;

					const spans = wordSpans(collected.text);
					let windows: { start: number; end: number }[] = [];

					audio.onloadedmetadata = () => {
						windows = alignWordsToAudio(
							collected.text,
							(body.alignment ?? null) as CharAlignment | null,
							audio.duration || 0,
						);
					};
					audio.ontimeupdate = () => {
						const t = audio.currentTime;
						let index = -1;
						for (let i = 0; i < windows.length; i++) {
							if (t >= windows[i]!.start) index = i;
							else break;
						}
						const span = index >= 0 ? spans[index] : undefined;
						if (!span) {
							publishHighlight(null);
							return;
						}
						publishHighlight(rangeForSpan(document, collected.characters, span.start, span.end));
					};
					audio.onended = () => {
						if (generation === generationRef.current) stop();
					};
					audio.onerror = () => {
						if (generation === generationRef.current) {
							stop();
							showNotice("Read-aloud failed — try again.");
						}
					};

					setBusy(false);
					void audio.play().catch(() => {
						if (generation === generationRef.current) {
							stop();
							showNotice("Read-aloud failed — try again.");
						}
					});
				})
				.catch(() => {
					if (generation !== generationRef.current) return;
					stop();
					showNotice("Read-aloud failed — check your connection.");
				});

			function setPlaybackError(status: number, detail?: string) {
				stop();
				if (status === 503) {
					showNotice("Add an ElevenLabs API key in Settings → Read-aloud.");
					openSettings("keys", ELEVENLABS_KEY_ID);
				} else if (status === 413) {
					showNotice(`Message is too long to read aloud.`);
				} else {
					showNotice(detail ? detail.slice(0, 160) : "Read-aloud failed — try again.");
				}
			}
		},
		[playingId, stop, showNotice, openSettings],
	);

	// Escape stops playback (the layered-dismiss convention).
	useEffect(() => {
		if (!playingId) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") stop();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [playingId, stop]);

	useEffect(() => () => {
		stop();
		if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current);
	}, [stop]);

	return (
		<ReadAloudContext.Provider value={{ playingId, busy, toggle, stop }}>
			{children}
			{notice && (
				<div
					role="status"
					data-testid="read-aloud-notice"
					className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-lg"
				>
					{notice}
				</div>
			)}
		</ReadAloudContext.Provider>
	);
}

/** The per-message corner button (CopyCorner/ExplainAskButton hover idiom).
 *  Non-newest messages reveal it on hover just left of the Explain corner
 *  (right-8). The NEWEST message mirrors Explain's always-visible in-flow
 *  pill — an absolute button would collide with that prominent pill — so
 *  the read-aloud affordance there is a labeled pill below it. */
export function ReadAloudButton({ messageId, prominent = false }: { messageId: string; prominent?: boolean }) {
	const { playingId, busy, toggle } = useReadAloud();
	if (!messageId) return null;
	const playing = playingId === messageId;
	const spinning = playing && busy;
	const label = playing ? "Stop reading aloud" : "Read this response aloud in French";
	const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
		const root = e.currentTarget.closest<HTMLElement>("[data-source-message-id]");
		if (root) toggle(root, messageId);
	};
	const face = spinning ? (
		<Loader2Icon className="size-3.5 animate-spin" />
	) : playing ? (
		<SquareIcon className="size-3.5" />
	) : (
		<Volume2Icon className="size-3.5" />
	);
	if (prominent) {
		return (
			<div className="flex justify-end">
				<button
					type="button"
					aria-label={label}
					title={label}
					data-testid="read-aloud-button"
					aria-pressed={playing}
					onClick={handleClick}
					className="flex h-6 cursor-pointer items-center justify-center gap-1 rounded-md border border-border bg-background/90 px-2 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur transition-colors hover:bg-accent hover:text-foreground"
				>
					{face}
					<span>{playing ? "Stop" : "Read aloud"}</span>
				</button>
			</div>
		);
	}
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			data-testid="read-aloud-button"
			aria-pressed={playing}
			onClick={handleClick}
			className="absolute top-0 right-8 z-10 flex size-6 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/explain-msg:opacity-100 data-[playing=true]:opacity-100"
			data-playing={playing}
		>
			{face}
		</button>
	);
}
