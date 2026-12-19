"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

type Btn = { id: string; title: string };
type Row = { id: string; title: string; description?: string };
type OutMsg =
  | { type: "text"; text: string }
  | { type: "buttons"; text: string; buttons: Btn[]; footer?: string }
  | { type: "list"; text: string; button: string; sections: { title: string; rows: Row[] }[] }
  | { type: "image"; pngBase64: string; caption: string }
  | { type: "template"; name: string; lang: string; params: string[] };
type Message = { dir: "in"; at: string; text: string } | { dir: "out"; at: string; msg: OutMsg; state: string };
type User = { wa_id: string; name: string | null; role: string; status: string; language: string | null; branch: string | null };
type Branch = { name: string; lat: number; lng: number; radius_m: number; active: boolean };
type State = { users: User[]; messages: Message[]; branches: Branch[]; ai: string; photoCheck?: boolean; error?: string };

const C = {
  bg: "#0b141a",
  panel: "#111b21",
  border: "#2a3942",
  inBubble: "#005c4b",
  outBubble: "#202c33",
  text: "#e9edef",
  muted: "#8696a0",
  accent: "#00a884",
  link: "#53bdeb",
};

async function api(body: unknown) {
  const r = await fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

export default function ChatSimulator() {
  const [wa, setWa] = useState("919000000001");
  const [state, setState] = useState<State | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [openList, setOpenList] = useState<number | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const refresh = useCallback(async () => {
    const r = await fetch(`/api/dev?wa=${encodeURIComponent(wa)}`, { cache: "no-store" });
    const j = (await r.json()) as State;
    setState(j);
  }, [wa]);

  useEffect(() => {
    lastCount.current = 0;
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const n = state?.messages.length ?? 0;
    if (n !== lastCount.current) bottom.current?.scrollIntoView({ behavior: "smooth" });
    lastCount.current = n;
  }, [state]);

  const send = async (input: unknown, label?: string, from = wa) => {
    setBusy(true);
    setNote(null);
    try {
      await api({ action: "send", from, input, label });
      if (from !== wa) setWa(from);
      else await refresh();
    } catch (e) {
      setNote(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const tick = async () => {
    setBusy(true);
    try {
      await api({ action: "tick" });
      await refresh();
      setNote("Scheduler ran: reminders, alerts and the report go out if they are due now.");
    } catch (e) {
      setNote(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const branchesHere = () => {
    if (!navigator.geolocation) return setNote("This browser has no location access.");
    setNote("Getting your location…");
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        await api({ action: "branches_here", lat: p.coords.latitude, lng: p.coords.longitude });
        await refresh();
        setNote(`All branches moved to your location (±${Math.round(p.coords.accuracy)} m, radius 2 km), so photo location checks pass here.`);
      },
      (e) => setNote(`Location not available: ${e.message}`),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  /** Render text with clickable links. wa.me join links are "sent" from a number you choose. */
  const rich = (s: string): ReactNode[] =>
    s.split(/(https?:\/\/\S+)/g).map((part, i) => {
      if (!/^https?:\/\//.test(part)) return <span key={i}>{bold(part)}</span>;
      const join = /wa\.me\/\d+\?text=([^\s]+)/.exec(part);
      if (join) {
        const msg = decodeURIComponent(join[1]);
        return (
          <button
            key={i}
            style={linkBtn}
            onClick={() => {
              const n = prompt(`This link opens WhatsApp with "${msg}".\nSend it from which number? (country code + number)`, "919800000003");
              if (n) send({ text: msg }, msg, n.replace(/\D/g, ""));
            }}
          >
            📲 Open join link (send “{msg.slice(0, 24)}…” from a phone)
          </button>
        );
      }
      return (
        <a key={i} href={part} target="_blank" rel="noreferrer" style={{ color: C.link, wordBreak: "break-all" }}>
          {part}
        </a>
      );
    });

  const users = state?.users ?? [];
  const me = users.find((u) => u.wa_id === wa);

  return (
    <div style={{ display: "flex", height: "100vh", background: C.bg, color: C.text, fontSize: 14 }}>
      <aside style={{ width: 290, borderRight: `1px solid ${C.border}`, background: C.panel, display: "flex", flexDirection: "column" }}>
        <div style={{ padding: 14, borderBottom: `1px solid ${C.border}` }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>WhatsApp simulator</div>
          <div style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>Local mode · language: {state?.ai === "ClaudeAi" ? "Claude" : "offline (common commands only)"} · photo AI check: {state?.photoCheck ? (state?.ai === "ClaudeAi" ? "on" : "on (offline mock, always passes)") : "off"}</div>
        </div>
        <div style={{ overflowY: "auto", flex: 1 }}>
          {users.map((u) => (
            <div
              key={u.wa_id}
              onClick={() => setWa(u.wa_id)}
              style={{ padding: "10px 14px", cursor: "pointer", background: u.wa_id === wa ? "#2a3942" : "transparent", borderBottom: `1px solid ${C.border}` }}
            >
              <div style={{ fontWeight: 600 }}>
                {u.name ?? "(no name yet)"} <span style={{ color: C.muted, fontWeight: 400 }}>· {u.role}</span>
              </div>
              <div style={{ color: C.muted, fontSize: 12 }}>
                +{u.wa_id} · {u.branch ?? "no branch"} · {u.status}
              </div>
            </div>
          ))}
          <div style={{ padding: 14 }}>
            <label style={{ color: C.muted, fontSize: 12 }}>Chat as any number</label>
            <input
              defaultValue=""
              placeholder="e.g. 919800000003"
              onKeyDown={(e) => {
                if (e.key === "Enter") setWa((e.target as HTMLInputElement).value.replace(/\D/g, ""));
              }}
              style={input}
            />
          </div>
        </div>
        <div style={{ padding: 14, borderTop: `1px solid ${C.border}`, display: "grid", gap: 8 }}>
          <button style={sideBtn} disabled={busy} onClick={tick}>
            ⏱ Run scheduler now
          </button>
          <button style={sideBtn} disabled={busy} onClick={branchesHere}>
            📍 Move branches to my location
          </button>
          <div style={{ color: C.muted, fontSize: 11 }}>
            Branches: {(state?.branches ?? []).map((b) => `${b.name}${b.active ? "" : " (off)"}`).join(", ")}
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <header style={{ padding: "12px 18px", background: C.panel, borderBottom: `1px solid ${C.border}` }}>
          <div style={{ fontWeight: 600 }}>
            Chatting as {me?.name ?? "new number"} (+{wa})
          </div>
          <div style={{ color: C.muted, fontSize: 12 }}>
            {me ? `${me.role} · ${me.branch ?? "no branch"} · language ${me.language ?? "not set"}` : "Not registered: send a JOIN message or use an invitation link"}
          </div>
        </header>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 8%" }}>
          {(state?.messages ?? []).map((m, i) =>
            m.dir === "in" ? (
              <div key={i} style={{ display: "flex", justifyContent: "flex-end", margin: "6px 0" }}>
                <div style={{ ...bubble, background: C.inBubble }}>{m.text}</div>
              </div>
            ) : (
              <div key={i} style={{ display: "flex", justifyContent: "flex-start", margin: "6px 0" }}>
                <div style={{ ...bubble, background: C.outBubble }}>
                  <Out
                    m={m.msg}
                    rich={rich}
                    open={openList === i}
                    onToggle={() => setOpenList(openList === i ? null : i)}
                    onPick={(b) => {
                      setOpenList(null);
                      send({ button: b }, `[${b.title}]`);
                    }}
                  />
                  {m.state === "failed" && <div style={{ color: "#f15c6d", fontSize: 11 }}>delivery failed</div>}
                </div>
              </div>
            ),
          )}
          {!state?.messages.length && (
            <div style={{ color: C.muted, textAlign: "center", marginTop: 40 }}>
              No messages yet. Try <b>status</b> as the owner, or <b>checklist</b> as an employee.
            </div>
          )}
          <div ref={bottom} />
        </div>

        {note && <div style={{ padding: "8px 18px", background: "#182229", color: C.muted, fontSize: 12 }}>{note}</div>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            const t = text;
            setText("");
            send({ text: t }, t);
          }}
          style={{ display: "flex", gap: 8, padding: 12, background: C.panel }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={busy ? "Sending…" : "Type a message"} style={{ ...input, flex: 1, marginTop: 0 }} />
          <button type="submit" disabled={busy} style={{ ...sideBtn, background: C.accent, color: "#fff", border: "none", padding: "0 18px" }}>
            Send
          </button>
        </form>
      </main>
    </div>
  );
}

function Out(props: { m: OutMsg; rich: (s: string) => ReactNode[]; open: boolean; onToggle: () => void; onPick: (b: Btn) => void }) {
  const { m, rich } = props;
  if (m.type === "text") return <div style={pre}>{rich(m.text)}</div>;
  if (m.type === "template") return <div style={pre}>{rich(m.params.join(" "))}</div>;
  if (m.type === "image")
    return (
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/png;base64,${m.pngBase64}`} alt="" style={{ width: 220, background: "#fff", borderRadius: 6 }} />
        <div style={pre}>{rich(m.caption)}</div>
      </div>
    );
  if (m.type === "buttons")
    return (
      <div>
        <div style={pre}>{rich(m.text)}</div>
        {m.footer && <div style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>{m.footer}</div>}
        <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
          {m.buttons.map((b) => (
            <button key={b.id} style={replyBtn} onClick={() => props.onPick(b)}>
              {b.title}
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div>
      <div style={pre}>{rich(m.text)}</div>
      <button style={{ ...replyBtn, marginTop: 8, width: "100%" }} onClick={props.onToggle}>
        ☰ {m.button}
      </button>
      {props.open &&
        m.sections.map((s, si) => (
          <div key={si} style={{ marginTop: 6 }}>
            {s.title && <div style={{ color: C.accent, fontSize: 12, margin: "6px 0 2px" }}>{s.title}</div>}
            {s.rows.map((r) => (
              <div key={r.id} onClick={() => props.onPick({ id: r.id, title: r.title })} style={{ padding: "6px 8px", cursor: "pointer", borderTop: `1px solid ${C.border}` }}>
                <div>{r.title}</div>
                {r.description && <div style={{ color: C.muted, fontSize: 12 }}>{r.description}</div>}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

/** WhatsApp-style *bold*. */
function bold(s: string): ReactNode[] {
  return s.split(/(\*[^*\n]+\*)/g).map((p, i) => (/^\*[^*\n]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : <span key={i}>{p}</span>));
}

const bubble: CSSProperties = { maxWidth: "70%", padding: "8px 10px", borderRadius: 8, lineHeight: 1.4 };
const pre: CSSProperties = { whiteSpace: "pre-wrap", wordBreak: "break-word" };
const input: CSSProperties = { width: "100%", boxSizing: "border-box", marginTop: 6, padding: "10px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#2a3942", color: C.text, outline: "none" };
const sideBtn: CSSProperties = { padding: "9px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#202c33", color: C.text, cursor: "pointer", textAlign: "left" };
const replyBtn: CSSProperties = { padding: "7px 10px", borderRadius: 6, border: "none", background: "#2a3942", color: C.link, cursor: "pointer" };
const linkBtn: CSSProperties = { ...replyBtn, display: "block", margin: "6px 0", textAlign: "left" };
