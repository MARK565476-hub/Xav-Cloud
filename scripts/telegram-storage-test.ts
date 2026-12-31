import "dotenv/config";
import { readFileSync } from "node:fs";
import { uploadTelegramObject, downloadTelegramObject, deleteTelegramObject, listTelegramObjects, isTelegramConfigured } from "../src/lib/telegram-storage";
import { closePool } from "../src/lib/db";

async function main() {
  const [, , cmd, ...args] = process.argv;
  if (cmd === "upload") {
    const file = args[0];
    const path = args[1] ?? file;
    const data = readFileSync(file);
    const stored = await uploadTelegramObject(path, data);
    console.log(`Uploaded ${path}: ${stored.sizeBytes} bytes in ${stored.chunkCount} chunk(s)`);
  } else if (cmd === "download") {
    const path = args[0];
    const out = args[1] ?? path;
    const obj = await downloadTelegramObject(path);
    if (!obj) { console.error("Not found"); process.exit(1); }
    const { writeFileSync } = await import("node:fs");
    writeFileSync(out, obj.data);
    console.log(`Downloaded ${path} -> ${out}: ${obj.data.length} bytes, checksum ok`);
  } else if (cmd === "delete") {
    const ok = await deleteTelegramObject(args[0]);
    console.log(ok ? "Deleted" : "Not found");
  } else if (cmd === "list") {
    const list = await listTelegramObjects(args[0]);
    for (const o of list) console.log(`${o.path} | ${o.sizeBytes} bytes | ${o.chunkCount} chunk(s) | ${o.createdAt}`);
  } else if (cmd === "check") {
    console.log("configured:", isTelegramConfigured());
  } else {
    console.log("Usage: tsx scripts/telegram-storage-test.ts <upload|download|delete|list|check> ...");
  }
  await closePool();
}

main().catch((e) => { console.error(e); process.exit(1); });
