import sharp from "sharp";
import { sha256Hex } from "@/lib/crypto";

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MIN_DIM = 320;
const MAX_DIM = 10_000;
const ALLOWED = new Set(["jpeg", "png", "webp", "heif"]);

export class ImageRejected extends Error {}

export interface ProcessedImage {
  jpeg: Buffer; // re-encoded, metadata stripped
  width: number;
  height: number;
  sha256: string; // exact hash of the uploaded bytes
  dhash: string; // 64-bit perceptual difference hash (hex)
}

/** Validate decoded content (not the claimed MIME type), re-encode to JPEG and strip EXIF/GPS/maker metadata. */
export async function processUpload(buf: Buffer): Promise<ProcessedImage> {
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new ImageRejected("size");
  let meta: sharp.Metadata;
  try {
    meta = await sharp(buf, { limitInputPixels: 60_000_000 }).metadata();
  } catch {
    throw new ImageRejected("decode");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new ImageRejected("type");
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (Math.min(w, h) < MIN_DIM || Math.max(w, h) > MAX_DIM) throw new ImageRejected("dimensions");
  let out: Encoded;
  try {
    out = await encodeToTarget(buf);
  } catch {
    throw new ImageRejected("decode");
  }
  return { jpeg: out.data, width: out.width, height: out.height, sha256: sha256Hex(buf), dhash: await dHash(out.data) };
}

/** Stored evidence size target: at most 300 KB, aiming for 200–300 KB. */
export const TARGET_MAX_BYTES = 300 * 1024;
export const TARGET_MIN_BYTES = 200 * 1024;
/** Longest side tried in turn; a smaller size is used only when the image cannot fit at the lowest quality. */
const SIDES = [1600, 1400, 1200, 1024, 800, 640];
const Q_MIN = 40;
const Q_MAX = 92;

interface Encoded {
  data: Buffer;
  width: number;
  height: number;
  quality: number;
}

/**
 * Re-encode as JPEG at the highest quality that fits in TARGET_MAX_BYTES. A detailed photo lands in
 * 200–300 KB; a plain one (a bare wall) can be smaller even at top quality, and is not padded up.
 * EXIF orientation is applied and all metadata (GPS, device) is dropped: sharp writes none unless asked.
 */
export async function encodeToTarget(buf: Buffer): Promise<Encoded> {
  for (const side of SIDES) {
    const { data: raw, info } = await sharp(buf, { limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const enc = (quality: number) =>
      sharp(raw, { raw: { width: info.width, height: info.height, channels: info.channels } })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
    const make = (data: Buffer, quality: number): Encoded => ({ data, width: info.width, height: info.height, quality });

    const top = await enc(Q_MAX);
    if (top.length <= TARGET_MAX_BYTES) return make(top, Q_MAX);
    let best: Encoded | null = null;
    const low = await enc(Q_MIN);
    if (low.length <= TARGET_MAX_BYTES) {
      best = make(low, Q_MIN);
      // Highest quality that still fits: size grows with quality, so binary search.
      let lo = Q_MIN + 1;
      let hi = Q_MAX - 1;
      while (lo <= hi) {
        const q = (lo + hi) >> 1;
        const b = await enc(q);
        if (b.length <= TARGET_MAX_BYTES) {
          best = make(b, q);
          if (b.length >= TARGET_MIN_BYTES * 1.25) break; // comfortably inside the band; skip further encodes
          lo = q + 1;
        } else hi = q - 1;
      }
      return best;
    }
    // Too detailed for this size even at the lowest quality: try a smaller one.
    if (side === SIDES[SIDES.length - 1]) return make(low, Q_MIN);
  }
  throw new Error("unreachable");
}

/** Difference hash: 9x8 greyscale, compare horizontal neighbours -> 64 bits. */
export async function dHash(img: Buffer): Promise<string> {
  const px = await sharp(img).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

/** Perceptual similarity threshold (bits of 64). Similarity alone never rejects; it routes to review. */
export const SIMILAR_MAX_DISTANCE = 4;
