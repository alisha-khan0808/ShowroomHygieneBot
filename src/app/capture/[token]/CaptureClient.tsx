"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptureStrings } from "@/i18n/capture";

interface Props {
  token: string;
  strings: CaptureStrings;
  title: string;
  area: string;
  criteria: string[];
  washroom: boolean;
  maxAccuracy: number;
  expiresAt: string;
}

type Phase = "starting" | "preview" | "captured" | "locating" | "uploading" | "done" | "error";

interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  fixAt: number;
}

/** Fresh high-accuracy fix; keeps the best reading for a few seconds when the first one is coarse. */
function freshFix(maxAccuracy: number): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(Object.assign(new Error("unavailable"), { code: 2 }));
    let best: Fix | null = null;
    const done = (f: Fix | null, err?: GeolocationPositionError) => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (f) resolve(f);
      else reject(err ?? Object.assign(new Error("timeout"), { code: 3 }));
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, fixAt: p.timestamp || Date.now() };
        if (!best || f.accuracy < best.accuracy) best = f;
        if (f.accuracy <= maxAccuracy) done(f);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) done(null, err);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    const timer = setTimeout(() => done(best), 15000);
  });
}

export default function CaptureClient(p: Props) {
  const s = p.strings;
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cameraIssue, setCameraIssue] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);

  const startCamera = useCallback(async () => {
    setPhase("starting");
    setCameraIssue(null);
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      stream.current = st;
      if (video.current) {
        video.current.srcObject = st;
        await video.current.play();
      }
      setPhase("preview");
    } catch (e) {
      const name = (e as DOMException)?.name;
      setCameraIssue(name === "NotAllowedError" || name === "SecurityError" ? s.cameraDenied : s.cameraUnavailable);
      setPhase("error");
    }
  }, [s.cameraDenied, s.cameraUnavailable]);

  useEffect(() => {
    void startCamera();
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, [startCamera]);

  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob(
      (b) => {
        if (!b) return;
        setPhoto(b);
        setPhotoUrl(URL.createObjectURL(b));
        requestId.current = crypto.randomUUID(); // one ID per captured photo; network retries reuse it
        setMessage(null);
        setPhase("captured");
      },
      "image/jpeg",
      0.9,
    );
  };

  const retake = () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhoto(null);
    setPhotoUrl(null);
    requestId.current = null;
    setMessage(null);
    setPhase("preview");
  };

  const submit = async () => {
    if (!photo || !requestId.current) return;
    setPhase("locating");
    setMessage(null);
    let fix: Fix;
    try {
      fix = await freshFix(p.maxAccuracy);
    } catch (e) {
      setMessage((e as GeolocationPositionError).code === 1 ? s.locationDenied : s.locationUnavailable);
      setPhase("captured");
      return;
    }
    setPhase("uploading");
    const form = new FormData();
    form.append("token", p.token);
    form.append("requestId", requestId.current);
    form.append("image", photo, "photo.jpg");
    form.append("lat", String(fix.lat));
    form.append("lng", String(fix.lng));
    form.append("accuracy", String(fix.accuracy));
    form.append("fixAt", String(fix.fixAt));
    try {
      const res = await fetch("/api/submissions", { method: "POST", body: form, cache: "no-store" });
      const json = await res.json();
      if (json.status === "location_retry") {
        const key = ({ stale: "locStale", inaccurate: "locInaccurate", boundary: "locBoundary", missing: "locMissing" } as const)[json.reason as "stale"] ?? "locInaccurate";
        setMessage(`${s[key]} ${s.attemptsLeft.replace("{n}", String(json.attemptsLeft))}`);
        setPhase("captured");
        return;
      }
      if (json.status === "rejected") {
        setMessage(s.errors[json.reason] ?? s.errors.bad_request);
        setPhase(json.reason === "bad_image" ? "captured" : "error");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      stream.current?.getTracks().forEach((t) => t.stop());
      setPhase("done");
    } catch {
      setMessage(s.network);
      setPhase("captured");
    }
  };

  const here = typeof window !== "undefined" ? window.location.href : "";
  const androidIntent = here ? `intent://${here.replace(/^https?:\/\//, "")}#Intent;scheme=https;package=com.android.chrome;end` : "#";

  const btn: React.CSSProperties = { flex: 1, padding: "14px 0", fontSize: 17, borderRadius: 12, border: "none", fontWeight: 600 };
  return (
    <main style={{ padding: 16, maxWidth: 560, margin: "0 auto" }}>
      <h1 style={{ fontSize: 20, margin: "4px 0" }}>{p.title}</h1>
      <p style={{ margin: "4px 0", color: "#c9ccd3" }}>
        <b>{s.show}:</b> {p.area}
      </p>
      {p.criteria.length > 0 && (
        <ul style={{ margin: "4px 0 8px", paddingLeft: 20, color: "#c9ccd3" }}>
          {p.criteria.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      <p style={{ fontSize: 14, color: "#ffd479", margin: "6px 0" }}>{s.privacy}</p>
      {p.washroom && <p style={{ fontSize: 14, color: "#ffd479", margin: "6px 0" }}>{s.washroom}</p>}

      <div style={{ position: "relative", background: "#000", borderRadius: 12, overflow: "hidden", aspectRatio: "3 / 4", marginTop: 8 }}>
        <video ref={video} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", display: phase === "preview" || phase === "starting" ? "block" : "none" }} />
        {photoUrl && phase !== "preview" && phase !== "starting" && <img src={photoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        {phase === "starting" && <p style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", margin: 0 }}>{s.startingCamera}</p>}
      </div>

      {message && <p style={{ background: "#3a2a12", padding: 12, borderRadius: 10, marginTop: 12 }}>{message}</p>}

      {phase === "error" && cameraIssue && (
        <div style={{ marginTop: 12 }}>
          <p>{cameraIssue}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <a href={androidIntent} style={{ ...btn, background: "#2d6cdf", color: "#fff", textAlign: "center", textDecoration: "none" }}>
              {s.openBrowser}
            </a>
            <button style={{ ...btn, background: "#2a2e37", color: "#fff" }} onClick={() => navigator.clipboard?.writeText(here)}>
              {s.copyLink}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        {phase === "preview" && (
          <button style={{ ...btn, background: "#2d6cdf", color: "#fff" }} onClick={capture}>
            {s.take}
          </button>
        )}
        {phase === "captured" && (
          <>
            <button style={{ ...btn, background: "#2a2e37", color: "#fff" }} onClick={retake}>
              {s.retake}
            </button>
            <button style={{ ...btn, background: "#1f9d55", color: "#fff" }} onClick={submit}>
              {s.submit}
            </button>
          </>
        )}
        {(phase === "locating" || phase === "uploading") && <p style={{ margin: 0 }}>{phase === "locating" ? s.locating : s.uploading}</p>}
        {phase === "done" && <p style={{ margin: 0, fontWeight: 600 }}>✅ {s.received}</p>}
      </div>
      <p style={{ fontSize: 12, color: "#8b909a", marginTop: 16 }}>{s.evidenceNote}</p>
    </main>
  );
}
