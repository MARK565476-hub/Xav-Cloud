"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Plus, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { apiFetch } from "@/lib/api-client";
import { formatRelative } from "@/lib/format";
import type { UserSummary } from "@/types/domain";
import { cn } from "@/lib/utils";

const ROLES = ["admin", "operator", "viewer"] as const;

export function UsersPanel({
  initialUsers,
  currentUserId,
  readOnly = false,
}: {
  initialUsers: UserSummary[];
  currentUserId: string | null;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<(typeof ROLES)[number]>("operator");
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<UserSummary | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);

  function resetCreateForm() {
    setEmail("");
    setDisplayName("");
    setPassword("");
    setRole("operator");
    setError(null);
  }

  async function createUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await apiFetch<{ user: UserSummary }>("/api/users", {
        method: "POST",
        body: JSON.stringify({ email, displayName, password, role }),
      });
      setUsers((current) => [...current, result.user]);
      setOpen(false);
      resetCreateForm();
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create user");
    } finally {
      setPending(false);
    }
  }

  async function patchUser(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    setError(null);
    try {
      const result = await apiFetch<{ user: UserSummary }>(`/api/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setUsers((current) => current.map((user) => (user.id === id ? result.user : user)));
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update user");
    } finally {
      setBusyId(null);
    }
  }

  async function resetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetFor) return;
    setBusyId(resetFor.id);
    setResetError(null);
    try {
      const result = await apiFetch<{ user: UserSummary }>(`/api/users/${resetFor.id}`, {
        method: "PATCH",
        body: JSON.stringify({ password: newPassword }),
      });
      setUsers((current) => current.map((user) => (user.id === resetFor.id ? result.user : user)));
      setResetFor(null);
      setNewPassword("");
      router.refresh();
    } catch (requestError) {
      setResetError(requestError instanceof Error ? requestError.message : "Could not reset password");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="max-w-2xl text-[11px] leading-relaxed text-white/35">
          Each person signs in with their own email and password and stays signed in with a secure
          session cookie. Passwords are hashed with bcrypt and are never stored in cookies. Sessions
          end when you disable an account or reset its password.
        </p>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) resetCreateForm();
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" disabled={readOnly}>
              <Plus className="h-3.5 w-3.5" /> New user
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create a user</DialogTitle>
              <DialogDescription>
                Give this person their email and password. They can sign in right away.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={createUser} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="user-email">Email</Label>
                <Input
                  id="user-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@example.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="user-name">Display name</Label>
                <Input
                  id="user-name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Nitu Devi"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="user-role">Role</Label>
                <Select
                  id="user-role"
                  value={role}
                  onChange={(event) => setRole(event.target.value as (typeof ROLES)[number])}
                >
                  <option value="admin">admin — full control</option>
                  <option value="operator">operator — run jobs, manage workers</option>
                  <option value="viewer">viewer — read only</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="user-password">Password</Label>
                <Input
                  id="user-password"
                  type="text"
                  required
                  minLength={10}
                  maxLength={200}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 10 characters"
                />
                <p className="text-[10px] text-white/30">
                  Share it with the user in private. They can ask you to reset it later.
                </p>
              </div>
              {error && <div className="text-[11px] text-red-300">{error}</div>}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create user
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {error && !open && <div className="text-[11px] text-red-300">{error}</div>}

      {users.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-3 py-4 text-xs text-white/35">
          <Users className="h-4 w-4" /> No users yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
          <table className="w-full min-w-[720px] text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                <th className="px-3 py-2.5 font-medium">User</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Last login</th>
                <th className="px-3 py-2.5 font-medium">State</th>
                <th className="px-3 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = user.id === currentUserId;
                const busy = busyId === user.id;
                return (
                  <tr
                    key={user.id}
                    className={cn(
                      "border-b border-white/[0.04] last:border-0",
                      !user.isActive && "opacity-50",
                    )}
                  >
                    <td className="px-3 py-2.5">
                      <div className="text-white/75">
                        {user.displayName}
                        {isSelf && <span className="ml-1.5 text-[10px] text-white/35">(you)</span>}
                      </div>
                      <div className="text-[10px] text-white/35">{user.email}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {isSelf ? (
                        <span className="text-white/50">{user.role}</span>
                      ) : (
                        <Select
                          className="h-7 w-[110px] text-[11px]"
                          value={user.role}
                          disabled={readOnly || busy}
                          onChange={(event) => patchUser(user.id, { role: event.target.value })}
                        >
                          {ROLES.map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </Select>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-white/40">
                      {user.lastLoginAt ? formatRelative(user.lastLoginAt) : "never"}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={user.isActive ? "ok" : "disabled"} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly || busy}
                          onClick={() => {
                            setResetFor(user);
                            setNewPassword("");
                            setResetError(null);
                          }}
                        >
                          <KeyRound className="h-3 w-3" /> Reset password
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly || busy || isSelf}
                          onClick={() => patchUser(user.id, { isActive: !user.isActive })}
                        >
                          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserPlus className="h-3 w-3" />}
                          {user.isActive ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={resetFor !== null}
        onOpenChange={(next) => {
          if (!next) {
            setResetFor(null);
            setNewPassword("");
            setResetError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Set a new password for {resetFor?.email}. All of this user&apos;s sessions will end.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={resetPassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reset-password">New password</Label>
              <Input
                id="reset-password"
                type="text"
                required
                minLength={10}
                maxLength={200}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="At least 10 characters"
              />
            </div>
            {resetError && <div className="text-[11px] text-red-300">{resetError}</div>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setResetFor(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busyId !== null}>
                {busyId !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save new password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
