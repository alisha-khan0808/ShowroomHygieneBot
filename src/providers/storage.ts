import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "@/lib/config";

export interface StorageProvider {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>; // idempotent
  list(prefix: string): Promise<string[]>;
}

/** Private Supabase Storage bucket. No public URLs are ever created. */
export class SupabaseStorage implements StorageProvider {
  private client: SupabaseClient;
  constructor(private cfg: AppConfig["storage"]) {
    this.client = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, { auth: { persistSession: false } });
  }
  async put(key: string, data: Buffer, contentType: string) {
    const { error } = await this.client.storage.from(this.cfg.bucket).upload(key, data, { contentType, upsert: false, cacheControl: "no-store" });
    if (error) throw new Error(`storage put: ${error.message}`);
  }
  async get(key: string) {
    const { data, error } = await this.client.storage.from(this.cfg.bucket).download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }
  async delete(key: string) {
    const { error } = await this.client.storage.from(this.cfg.bucket).remove([key]);
    if (error) throw new Error(`storage delete: ${error.message}`);
  }
  async list(prefix: string) {
    const out: string[] = [];
    // Keys are "<yyyy-mm-dd>/<uuid>.jpg": list date folders, then files.
    const { data: folders, error } = await this.client.storage.from(this.cfg.bucket).list(prefix, { limit: 1000 });
    if (error) throw new Error(`storage list: ${error.message}`);
    for (const f of folders ?? []) {
      if (f.id) {
        out.push(prefix ? `${prefix}/${f.name}` : f.name);
        continue;
      }
      const sub = prefix ? `${prefix}/${f.name}` : f.name;
      let offset = 0;
      for (;;) {
        const { data: files, error: e2 } = await this.client.storage.from(this.cfg.bucket).list(sub, { limit: 1000, offset });
        if (e2) throw new Error(`storage list: ${e2.message}`);
        for (const file of files ?? []) out.push(`${sub}/${file.name}`);
        if (!files || files.length < 1000) break;
        offset += 1000;
      }
    }
    return out;
  }
}

export class MemoryStorage implements StorageProvider {
  objects = new Map<string, { data: Buffer; contentType: string }>();
  failDeletes = 0;
  async put(key: string, data: Buffer, contentType: string) {
    if (this.objects.has(key)) throw new Error("exists");
    this.objects.set(key, { data, contentType });
  }
  async get(key: string) {
    return this.objects.get(key)?.data ?? null;
  }
  async delete(key: string) {
    if (this.failDeletes > 0) {
      this.failDeletes--;
      throw new Error("mock delete failure");
    }
    this.objects.delete(key);
  }
  async list(prefix: string) {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix));
  }
}
