// The Prepare screen uses this interface for Polish phrases. Only the server selects a speech provider.
let current: AbortController | undefined;

export const webSpeech = {
  async speak(text: string, locale: string): Promise<void> {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const { signal } = controller;
    let url: string | undefined;
    let audio: HTMLAudioElement | undefined;
    try {
      const response = await fetch("/api/voice/say", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, lang: locale.split("-")[0].toLowerCase() }),
        signal,
      });
      if (!response.ok) return;
      const blob = await response.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      audio = new Audio(url);
      const player = audio;
      await new Promise<void>((resolve) => {
        player.onended = player.onerror = () => resolve();
        signal.addEventListener("abort", () => { player.pause(); resolve(); }, { once: true });
        void player.play().catch(() => resolve());
      });
    } catch {
      // Playback is optional. The supplied phrase remains on screen.
    } finally {
      if (audio) audio.onended = audio.onerror = null;
      if (url) URL.revokeObjectURL(url);
      if (current === controller) current = undefined;
    }
  },
};
