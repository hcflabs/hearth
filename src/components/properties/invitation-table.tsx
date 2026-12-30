"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Badge } from "@/components/ui/badge";
import { PROPERTY_ROLE_OPTIONS, propertyRoleLabel } from "@/lib/properties";

export interface InvitationRow {
  id: string;
  email: string;
  role: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

interface InvitationTableProps {
  propertyId: string;
  invitations: InvitationRow[];
}

interface ApiErrorBody {
  error?: { message?: string };
}

const ROLE_ITEMS = PROPERTY_ROLE_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

const STATUS_LABELS: Record<InvitationRow["status"], string> = {
  pending: "Pending",
  accepted: "Accepted",
  revoked: "Revoked",
  expired: "Expired",
};

const STATUS_VARIANTS: Record<
  InvitationRow["status"],
  "secondary" | "success" | "outline" | "warning"
> = {
  pending: "secondary",
  accepted: "success",
  revoked: "outline",
  expired: "warning",
};

function friendlyDate(value: string): string {
  try {
    return format(new Date(value), "MMM d, y");
  } catch {
    return value;
  }
}

export function InvitationTable({ propertyId, invitations }: InvitationTableProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdLinks, setCreatedLinks] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InvitationRow | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  async function createInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That invite didn't go through. Try again.");
        return;
      }
      const body = (await response.json()) as {
        invitation: { id: string };
        url: string;
      };
      setCreatedLinks((previous) => ({ ...previous, [body.invitation.id]: body.url }));
      setEmail("");
      setNotice("Invite link ready. Copy it and share it with them.");
      router.refresh();
    } catch {
      setError("That invite didn't go through. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function copyLink(invitationId: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(invitationId);
      setNotice("Invite link copied.");
      window.setTimeout(() => setCopiedId((current) => (current === invitationId ? null : current)), 2000);
    } catch {
      setError("We couldn't copy automatically. Select the link and copy it by hand.");
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevokingId(revokeTarget.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/v1/properties/${propertyId}/invitations?invitationId=${encodeURIComponent(revokeTarget.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That invite didn't change. Try again.");
        return;
      }
      setCreatedLinks((previous) => {
        const next = { ...previous };
        delete next[revokeTarget.id];
        return next;
      });
      setRevokeTarget(null);
      setNotice("Invite revoked.");
      router.refresh();
    } catch {
      setError("That invite didn't change. Try again.");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        Invite someone by email and choose what they can do here. You&apos;ll get a one-time
        link that expires in seven days — copy it and send it however you normally share
        links.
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
        <p
          role="status"
          className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success"
        >
          {notice}
        </p>
      ) : null}

      <form
        onSubmit={createInvite}
        className="grid gap-4 rounded-[1rem] bg-muted/30 p-5 ring-1 ring-foreground/10 sm:grid-cols-[1fr_9rem_auto] sm:items-end"
      >
        <div className="space-y-2">
          <Label htmlFor="invite-email-input">Email</Label>
          <Input
            id="invite-email-input"
            name="email"
            type="email"
            required
            placeholder="neighbour@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-role-select">Access</Label>
          <Select
            items={ROLE_ITEMS}
            value={role}
            onValueChange={(value) => {
              if (typeof value === "string") setRole(value);
            }}
          >
            <SelectTrigger id="invite-role-select" className="h-10 w-full">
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
          <p className="text-xs leading-5 text-muted-foreground sm:hidden">
            Viewers can look around. Editors can add and change records. Owners can manage people
            and settings.
          </p>
        </div>
        <Button type="submit" className="h-10 px-4" disabled={pending}>
          {pending ? "Making link..." : "Create invite link"}
        </Button>
        <p className="text-xs leading-5 text-muted-foreground sm:col-span-3">
          Viewers can look around. Editors can add and change records. Owners can manage people
          and settings.
        </p>
      </form>

      {invitations.length === 0 ? (
        <div className="rounded-[1rem] border border-border bg-muted/20 px-6 py-8 text-center">
          <p className="font-heading text-lg font-medium text-foreground">No invites yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            When you invite someone, they&apos;ll show up here with their status.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Email</TableHead>
                  <TableHead className="h-11 px-4">Access</TableHead>
                  <TableHead className="h-11 px-4">Status</TableHead>
                  <TableHead className="h-11 px-4">Link expires</TableHead>
                  <TableHead className="h-11 px-4 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((invitation) => {
                  const pendingRow = invitation.status === "pending";
                  const link = createdLinks[invitation.id];
                  const busy = revokingId === invitation.id;
                  return (
                    <TableRow key={invitation.id} className="[&>td]:py-3">
                      <TableCell className="px-4">
                        <div className="font-medium text-foreground">{invitation.email}</div>
                        <div className="text-xs text-muted-foreground">
                          Invited {friendlyDate(invitation.createdAt)}
                        </div>
                      </TableCell>
                      <TableCell className="px-4">
                        <span className="text-sm text-foreground">
                          {propertyRoleLabel(invitation.role)}
                        </span>
                      </TableCell>
                      <TableCell className="px-4">
                        <Badge variant={STATUS_VARIANTS[invitation.status]}>
                          {STATUS_LABELS[invitation.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-4 text-sm text-muted-foreground">
                        {friendlyDate(invitation.expiresAt)}
                      </TableCell>
                      <TableCell className="px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {pendingRow && link ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5"
                              onClick={() => void copyLink(invitation.id, link)}
                            >
                              {copiedId === invitation.id ? "Copied" : "Copy link"}
                            </Button>
                          ) : null}
                          {pendingRow ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2.5 text-muted-foreground hover:text-foreground"
                              disabled={busy}
                              onClick={() => {
                                setError("");
                                setNotice("");
                                setRevokeTarget(invitation);
                              }}
                            >
                              Revoke
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </div>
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
        For security, each invite link is shown only once, right after you create it.
      </p>

      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke the invite for {revokeTarget?.email}?</DialogTitle>
            <DialogDescription>
              Their link will stop working right away. You can always send them a fresh one.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setRevokeTarget(null)}
            >
              Keep it active
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={revokingId !== null}
              onClick={confirmRevoke}
            >
              {revokingId ? "Revoking..." : "Revoke invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
