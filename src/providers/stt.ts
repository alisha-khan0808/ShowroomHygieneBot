import type { AppConfig } from "@/lib/config";

export interface SttProvider {
  /** Returns transcript text. Throws on failure. Audio is never persisted by the caller. */
  transcribe(audio: Buffer, mime: string, langHint?: string): Promise<string>;
}

export class OpenAiStt implements SttProvider {
  constructor(private cfg: AppConfig["stt"]) {}
  async transcribe(audio: Buffer, mime: string): Promise<string> {
    const form = new FormData();
    const ext = mime.includes("ogg") ? "ogg" : mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "m4a" : "bin";
    form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), `voice.${ext}`);
    form.append("model", this.cfg.model);
    // No language pinned: employees mix Hindi, Marathi and English in one note.
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`stt ${res.status}`);
    const json = (await res.json()) as { text?: string };
    const text = (json.text ?? "").trim();
    if (!text) throw new Error("empty transcript");
    return text;
  }
}

export class MockStt implements SttProvider {
  /** Map from audio content (utf8) to transcript; "FAIL" throws. */
  async transcribe(audio: Buffer): Promise<string> {
    const s = audio.toString("utf8");
    if (s === "FAIL") throw new Error("mock stt failure");
    return s;
  }
}
