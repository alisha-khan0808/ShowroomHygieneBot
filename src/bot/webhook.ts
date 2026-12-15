/** Normalised inbound WhatsApp message. */
export interface Inbound {
  key: string; // provider message id (idempotency key)
  from: string;
  kind: "text" | "interactive" | "location" | "audio" | "image" | "other";
  text?: string;
  buttonId?: string;
  location?: { lat: number; lng: number; name?: string; address?: string };
  mediaId?: string;
  mime?: string;
}

export interface DeliveryStatus {
  id: string;
  status: string;
  error: string | null;
}

/** Extract messages and delivery statuses from a Meta Cloud API webhook body. Unknown shapes are ignored. */
export function parseWebhook(body: any): { messages: Inbound[]; statuses: DeliveryStatus[] } {
  const messages: Inbound[] = [];
  const statuses: DeliveryStatus[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value ?? {};
      for (const m of v.messages ?? []) {
        if (!m?.id || !m?.from) continue;
        const base = { key: String(m.id), from: String(m.from) };
        switch (m.type) {
          case "text":
            messages.push({ ...base, kind: "text", text: String(m.text?.body ?? "") });
            break;
          case "interactive": {
            const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
            messages.push({ ...base, kind: "interactive", buttonId: String(r?.id ?? ""), text: String(r?.title ?? "") });
            break;
          }
          case "button": // template quick-reply
            messages.push({ ...base, kind: "interactive", buttonId: String(m.button?.payload ?? ""), text: String(m.button?.text ?? "") });
            break;
          case "location":
            messages.push({
              ...base,
              kind: "location",
              location: { lat: Number(m.location?.latitude), lng: Number(m.location?.longitude), name: m.location?.name, address: m.location?.address },
            });
            break;
          case "audio":
            messages.push({ ...base, kind: "audio", mediaId: String(m.audio?.id ?? ""), mime: String(m.audio?.mime_type ?? "audio/ogg") });
            break;
          case "image":
            messages.push({ ...base, kind: "image", mediaId: String(m.image?.id ?? "") });
            break;
          default:
            messages.push({ ...base, kind: "other" });
        }
      }
      for (const s of v.statuses ?? []) {
        if (!s?.id) continue;
        statuses.push({ id: String(s.id), status: String(s.status), error: s.errors?.[0]?.title ? String(s.errors[0].title) : null });
      }
    }
  }
  return { messages, statuses };
}
