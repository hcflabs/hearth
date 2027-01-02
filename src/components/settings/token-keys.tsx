"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SCOPE_TYPES } from "@/server/auth/scopes";
import { formatUtcDate } from "@/lib/date-format";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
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

export interface TokenKeyRow {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  propertyId: string | null;
  propertyName: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: "active" | "revoked" | "expired";
}

interface PropertyChoice {
  id: string;
  name: string;
}

interface TokenKeysProps {
  tokens: TokenKeyRow[];
  properties: PropertyChoice[];
}

interface ApiErrorBody {
  error?: { message?: string };
}

const ACCESS_ITEMS = [
  { value: "read", label: "Read only — look things up" },
  { value: "write_all", label: "Read and write everything" },
  { value: "write_types", label: "Read all, write chosen types" },
];

const STATUS_LABELS: Record<TokenKeyRow["status"], string> = {
  active: "Active",
  revoked: "Revoked",
  expired: "Expired",
};

const STATUS_VARIANTS: Record<TokenKeyRow["status"], "success" | "outline" | "warning"> = {
  active: "success",
  revoked: "outline",
  expired: "warning",
};

function friendlyDate(value: string | null): string {
  if (!value) return "—";
  return formatUtcDate(value, value);
}

function typeLabel(type: string): string {
  if (type === "all") return "all types";
  const words = type.replace(/_/g, " ");
  return words.endsWith("s") ? words : `${words}s`;
}

function scopeLabel(scopes: string[]): string {
  if (scopes.includes("write:all")) return "Read all + write all";
  const writes = scopes
    .filter((scope) => scope.startsWith("write:") && scope !== "write:all")
    .map((scope) => typeLabel(scope.slice("write:".length)));
  const readsAll = scopes.includes("read:all") || scopes.includes("read");
  if (readsAll && writes.length > 0) return `Read all + write ${writes.join(", ")}`;
  if (readsAll) return "Read all";
  if (writes.length > 0) return `Read and write ${writes.join(", ")}`;
  const readTypes = scopes
    .filter((scope) => scope.startsWith("read:") && scope !== "read:all")
    .map((scope) => typeLabel(scope.slice("read:".length)));
  if (readTypes.length > 0) return `Read ${readTypes.join(", ")}`;
  return "No access";
}

export function TokenKeys({ tokens, properties }: TokenKeysProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [access, setAccess] = useState("read");
  const [writeTypes, setWriteTypes] = useState<string[]>([]);
  const [propertyChoice, setPropertyChoice] = useState("all");
  const [expiryDate, setExpiryDate] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<TokenKeyRow | null>(null);
  const [revoking, setRevoking] = useState(false);

  const propertyItems = [
    { value: "all", label: "All properties I can open" },
    ...properties.map((property) => ({ value: property.id, label: property.name })),
  ];

  function resetCreateForm() {
    setName("");
    setAccess("read");
    setWriteTypes([]);
    setPropertyChoice("all");
    setExpiryDate("");
    setCreatedToken(null);
    setCopied(false);
  }

  function closeCreateDialog() {
    setOpen(false);
    setError("");
    resetCreateForm();
  }

  async function submitCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      let scopes: string[];
      if (access === "read") {
        scopes = ["read:all"];
      } else if (access === "write_all") {
        scopes = ["read:all", "write:all"];
      } else {
        if (writeTypes.length === 0) {
          setError("Pick at least one type this key can change.");
          return;
        }
        scopes = ["read:all", ...writeTypes.map((type) => `write:${type}`)];
      }
      const response = await fetch("/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          propertyId: propertyChoice === "all" ? null : propertyChoice,
          expiresAt: expiryDate ? new Date(`${expiryDate}T23:59:59`).toISOString() : null,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as ApiErrorBody & { token?: string };
      if (!response.ok) {
        setError(body.error?.message ?? "That key didn't get made. Try again.");
        return;
      }
      setCreatedToken(body.token ?? null);
      setNotice("Key created. Copy it now — it won't be shown again.");
      setName("");
      setExpiryDate("");
      router.refresh();
    } catch {
      setError("That key didn't get made. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function copyToken() {
    if (!createdToken) return;
    try {
      await navigator.clipboard.writeText(createdToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("We couldn't copy automatically. Select the key and copy it by hand.");
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/tokens/${revokeTarget.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That key didn't change. Try again.");
        return;
      }
      setRevokeTarget(null);
      setNotice("Key revoked. It won't work for scripts anymore.");
      router.refresh();
    } catch {
      setError("That key didn't change. Try again.");
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        Named keys let scripts and integrations act as you. Treat each key like a spare house key —
        give it only the access it needs, and revoke it when it&apos;s no longer used. Each key&apos;s
        scopes are enforced on every API route and MCP tool before data is loaded, so reads and
        writes outside its types are refused. Browser sessions aren&apos;t limited by key scopes.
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
          <KeyRound className="size-4" aria-hidden />
          {tokens.length === 0
            ? "No keys yet"
            : `${tokens.length} ${tokens.length === 1 ? "key" : "keys"} on your account`}
        </div>
        <Button
          type="button"
          className="h-9 gap-1.5 px-3.5"
          onClick={() => {
            setError("");
            setNotice("");
            resetCreateForm();
            setOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Create a key
        </Button>
      </div>

      {tokens.length === 0 ? (
        <div className="rounded-[1rem] border border-border bg-muted/20 px-6 py-8 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <KeyRound className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h3 className="mt-4 font-heading text-lg font-semibold text-foreground">
            No API keys yet
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Create one when you want a script or tool to talk to Hearth. You&apos;ll see it once,
            then only its short prefix.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Name</TableHead>
                  <TableHead className="h-11 px-4">Prefix</TableHead>
                  <TableHead className="h-11 px-4">Access</TableHead>
                  <TableHead className="h-11 px-4">Property</TableHead>
                  <TableHead className="h-11 px-4">Last used</TableHead>
                  <TableHead className="h-11 px-4">Expires</TableHead>
                  <TableHead className="h-11 px-4">Status</TableHead>
                  <TableHead className="h-11 px-4 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((token) => (
                  <TableRow key={token.id} className="[&>td]:py-3">
                    <TableCell className="px-4">
                      <div className="font-medium text-foreground">{token.name}</div>
                      <div className="text-xs text-muted-foreground">
                        Created {friendlyDate(token.createdAt)}
                      </div>
                    </TableCell>
                    <TableCell className="px-4">
                      <code className="rounded-[0.375rem] bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                        {token.tokenPrefix}…
                      </code>
                    </TableCell>
                    <TableCell className="px-4 text-sm text-foreground">
                      {scopeLabel(token.scopes)}
                    </TableCell>
                    <TableCell className="px-4 text-sm text-muted-foreground">
                      {token.propertyName ?? "All properties"}
                    </TableCell>
                    <TableCell className="px-4 text-sm text-muted-foreground">
                      {token.lastUsedAt ? friendlyDate(token.lastUsedAt) : "Never"}
                    </TableCell>
                    <TableCell className="px-4 text-sm text-muted-foreground">
                      {token.expiresAt ? friendlyDate(token.expiresAt) : "No expiry"}
                    </TableCell>
                    <TableCell className="px-4">
                      <Badge variant={STATUS_VARIANTS[token.status]}>
                        {STATUS_LABELS[token.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      {token.status === "revoked" ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2.5 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setRevokeTarget(token);
                          }}
                        >
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <p className="text-xs leading-5 text-muted-foreground">
        Keys are stored only as a hash. If you lose a key, revoke it and make a new one.
      </p>

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeCreateDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          {createdToken ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Your new key</DialogTitle>
                <DialogDescription>
                  Copy this key now. For your security, it won&apos;t be shown again.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-[0.75rem] bg-accent/70 p-3">
                <code className="block break-all font-mono text-xs leading-5 text-accent-foreground">
                  {createdToken}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3 h-8 gap-1.5"
                  onClick={() => void copyToken()}
                >
                  {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                  {copied ? "Copied" : "Copy key"}
                </Button>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                Store it somewhere safe, like a password manager. Anyone with this key can act as
                you within its scope.
              </p>
              <DialogFooter>
                <Button type="button" onClick={closeCreateDialog}>
                  Done, I&apos;ve saved it
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={submitCreate} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Create an API key</DialogTitle>
                <DialogDescription>
                  Give the key a clear name so future-you knows what uses it.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="key-name">Name</Label>
                <Input
                  id="key-name"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Garage sensor script"
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="key-access">Access</Label>
                <Select
                  items={ACCESS_ITEMS}
                  value={access}
                  onValueChange={(value) => {
                    if (typeof value === "string") setAccess(value);
                  }}
                >
                  <SelectTrigger id="key-access" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACCESS_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                </SelectContent>
                </Select>
              </div>
              {access === "write_types" ? (
                <div className="space-y-2">
                  <Label>Types this key can change</Label>
                  <div className="max-h-44 overflow-y-auto rounded-[0.625rem] border border-border bg-muted/20 p-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      {SCOPE_TYPES.map((type) => {
                        const checked = writeTypes.includes(type);
                        return (
                          <label
                            key={type}
                            className="flex cursor-pointer items-center gap-2 rounded-[0.375rem] px-1.5 py-1 text-xs capitalize text-foreground hover:bg-muted"
                          >
                            <input
                              type="checkbox"
                              className="size-3.5 accent-[var(--primary)]"
                              checked={checked}
                              onChange={(event) => {
                                setWriteTypes((current) =>
                                  event.target.checked
                                    ? [...current, type]
                                    : current.filter((value) => value !== type),
                                );
                              }}
                            />
                            {type.replace(/_/g, " ")}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Read access covers everything. Pick only the types this key needs to change —
                    these per-type scopes apply to both API routes and MCP tools.
                  </p>
                </div>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="key-property">Property</Label>
                <Select
                  items={propertyItems}
                  value={propertyChoice}
                  onValueChange={(value) => {
                    if (typeof value === "string") setPropertyChoice(value);
                  }}
                >
                  <SelectTrigger id="key-property" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {propertyItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs leading-5 text-muted-foreground">
                  Scope a key to one property when a script only ever needs that one.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="key-expiry">Expiry date (optional)</Label>
                <Input
                  id="key-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(event) => setExpiryDate(event.target.value)}
                  className="h-10"
                />
                <p className="text-xs leading-5 text-muted-foreground">
                  Leave empty for a key that stays valid until you revoke it.
                </p>
              </div>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeCreateDialog}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Making key..." : "Create key"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setRevokeTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke {revokeTarget?.name}?</DialogTitle>
            <DialogDescription>
              Anything using this key will stop working right away. You can make a new key any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevokeTarget(null)}>
              Keep it working
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={revoking}
              onClick={() => void confirmRevoke()}
            >
              {revoking ? "Revoking..." : "Revoke key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
