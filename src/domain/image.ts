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
  let out: { data: Buffer; info: sharp.OutputInfo };
  try {
    // .rotate() applies EXIF orientation; sharp writes no metadata unless asked (.withMetadata()).
    out = await sharp(buf, { limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ImageRejected("decode");
  }
  return { jpeg: out.data, width: out.info.width, height: out.info.height, sha256: sha256Hex(buf), dhash: await dHash(out.data) };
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
