import "dotenv/config";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

/**
 * Optional local PostgreSQL-compatible server for machines without Docker.
 * PGlite is the real PostgreSQL engine compiled to WebAssembly. Use a real
 * managed PostgreSQL instance in production.
 */
async function main() {
  const port = Number(process.env.PGLITE_PORT ?? "5432");
  const dataDir = path.resolve(process.env.PGLITE_DATA_DIR ?? ".tmp/pglite");
  const db = await PGlite.create({ dataDir });
  const server = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port,
    maxConnections: 20,
  });
  await server.start();
  console.log(`Local PostgreSQL-compatible server on 127.0.0.1:${port} (data: ${dataDir})`);
  const shutdown = async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error("Local database failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
