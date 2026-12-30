"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { MoreHorizontal, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  banned: boolean;
  banReason: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  isSelf: boolean;
}

interface UserTableProps {
  users: AdminUserRow[];
  search: string;
}

interface ApiErrorBody {
  error?: { message?: string };
}

type DialogState =
  | { kind: "create" }
  | { kind: "ban"; user: AdminUserRow }
  | { kind: "unban"; user: AdminUserRow }
  | { kind: "reset"; user: AdminUserRow }
  | { kind: "sessions"; user: AdminUserRow }
  | null;

const ROLE_ITEMS = [
  { value: "user", label: "Member" },
  { value: "admin", label: "Admin" },
];

const CREATE_ROLE_ITEMS = [
  { value: "user", label: "Member — day-to-day use" },
  { value: "admin", label: "Admin — manage people and settings" },
];

function friendlyDate(value: string | null): string {
  if (!value) return "Never";
  try {
    return format(new Date(value), "MMM d, y");
  } catch {
    return value;
  }
}

export function UserTable({ users, search }: UserTableProps) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);

  const [createName, setCreateName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRole, setCreateRole] = useState("user");

  const [banReason, setBanReason] = useState("");
  const [resetPassword, setResetPassword] = useState("");

  async function request(
    url: string,
    method: string,
    body?: unknown,
  ): Promise<Record<string, unknown> | null> {
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(payload.error?.message ?? "That didn't save. Try again.");
        return null;
      }
      return (await response.json().catch(() => ({}))) as Record<string, unknown>;
    } catch {
      setError("That didn't save. Try again.");
      return null;
    }
  }

  function closeDialog() {
    setDialog(null);
    setError("");
    setBanReason("");
    setResetPassword("");
  }

  async function submitCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPendingId("create");
    const result = await request("/api/v1/admin/users", "POST", {
      name: createName.trim(),
      email: createEmail.trim(),
      password: createPassword,
      role: createRole,
    });
    setPendingId(null);
    if (!result) return;
    setCreateName("");
    setCreateEmail("");
    setCreatePassword("");
    setCreateRole("user");
    closeDialog();
    setNotice("Person added. Share their sign-in details privately.");
    router.refresh();
  }

  async function changeRole(user: AdminUserRow, role: string) {
    if (role === user.role) return;
    setPendingId(user.id);
    const result = await request(`/api/v1/admin/users/${user.id}`, "PATCH", { role });
    setPendingId(null);
    if (!result) return;
    setNotice(role === "admin" ? `${user.name} is now an app admin.` : `${user.name} is now a member.`);
    router.refresh();
  }

  async function submitAction() {
    if (!dialog || dialog.kind === "create") return;
    const { user, kind } = dialog;
    setPendingId(user.id);

    let result: Record<string, unknown> | null = null;
    if (kind === "ban") {
      result = await request(`/api/v1/admin/users/${user.id}`, "PATCH", {
        banned: true,
        banReason: banReason.trim() || undefined,
      });
    } else if (kind === "unban") {
      result = await request(`/api/v1/admin/users/${user.id}`, "PATCH", { banned: false });
    } else if (kind === "reset") {
      result = await request(`/api/v1/admin/users/${user.id}`, "PATCH", {
        password: resetPassword,
      });
    } else if (kind === "sessions") {
      result = await request(`/api/v1/admin/users/${user.id}`, "DELETE");
    }

    setPendingId(null);
    if (!result) return;

    if (kind === "ban") setNotice(`${user.name} can no longer sign in.`);
    if (kind === "unban") setNotice(`${user.name} can sign in again.`);
    if (kind === "reset") setNotice("Password updated. Share it with them privately.");
    if (kind === "sessions") setNotice("Sessions revoked. They'll need to sign in again.");
    closeDialog();
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        People who can sign in to this Hearth. Adding someone here creates their account — you can
        also invite people to a specific property from that property&apos;s settings.
      </p>

      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form method="get" action="/admin/users" className="flex items-center gap-2">
          <Label htmlFor="user-search" className="sr-only">
            Search people
          </Label>
          <Input
            id="user-search"
            name="q"
            defaultValue={search}
            placeholder="Search by name or email"
            className="h-10 w-64"
          />
          <Button type="submit" variant="outline" className="h-10 px-3">
            Search
          </Button>
        </form>
        <Button
          type="button"
          className="h-10 gap-1.5 px-4"
          onClick={() => {
            setError("");
            setNotice("");
            setDialog({ kind: "create" });
          }}
        >
          <UserPlus className="size-4" aria-hidden />
          Add a person
        </Button>
      </div>

      {users.length === 0 ? (
        <div className="rounded-[1rem] border border-border bg-muted/20 px-6 py-8 text-center">
          <p className="font-heading text-lg font-medium text-foreground">No people found</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Try a different search, or add someone to get them started.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Person</TableHead>
                  <TableHead className="h-11 px-4">Role</TableHead>
                  <TableHead className="h-11 px-4">Status</TableHead>
                  <TableHead className="h-11 px-4">Last seen</TableHead>
                  <TableHead className="h-11 px-4 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const pending = pendingId === user.id;
                  return (
                    <TableRow key={user.id} className="[&>td]:py-3">
                      <TableCell className="px-4">
                        <div className="font-medium text-foreground">
                          {user.name}
                          {user.isSelf ? (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              (you)
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted-foreground">{user.email}</div>
                      </TableCell>
                      <TableCell className="px-4">
                        <Select
                          items={ROLE_ITEMS}
                          value={user.role}
                          disabled={pending || user.isSelf}
                          onValueChange={(value) => {
                            if (typeof value === "string") void changeRole(user, value);
                          }}
                        >
                          <SelectTrigger
                            aria-label={`Role for ${user.name}`}
                            className="h-8 w-28"
                            disabled={pending || user.isSelf}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ROLE_ITEMS.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={user.banned ? "destructive" : "success"}>
                            {user.banned ? "Banned" : "Active"}
                          </Badge>
                          {user.banned && user.banReason ? (
                            <span className="text-xs text-muted-foreground">{user.banReason}</span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 text-sm text-muted-foreground">
                        {friendlyDate(user.lastSeenAt)}
                        <div className="text-xs text-muted-foreground/80">
                          Joined {friendlyDate(user.createdAt)}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            className="inline-flex size-8 items-center justify-center rounded-[0.625rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            aria-label={`Actions for ${user.name}`}
                            disabled={pending}
                          >
                            <MoreHorizontal className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem
                              onClick={() => {
                                setError("");
                                setNotice("");
                                setResetPassword("");
                                setDialog({ kind: "reset", user });
                              }}
                            >
                              Reset password
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setError("");
                                setNotice("");
                                setDialog({ kind: "sessions", user });
                              }}
                            >
                              Revoke sessions
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {user.banned ? (
                              <DropdownMenuItem
                                onClick={() => {
                                  setError("");
                                  setNotice("");
                                  setDialog({ kind: "unban", user });
                                }}
                              >
                                Restore access
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                className="text-destructive"
                                disabled={user.isSelf}
                                onClick={() => {
                                  setError("");
                                  setNotice("");
                                  setBanReason("");
                                  setDialog({ kind: "ban", user });
                                }}
                              >
                                Ban person
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <p className="text-xs leading-5 text-muted-foreground">
        Banning someone ends their sessions and revokes their API keys. You can undo it at any time.
      </p>

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          {dialog?.kind === "create" ? (
            <form onSubmit={submitCreate} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Add a person</DialogTitle>
                <DialogDescription>
                  Create an account they can sign in with. Share the password privately — they can
                  change it later in Settings.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="create-name">Name</Label>
                <Input
                  id="create-name"
                  required
                  value={createName}
                  onChange={(event) => setCreateName(event.target.value)}
                  placeholder="Jordan Rivera"
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-email">Email</Label>
                <Input
                  id="create-email"
                  type="email"
                  required
                  value={createEmail}
                  onChange={(event) => setCreateEmail(event.target.value)}
                  placeholder="jordan@example.com"
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-password">Temporary password</Label>
                <Input
                  id="create-password"
                  type="password"
                  required
                  minLength={8}
                  value={createPassword}
                  onChange={(event) => setCreatePassword(event.target.value)}
                  placeholder="At least 8 characters"
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-role">Role</Label>
                <Select
                  items={CREATE_ROLE_ITEMS}
                  value={createRole}
                  onValueChange={(value) => {
                    if (typeof value === "string") setCreateRole(value);
                  }}
                >
                  <SelectTrigger id="create-role" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CREATE_ROLE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pendingId === "create"}>
                  {pendingId === "create" ? "Adding..." : "Add person"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}

          {dialog?.kind === "ban" ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Ban {dialog.user.name}?</DialogTitle>
                <DialogDescription>
                  They&apos;ll be signed out everywhere, their API keys will stop working, and they
                  won&apos;t be able to sign back in until you restore access.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="ban-reason">Reason (optional)</Label>
                <Textarea
                  id="ban-reason"
                  value={banReason}
                  onChange={(event) => setBanReason(event.target.value)}
                  placeholder="Shown to admins in the audit log"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Keep access
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pendingId === dialog.user.id}
                  onClick={() => void submitAction()}
                >
                  {pendingId === dialog.user.id ? "Banning..." : "Ban person"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}

          {dialog?.kind === "unban" ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Restore access for {dialog.user.name}?</DialogTitle>
                <DialogDescription>
                  They&apos;ll be able to sign in again right away. Their API keys stay revoked.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Keep banned
                </Button>
                <Button
                  type="button"
                  disabled={pendingId === dialog.user.id}
                  onClick={() => void submitAction()}
                >
                  {pendingId === dialog.user.id ? "Restoring..." : "Restore access"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}

          {dialog?.kind === "reset" ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Reset password for {dialog.user.name}</DialogTitle>
                <DialogDescription>
                  Set a new password for {dialog.user.email}. Share it privately so they can sign
                  in and change it themselves.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="reset-password">New password</Label>
                <Input
                  id="reset-password"
                  type="password"
                  minLength={8}
                  value={resetPassword}
                  onChange={(event) => setResetPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  className="h-10"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={pendingId === dialog.user.id || resetPassword.length < 8}
                  onClick={() => void submitAction()}
                >
                  {pendingId === dialog.user.id ? "Saving..." : "Set password"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}

          {dialog?.kind === "sessions" ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Revoke sessions for {dialog.user.name}?</DialogTitle>
                <DialogDescription>
                  They&apos;ll be signed out on every device and need to sign in again.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Keep sessions
                </Button>
                <Button
                  type="button"
                  disabled={pendingId === dialog.user.id}
                  onClick={() => void submitAction()}
                >
                  {pendingId === dialog.user.id ? "Revoking..." : "Revoke sessions"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}

          {error && dialog ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
