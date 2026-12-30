"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Laptop, LogOut } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface SessionRow {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  current: boolean;
}

interface SessionTableProps {
  sessions: SessionRow[];
}

interface ApiErrorBody {
  error?: { message?: string };
}

function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";

  const browsers: Array<[RegExp, string]> = [
    [/Edg\//, "Edge"],
    [/OPR\/|Opera/, "Opera"],
    [/Chrome\//, "Chrome"],
    [/Firefox\//, "Firefox"],
    [/Safari\//, "Safari"],
  ];
  const systems: Array<[RegExp, string]> = [
    [/Windows/, "Windows"],
    [/iPhone|iPad|iPod/, "iOS"],
    [/Android/, "Android"],
    [/Mac OS X|Macintosh/, "macOS"],
    [/Linux/, "Linux"],
  ];

  const browser = browsers.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = systems.find(([pattern]) => pattern.test(userAgent))?.[1];

  if (browser && system) return `${browser} on ${system}`;
  if (browser) return browser;
  if (system) return system;
  return userAgent.slice(0, 40);
}

function friendlyDateTime(value: string): string {
  try {
    return format(new Date(value), "MMM d, y · h:mm a");
  } catch {
    return value;
  }
}

export function SessionTable({ sessions }: SessionTableProps) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function revoke(sessionId: string) {
    setPendingId(sessionId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/v1/account/sessions?sessionId=${encodeURIComponent(sessionId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That session didn't change. Try again.");
        return;
      }
      setNotice("Session signed out.");
      router.refresh();
    } catch {
      setError("That session didn't change. Try again.");
    } finally {
      setPendingId(null);
    }
  }

  async function revokeOthers() {
    setPendingId("others");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/account/sessions?others=true", { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "Those sessions didn't change. Try again.");
        return;
      }
      setNotice("Other devices are signed out.");
      router.refresh();
    } catch {
      setError("Those sessions didn't change. Try again.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        These are the devices signed in to your account. If you see one you don&apos;t recognise,
        sign it out and change your password.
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Laptop className="size-4" aria-hidden />
          {sessions.length} {sessions.length === 1 ? "device" : "devices"} signed in
        </div>
        {sessions.length > 1 ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-3"
            disabled={pendingId !== null}
            onClick={() => void revokeOthers()}
          >
            <LogOut className="size-4" aria-hidden />
            {pendingId === "others" ? "Signing out..." : "Sign out other devices"}
          </Button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-4">Device</TableHead>
                <TableHead className="h-11 px-4">Address</TableHead>
                <TableHead className="h-11 px-4">Last active</TableHead>
                <TableHead className="h-11 px-4">Expires</TableHead>
                <TableHead className="h-11 px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((item) => (
                <TableRow key={item.id} className="[&>td]:py-3">
                  <TableCell className="px-4">
                    <div className="flex items-center gap-2 font-medium text-foreground">
                      {describeDevice(item.userAgent)}
                      {item.current ? <Badge variant="secondary">This device</Badge> : null}
                    </div>
                    <div className="max-w-xs truncate text-xs text-muted-foreground">
                      {item.userAgent ?? "No device details"}
                    </div>
                  </TableCell>
                  <TableCell className="px-4 font-mono text-xs text-muted-foreground">
                    {item.ipAddress ?? "—"}
                  </TableCell>
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {friendlyDateTime(item.updatedAt)}
                  </TableCell>
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {friendlyDateTime(item.expiresAt)}
                  </TableCell>
                  <TableCell className="px-4 text-right">
                    {item.current ? (
                      <span className="text-xs text-muted-foreground">Current</span>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2.5 text-muted-foreground hover:text-foreground"
                        disabled={pendingId !== null}
                        onClick={() => void revoke(item.id)}
                      >
                        {pendingId === item.id ? "Signing out..." : "Sign out"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
