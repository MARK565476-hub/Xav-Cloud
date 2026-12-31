import { query } from "@/lib/db";
import { createSession, verifyPassword, type AuthUser } from "@/lib/auth";
import { forbidden, unauthorized } from "@/lib/errors";
import { recordAudit, recordEvent } from "@/lib/audit";

export async function loginUser(
  email: string,
  password: string,
  ip: string,
  userAgent: string,
  rememberMe = true,
): Promise<AuthUser> {
  const result = await query<{
    id: string;
    email: string;
    display_name: string;
    password_hash: string;
    is_active: boolean;
    role: string;
  }>(
    `SELECT u.id, u.email, u.display_name, u.password_hash, u.is_active, r.name AS role
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE lower(u.email) = lower($1)`,
    [email],
  );
  const user = result.rows[0];
  const passwordOk = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !passwordOk) {
    await recordAudit({
      actorType: "system",
      actorId: null,
      action: "auth.login_failed",
      targetType: "user",
      targetId: email,
      ip,
    });
    throw unauthorized("Invalid email or password");
  }
  if (!user.is_active) {
    throw forbidden("This account is disabled");
  }

  const session = await createSession(user.id, { ip, userAgent }, { rememberMe });
  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [user.id]);
  await recordAudit({
    actorType: "user",
    actorId: user.id,
    action: "auth.login",
    targetType: "session",
    targetId: user.id,
    ip,
  });
  await recordEvent({
    source: "auth",
    category: "auth.login",
    message: `${user.email} signed in`,
    metadata: { role: user.role },
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
    sessionId: session.token.slice(0, 8),
  };
}
