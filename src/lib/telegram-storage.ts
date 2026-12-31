import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { query } from "@/lib/db";
import { checksum } from "@/lib/crypto";

const CHUNK_SIZE = 45 * 1024 * 1024; // 45 MB, under Telegram's 50 MB limit
const TELEGRAM_API = "https://api.telegram.org";

export interface TelegramChunk {
  messageId: number;
  fileId: string;
  size: number;
}

export interface TelegramStoredObject {
  path: string;
  sizeBytes: number;
  mimeType: string;
  checksum: string;
  chunkCount: number;
  chunks: TelegramChunk[];
  createdAt: string;
}

function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return token;
}

function channelId(): string {
  const id = process.env.TELEGRAM_CHANNEL_ID;
  if (!id) throw new Error("TELEGRAM_CHANNEL_ID is not set");
  return id;
}

function storageKey(): Buffer {
  const hex = process.env.TELEGRAM_STORAGE_KEY;
  if (!hex || hex.length !== 64) {
    throw new Error("TELEGRAM_STORAGE_KEY must be 32 bytes (64 hex chars)");
  }
  return Buffer.from(hex, "hex");
}

function isTelegramConfigured(): boolean {
  return Boolean(
    process.env.TELEGRAM_BOT_TOKEN &&
      process.env.TELEGRAM_CHANNEL_ID &&
      process.env.TELEGRAM_STORAGE_KEY &&
      process.env.TELEGRAM_STORAGE_KEY.length === 64,
  );
}

function encrypt(plain: Buffer): Buffer {
  const key = storageKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  // layout: IV(12) + authTag(16) + ciphertext
  return Buffer.concat([iv, tag, encrypted]);
}

function decrypt(blob: Buffer): Buffer {
  const key = storageKey();
  if (blob.length < 28) throw new Error("Telegram blob too small");
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const ciphertext = blob.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

async function telegramRequest(method: string, body?: FormData | Record<string, string>): Promise<any> {
  const token = botToken();
  const url = `${TELEGRAM_API}/bot${token}/${method}`;
  const init: RequestInit = { method: "POST" };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  const json = (await res.json()) as { ok: boolean; result?: any; description?: string };
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
  }
  return json.result;
}

export async function uploadTelegramObject(
  path: string,
  data: Buffer,
  mimeType = "application/octet-stream",
): Promise<TelegramStoredObject> {
  if (!isTelegramConfigured()) throw new Error("Telegram storage is not configured");
  const digest = checksum(data);
  const encrypted = encrypt(data);

  const chunks: TelegramChunk[] = [];
  const chatId = channelId();
  for (let offset = 0; offset < encrypted.length; offset += CHUNK_SIZE) {
    const part = encrypted.subarray(offset, offset + CHUNK_SIZE);
    const form = new FormData();
    form.append("chat_id", chatId);
    const blob = new Blob([new Uint8Array(part)], { type: "application/octet-stream" });
    form.append("document", blob, `chunk_${chunks.length}.bin`);
    const result = await telegramRequest("sendDocument", form);
    const doc = result.document;
    chunks.push({
      messageId: result.message_id,
      fileId: doc.file_id,
      size: part.length,
    });
  }

  const stored: TelegramStoredObject = {
    path,
    sizeBytes: data.length,
    mimeType,
    checksum: digest,
    chunkCount: chunks.length,
    chunks,
    createdAt: new Date().toISOString(),
  };

  await query(
    `INSERT INTO telegram_storage_objects (path, size_bytes, mime_type, checksum, chunk_count, chunks)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (path) DO UPDATE SET
       size_bytes = EXCLUDED.size_bytes,
       mime_type = EXCLUDED.mime_type,
       checksum = EXCLUDED.checksum,
       chunk_count = EXCLUDED.chunk_count,
       chunks = EXCLUDED.chunks,
       updated_at = now()`,
    [path, data.length, mimeType, digest, chunks.length, JSON.stringify(chunks)],
  );

  return stored;
}

export async function downloadTelegramObject(
  path: string,
): Promise<{ data: Buffer; mimeType: string; checksum: string } | null> {
  if (!isTelegramConfigured()) throw new Error("Telegram storage is not configured");
  const result = await query<{
    size_bytes: string;
    mime_type: string;
    checksum: string;
    chunks: TelegramChunk[];
  }>("SELECT size_bytes, mime_type, checksum, chunks FROM telegram_storage_objects WHERE path = $1", [path]);
  if (result.rows.length === 0) return null;
  const row = result.rows[0];

  const parts: Buffer[] = [];
  for (const chunk of row.chunks) {
    const file = await telegramRequest("getFile", { file_id: chunk.fileId });
    const filePath = file.file_path as string;
    const url = `${TELEGRAM_API}/file/bot${botToken()}/${filePath}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Telegram download failed: HTTP ${res.status}`);
    const bytes = await res.arrayBuffer();
    parts.push(Buffer.from(bytes));
  }
  const encrypted = Buffer.concat(parts);
  const plain = decrypt(encrypted);
  const digest = checksum(plain);
  if (digest !== row.checksum) {
    throw new Error(`Telegram object checksum mismatch for ${path}`);
  }
  return { data: plain, mimeType: row.mime_type, checksum: row.checksum };
}

export async function deleteTelegramObject(path: string): Promise<boolean> {
  if (!isTelegramConfigured()) throw new Error("Telegram storage is not configured");
  const result = await query<{ chunks: TelegramChunk[] }>(
    "SELECT chunks FROM telegram_storage_objects WHERE path = $1",
    [path],
  );
  if (result.rows.length === 0) return false;
  const chatId = channelId();
  for (const chunk of result.rows[0].chunks) {
    try {
      await telegramRequest("deleteMessage", {
        chat_id: chatId,
        message_id: String(chunk.messageId),
      });
    } catch (error) {
      // Best effort; continue removing the index row.
      console.error("[telegram-storage] deleteMessage failed", error);
    }
  }
  await query("DELETE FROM telegram_storage_objects WHERE path = $1", [path]);
  return true;
}

export async function listTelegramObjects(prefix?: string): Promise<TelegramStoredObject[]> {
  const params: unknown[] = [];
  let sql = "SELECT path, size_bytes, mime_type, checksum, chunk_count, chunks, created_at FROM telegram_storage_objects";
  if (prefix) {
    sql += " WHERE path LIKE $1";
    params.push(`${prefix}%`);
  }
  sql += " ORDER BY created_at DESC";
  const result = await query<{
    path: string;
    size_bytes: string;
    mime_type: string;
    checksum: string;
    chunk_count: number;
    chunks: TelegramChunk[];
    created_at: Date;
  }>(sql, params);
  return result.rows.map((row) => ({
    path: row.path,
    sizeBytes: Number(row.size_bytes),
    mimeType: row.mime_type,
    checksum: row.checksum,
    chunkCount: row.chunk_count,
    chunks: row.chunks,
    createdAt: row.created_at.toISOString(),
  }));
}

export { isTelegramConfigured };
