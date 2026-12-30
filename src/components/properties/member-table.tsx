"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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

export interface MemberRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
}

interface MemberTableProps {
  propertyId: string;
  members: MemberRow[];
  canManage: boolean;
}

interface ApiErrorBody {
  error?: { message?: string };
}

const ROLE_ITEMS = PROPERTY_ROLE_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

export function MemberTable({ propertyId, members, canManage }: MemberTableProps) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MemberRow | null>(null);

  async function changeRole(userId: string, role: string) {
    setPendingUserId(userId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setNotice("Saved");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPendingUserId(null);
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    setPendingUserId(removeTarget.userId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/v1/properties/${propertyId}/members?userId=${encodeURIComponent(removeTarget.userId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't remove them. Try again.");
        return;
      }
      setRemoveTarget(null);
      setNotice("Member removed");
      router.refresh();
    } catch {
      setError("That didn't remove them. Try again.");
    } finally {
      setPendingUserId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        Owners look after this property and its people. Editors can add and change
        records. Viewers can look around without changing anything.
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

      <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-11 px-4">Person</TableHead>
              <TableHead className="h-11 px-4">Access</TableHead>
              {canManage ? <TableHead className="h-11 px-4 text-right">Actions</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => {
              const pending = pendingUserId === member.userId;
              return (
                <TableRow key={member.id} className="[&>td]:py-3">
                  <TableCell className="px-4">
                    <div className="font-medium text-foreground">{member.name}</div>
                    <div className="text-xs text-muted-foreground">{member.email}</div>
                  </TableCell>
                  <TableCell className="px-4">
                    {canManage ? (
                      <Select
                        items={ROLE_ITEMS}
                        value={member.role}
                        disabled={pending}
                        onValueChange={(value) => {
                          if (typeof value === "string") void changeRole(member.userId, value);
                        }}
                      >
                        <SelectTrigger
                          className="h-9 w-[8.5rem]"
                          aria-label={`Access for ${member.name}`}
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
                    ) : (
                      <Badge variant={member.role === "owner" ? "default" : "secondary"}>
                        {propertyRoleLabel(member.role)}
                      </Badge>
                    )}
                  </TableCell>
                  {canManage ? (
                    <TableCell className="px-4 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2.5 text-muted-foreground hover:text-foreground"
                        disabled={pending}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setRemoveTarget(member);
                        }}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removeTarget?.name}?</DialogTitle>
            <DialogDescription>
              They&apos;ll lose access to this property. Their records here stay put,
              and you can add them back later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setRemoveTarget(null)}
            >
              Keep access
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pendingUserId !== null}
              onClick={confirmRemove}
            >
              {pendingUserId ? "Removing..." : "Remove person"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
