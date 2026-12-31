import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { recordAudit } from "@/lib/audit";
import type { Principal } from "@/lib/rbac";
import type { UserSummary } from "@/types/domain";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_active: boolean;
  last_login_at: Date | null;
  created_at: Date;
}

const USER_SELECT = `
  SELECT u.id, u.email, u.display_name, r.name AS role, u.is_active, u.last_login_at, u.created_at
  FROM users u JOIN roles r ON r.id = u.role_id`;

function toSummary(row: UserRow): UserSummary {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listUsers(): Promise<UserSummary[]> {
  const result = await query<UserRow>(`${USER_SELECT} ORDER BY u.created_at ASC`);
  return result.rows.map(toSummary);
}

export async function getUser(id: string): Promise<UserSummary | null> {
  const result = await query<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [id]);
  return result.rows[0] ? toSummary(result.rows[0]) : null;
}

export async function createUser(
  input: { email: string; displayName: string; password: string; role: string },
  principal: Principal,
  ip: string,
): Promise<UserSummary> {
  const existing = await query("SELECT id FROM users WHERE lower(email) = lower($1)", [input.email]);
  if (existing.rows[0]) throw conflict("A user with this email already exists");
  const role = await query<{ id: string }>("SELECT id FROM roles WHERE name = $1", [input.role]);
  if (!role.rows[0]) throw badRequest("Unknown role");

  const passwordHash = await bcrypt.hash(input.password, 10);
  const inserted = await query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name, role_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [input.email.trim(), passwordHash, input.displayName, role.rows[0].id],
  );
  const user = await getUser(inserted.rows[0].id);
  if (!user) throw new Error("User insert did not return a row");
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "user.created",
    targetType: "user",
    targetId: user.id,
    ip,
    metadata: { email: user.email, role: user.role },
  });
  return user;
}

export async function updateUser(
  id: string,
  input: { displayName?: string; role?: string; isActive?: boolean; password?: string },
  principal: Principal,
  ip: string,
): Promise<UserSummary> {
  const existing = await query<{ id: string; role: string; is_active: boolean }>(
    `SELECT u.id, r.name AS role, u.is_active
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [id],
  );
  const current = existing.rows[0];
  if (!current) throw notFound("User not found");

  const isSelf = principal.kind === "user" && principal.id === id;
  if (isSelf && input.isActive === false) {
    throw badRequest("You cannot disable your own account");
  }
  if (isSelf && input.role && input.role !== current.role) {
    throw badRequest("You cannot change your own role");
  }

  const losesAdmin =
    current.role === "admin" &&
    current.is_active &&
    (input.isActive === false || (input.role !== undefined && input.role !== "admin"));
  if (losesAdmin) {
    const others = await query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'admin' AND u.is_active = true AND u.id <> $1`,
      [id],
    );
    if ((others.rows[0]?.count ?? 0) === 0) {
      throw badRequest("At least one active admin account is required");
    }
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (input.displayName !== undefined) add("display_name", input.displayName);
  if (input.isActive !== undefined) add("is_active", input.isActive);
  if (input.role !== undefined) {
    const role = await query<{ id: string }>("SELECT id FROM roles WHERE name = $1", [input.role]);
    if (!role.rows[0]) throw badRequest("Unknown role");
    add("role_id", role.rows[0].id);
  }
  if (input.password !== undefined) {
    add("password_hash", await bcrypt.hash(input.password, 10));
  }
  if (sets.length > 0) {
    params.push(id);
    await query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${params.length}`, params);
  }

  // Disabling an account or changing its password signs out its sessions.
  if (input.isActive === false || input.password !== undefined) {
    await query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [
      id,
    ]);
  }

  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "user.updated",
    targetType: "user",
    targetId: id,
    ip,
    metadata: {
      fields: Object.keys(input).filter((key) => key !== "password"),
      passwordChanged: input.password !== undefined,
    },
  });

  const updated = await getUser(id);
  if (!updated) throw notFound("User not found");
  return updated;
}

/** Signs out every session of a user. */
export async function revokeUserSessions(
  id: string,
  principal: Principal,
  ip: string,
): Promise<void> {
  const existing = await query("SELECT id FROM users WHERE id = $1", [id]);
  if (!existing.rows[0]) throw notFound("User not found");
  await query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [
    id,
  ]);
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "user.sessions_revoked",
    targetType: "user",
    targetId: id,
    ip,
  });
}
