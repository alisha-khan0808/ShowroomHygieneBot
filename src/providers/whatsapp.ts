import { randomUUID } from "node:crypto";
import type { AppConfig } from "@/lib/config";

export interface Button {
  id: string;
  title: string; // <= 20 chars
}
export interface ListRow {
  id: string;
  title: string; // <= 24 chars
  description?: string; // <= 72 chars
}

export type OutMsg =
  | { type: "text"; text: string }
  | { type: "buttons"; text: string; buttons: Button[]; footer?: string }
  | { type: "list"; text: string; button: string; sections: { title: string; rows: ListRow[] }[] }
  | { type: "image"; pngBase64: string; caption: string }
  | { type: "template"; name: string; lang: string; params: string[] };

export class SendError extends Error {
  /** transient = safe to retry; permanent = do not retry; ambiguous = may have been delivered, flag before resending */
  constructor(message: string, public kind: "transient" | "permanent" | "ambiguous") {
    super(message);
  }
}

export interface WhatsAppProvider {
  send(to: string, msg: OutMsg): Promise<{ providerMessageId: string }>;
  downloadMedia(mediaId: string): Promise<{ data: Buffer; mime: string }>;
}

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

/** Meta WhatsApp Cloud API adapter. */
export class CloudWhatsApp implements WhatsAppProvider {
  constructor(private cfg: AppConfig["whatsapp"]) {}

  private get base() {
    return `https://graph.facebook.com/${this.cfg.graphVersion}`;
  }

  private async uploadPng(pngBase64: string): Promise<string> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", "image/png");
    form.append("file", new Blob([new Uint8Array(Buffer.from(pngBase64, "base64"))], { type: "image/png" }), "qr.png");
    const res = await fetch(`${this.base}/${this.cfg.phoneNumberId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.accessToken}` },
      body: form,
    });
    if (!res.ok) throw new SendError(`media upload ${res.status}`, res.status >= 500 || res.status === 429 ? "transient" : "permanent");
    return ((await res.json()) as { id: string }).id;
  }

  private async body(to: string, msg: OutMsg): Promise<Record<string, unknown>> {
    const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
    switch (msg.type) {
      case "text":
        // Link previews disabled: capture/evidence links must not be fetched by preview crawlers.
        return { ...base, type: "text", text: { body: clip(msg.text, 4096), preview_url: false } };
      case "buttons":
        return {
          ...base,
          type: "interactive",
          interactive: {
            type: "button",
            body: { text: clip(msg.text, 1024) },
            ...(msg.footer ? { footer: { text: clip(msg.footer, 60) } } : {}),
            action: { buttons: msg.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: clip(b.title, 20) } })) },
          },
        };
      case "list":
        return {
          ...base,
          type: "interactive",
          interactive: {
            type: "list",
            body: { text: clip(msg.text, 1024) },
            action: {
              button: clip(msg.button, 20),
              sections: msg.sections.map((s) => ({
                title: clip(s.title, 24),
                rows: s.rows.slice(0, 10).map((r) => ({ id: r.id, title: clip(r.title, 24), ...(r.description ? { description: clip(r.description, 72) } : {}) })),
              })),
            },
          },
        };
      case "image": {
        const id = await this.uploadPng(msg.pngBase64);
        return { ...base, type: "image", image: { id, caption: clip(msg.caption, 1024) } };
      }
      case "template":
        return {
          ...base,
          type: "template",
          template: {
            name: msg.name,
            language: { code: msg.lang },
            components: [{ type: "body", parameters: msg.params.map((p) => ({ type: "text", text: p })) }],
          },
        };
    }
  }

  async send(to: string, msg: OutMsg): Promise<{ providerMessageId: string }> {
    const payload = await this.body(to, msg);
    let res: Response;
    try {
      res = await fetch(`${this.base}/${this.cfg.phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.cfg.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      // Request may have reached Meta: outcome unknown.
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new SendError(`network: ${(e as Error).message}`, timedOut ? "ambiguous" : "transient");
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const kind = res.status >= 500 || res.status === 429 ? "transient" : "permanent";
      throw new SendError(`whatsapp ${res.status}: ${text.slice(0, 200)}`, kind);
    }
    const json = (await res.json()) as { messages?: { id: string }[] };
    const id = json.messages?.[0]?.id;
    if (!id) throw new SendError("whatsapp: missing message id", "ambiguous");
    return { providerMessageId: id };
  }

  async downloadMedia(mediaId: string): Promise<{ data: Buffer; mime: string }> {
    const meta = await fetch(`${this.base}/${mediaId}`, { headers: { Authorization: `Bearer ${this.cfg.accessToken}` } });
    if (!meta.ok) throw new Error(`media meta ${meta.status}`);
    const { url, mime_type } = (await meta.json()) as { url: string; mime_type: string };
    const res = await fetch(url, { headers: { Authorization: `Bearer ${this.cfg.accessToken}` } });
    if (!res.ok) throw new Error(`media download ${res.status}`);
    return { data: Buffer.from(await res.arrayBuffer()), mime: mime_type };
  }
}

/** In-memory adapter for tests and local development. */
export class MockWhatsApp implements WhatsAppProvider {
  sent: { to: string; msg: OutMsg; id: string }[] = [];
  media = new Map<string, { data: Buffer; mime: string }>();
  failNext: SendError[] = [];
  private n = 0;

  async send(to: string, msg: OutMsg) {
    const err = this.failNext.shift();
    if (err) throw err;
    // Unique across restarts: local mode keeps its database between runs.
    const id = `wamid.mock.${++this.n}.${randomUUID()}`;
    this.sent.push({ to, msg, id });
    return { providerMessageId: id };
  }
  async downloadMedia(mediaId: string) {
    const m = this.media.get(mediaId);
    if (!m) throw new Error("media not found");
    return m;
  }
  /** Text of all messages sent to a number (buttons/list bodies included). */
  textsTo(to: string): string[] {
    return this.sent.filter((s) => s.to === to).map((s) => msgText(s.msg));
  }
  clear() {
    this.sent = [];
  }
}

export function msgText(m: OutMsg): string {
  switch (m.type) {
    case "text":
    case "buttons":
    case "list":
      return m.text;
    case "image":
      return m.caption;
    case "template":
      return m.params.join(" ");
  }
}
