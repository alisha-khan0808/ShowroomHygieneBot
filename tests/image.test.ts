import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { processUpload, TARGET_MAX_BYTES, TARGET_MIN_BYTES } from "@/domain/image";

/** Camera-like JPEG: gradients plus per-pixel noise (more noise = more detail = harder to compress). */
async function photo(w: number, h: number, noise: number): Promise<Buffer> {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * noise;
  const b = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      b[i] = ((x * 255) / w + rnd()) & 255;
      b[i + 1] = ((y * 255) / h + rnd()) & 255;
      b[i + 2] = (((x + y) % 200) + rnd()) & 255;
    }
  return sharp(b, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 95 })
    .withMetadata({ exif: { IFD0: { Make: "TestPhone" } } })
    .toBuffer();
}

describe("stored photo size (200–300 KB)", () => {
  it("brings a detailed multi-MB camera photo into 200–300 KB at full 1600 px", async () => {
    const src = await photo(3000, 2000, 60);
    expect(src.length).toBeGreaterThan(1024 * 1024);
    const out = await processUpload(src);
    expect(out.jpeg.length).toBeLessThanOrEqual(TARGET_MAX_BYTES);
    expect(out.jpeg.length).toBeGreaterThanOrEqual(TARGET_MIN_BYTES);
    expect(Math.max(out.width, out.height)).toBe(1600);
  }, 30_000);

  it("keeps even an extremely detailed photo at or under 300 KB", async () => {
    const out = await processUpload(await photo(4000, 3000, 255));
    expect(out.jpeg.length).toBeLessThanOrEqual(TARGET_MAX_BYTES);
    expect(out.jpeg.length).toBeGreaterThanOrEqual(TARGET_MIN_BYTES);
  }, 30_000);

  it("stores a plain, low-detail photo at top quality without padding it up", async () => {
    const out = await processUpload(await photo(3000, 2000, 0));
    expect(out.jpeg.length).toBeLessThan(TARGET_MIN_BYTES);
    expect(Math.max(out.width, out.height)).toBe(1600);
  }, 30_000);

  it("drops all metadata from the stored JPEG", async () => {
    const out = await processUpload(await photo(2000, 1500, 30));
    const meta = await sharp(out.jpeg).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
  }, 30_000);
});
