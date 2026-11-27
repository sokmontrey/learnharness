/** Per-chat: learner opted out of the agent listening dock until re-enabled. */
const KEY = (chatId: string) => `lh:agent-listening-paused:${chatId}`;

export function readAgentListeningPaused(chatId: string): boolean {
	if (typeof window === "undefined") return false;
	try {
		return window.localStorage.getItem(KEY(chatId)) === "1";
	} catch {
		return false;
	}
}

export function writeAgentListeningPaused(chatId: string, paused: boolean): void {
	if (typeof window === "undefined") return;
	try {
		if (paused) window.localStorage.setItem(KEY(chatId), "1");
		else window.localStorage.removeItem(KEY(chatId));
	} catch {
		/* ignore quota / private mode */
	}
}