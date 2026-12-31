import "dotenv/config";
import bcrypt from "bcryptjs";
import { Client } from "pg";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const email = process.env.SEED_ADMIN_EMAIL ?? "admin@xavcloud.local";
  const password = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe!12345";
  if (password.length < 10) {
    console.error("SEED_ADMIN_PASSWORD must be at least 10 characters");
    process.exit(1);
  }
  const ssl = ["true", "1"].includes(process.env.DATABASE_SSL ?? "")
    ? { rejectUnauthorized: false }
    : undefined;
  const client = new Client({ connectionString: databaseUrl, ssl });
  await client.connect();
  try {
    const tableCheck = await client.query<{ exists: boolean }>(
      "SELECT to_regclass('public.users') IS NOT NULL AS exists",
    );
    if (!tableCheck.rows[0]?.exists) {
      throw new Error("Schema is missing. Run npm run db:migrate first.");
    }

    const role = await client.query<{ id: string }>("SELECT id FROM roles WHERE name = 'admin'");
    if (!role.rows[0]) throw new Error("Admin role missing; re-run migrations");

    const existing = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE lower(email) = lower($1)",
      [email],
    );
    if (existing.rows[0]) {
      console.log(`Admin account already exists: ${email} (password unchanged)`);
    } else {
      const hash = await bcrypt.hash(password, 10);
      await client.query(
        `INSERT INTO users (email, password_hash, display_name, role_id)
         VALUES ($1, $2, 'XAV Administrator', $3)`,
        [email, hash, role.rows[0].id],
      );
      console.log("\nAdmin account created:");
      console.log(`  email:    ${email}`);
      console.log(`  password: ${password}`);
      console.log("Change this password after your first sign-in.\n");
    }

    await client.query(
      `INSERT INTO provider_accounts (name, provider, region, max_workers, max_concurrent_jobs, notes)
       VALUES
         ('Render fleet', 'render', 'oregon', 10, 10, 'Normal worker services on Render'),
         ('Docker fleet', 'docker', 'local', 10, 20, 'Docker-based worker deployments')
       ON CONFLICT (name) DO NOTHING`,
    );
    console.log("Provider accounts ready: Render fleet, Docker fleet.");
    console.log("Seed complete.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
