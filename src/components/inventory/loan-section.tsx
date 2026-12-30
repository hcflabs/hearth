"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Repeat, Undo2 } from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { dateToneVariant, formatDate } from "@/lib/items";
import { loanDueState } from "@/lib/loans";

export interface LoanRow {
  id: string;
  borrowerName: string;
  borrowerContact: string | null;
  loanedOn: string;
  dueOn: string | null;
  returnedOn: string | null;
  notes: string | null;
}

interface LoanSectionProps {
  itemId: string;
  itemName: string;
  loans: LoanRow[];
  canWrite: boolean;
  lendOpen: boolean;
  onLendOpenChange: (open: boolean) => void;
}

function todayInput(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function LoanSection({
  itemId,
  itemName,
  loans,
  canWrite,
  lendOpen,
  onLendOpenChange,
}: LoanSectionProps) {
  const router = useRouter();
  const [returnTarget, setReturnTarget] = useState<LoanRow | null>(null);
  const [borrowerName, setBorrowerName] = useState("");
  const [borrowerContact, setBorrowerContact] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [lendNotes, setLendNotes] = useState("");
  const [returnedOn, setReturnedOn] = useState(todayInput());
  const [returnNotes, setReturnNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const openLoan = loans.find((loan) => !loan.returnedOn) ?? null;
  const history = loans.filter((loan) => Boolean(loan.returnedOn));

  function resetLendForm() {
    setBorrowerName("");
    setBorrowerContact("");
    setDueOn("");
    setLendNotes("");
  }

  async function submitLend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!borrowerName.trim()) {
      setError("Add who is borrowing this item.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/v1/items/${itemId}/loans`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          borrowerName: borrowerName.trim(),
          borrowerContact: borrowerContact.trim() ? borrowerContact.trim() : null,
          dueOn: dueOn || null,
          notes: lendNotes.trim() ? lendNotes.trim() : null,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      onLendOpenChange(false);
      resetLendForm();
      setNotice("Loan recorded — this item is marked as loaned.");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function submitReturn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!returnTarget) return;
    setError("");
    setNotice("");
    setPending(true);
    try {
      const response = await fetch(`/api/v1/loans/${returnTarget.id}/return`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          returnedOn: returnedOn || undefined,
          notes: returnNotes.trim() ? returnNotes.trim() : undefined,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setReturnTarget(null);
      setReturnNotes("");
      setReturnedOn(todayInput());
      setNotice("Welcome back — this item is owned again.");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      {openLoan ? (
        (() => {
          const due = loanDueState(openLoan.dueOn, openLoan.returnedOn);
          return (
            <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-9 items-center justify-center rounded-full bg-info/15 text-info">
                      <Repeat className="size-4" aria-hidden />
                    </span>
                    <h2 className="font-heading text-lg font-semibold text-foreground">
                      Out on loan
                    </h2>
                    {due.tone !== "none" ? (
                      <Badge variant={dateToneVariant(due.tone)}>{due.label}</Badge>
                    ) : null}
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    With <span className="font-medium text-foreground">{openLoan.borrowerName}</span>
                    {openLoan.borrowerContact ? ` · ${openLoan.borrowerContact}` : ""}
                  </p>
                  <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        Loaned on
                      </dt>
                      <dd className="mt-0.5 text-foreground">{formatDate(openLoan.loanedOn)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        Due back
                      </dt>
                      <dd className="mt-0.5 text-foreground">{formatDate(openLoan.dueOn)}</dd>
                    </div>
                  </dl>
                  {openLoan.notes ? (
                    <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                      {openLoan.notes}
                    </p>
                  ) : null}
                </div>
                {canWrite ? (
                  <Button
                    type="button"
                    className="h-9 gap-1.5 px-3"
                    onClick={() => {
                      setError("");
                      setNotice("");
                      setReturnedOn(todayInput());
                      setReturnNotes("");
                      setReturnTarget(openLoan);
                    }}
                  >
                    <Undo2 className="size-4" aria-hidden />
                    Mark returned
                  </Button>
                ) : null}
              </div>
            </section>
          );
        })()
      ) : (
        <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <CheckCircle2 className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-lg font-semibold text-foreground">
            Not out on loan
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            When you lend this item to someone, record who has it and when it&apos;s due back so
            nothing slips your mind.
          </p>
          {canWrite ? (
            <Button
              type="button"
              className="mt-5 h-9 gap-1.5 px-4"
              onClick={() => {
                setError("");
                setNotice("");
                resetLendForm();
                onLendOpenChange(true);
              }}
            >
              <Repeat className="size-4" aria-hidden />
              Lend this item
            </Button>
          ) : null}
        </section>
      )}

      {history.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h3 className="font-heading text-lg font-semibold text-foreground">Loan history</h3>
            <p className="text-sm text-muted-foreground">
              Loans that came back to {itemName}.
            </p>
          </div>
          <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Borrower</TableHead>
                  <TableHead className="h-11 px-4">Loaned</TableHead>
                  <TableHead className="h-11 px-4">Due</TableHead>
                  <TableHead className="h-11 px-4">Returned</TableHead>
                  <TableHead className="h-11 px-4">Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((loan) => (
                  <TableRow key={loan.id} className="[&>td]:py-3">
                    <TableCell className="px-4 text-sm text-foreground">
                      {loan.borrowerName}
                      {loan.borrowerContact ? (
                        <span className="block text-xs text-muted-foreground">
                          {loan.borrowerContact}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="px-4 text-sm tabular-nums text-muted-foreground">
                      {formatDate(loan.loanedOn)}
                    </TableCell>
                    <TableCell className="px-4 text-sm tabular-nums text-muted-foreground">
                      {formatDate(loan.dueOn)}
                    </TableCell>
                    <TableCell className="px-4 text-sm tabular-nums text-foreground">
                      {formatDate(loan.returnedOn)}
                    </TableCell>
                    <TableCell className="max-w-[22rem] px-4 text-sm text-muted-foreground">
                      {loan.notes || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}

      <Dialog open={lendOpen} onOpenChange={onLendOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Lend {itemName}</DialogTitle>
            <DialogDescription>
              Tell us who has it so the item&apos;s status stays accurate and we can nudge you when
              it&apos;s due back.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitLend}>
            {error ? (
              <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="loan-borrower">Borrower</Label>
              <Input
                id="loan-borrower"
                value={borrowerName}
                maxLength={200}
                placeholder="Who has it?"
                onChange={(event) => setBorrowerName(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loan-contact">Contact</Label>
              <Input
                id="loan-contact"
                value={borrowerContact}
                maxLength={200}
                placeholder="Optional — phone or email"
                onChange={(event) => setBorrowerContact(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loan-due">Due back</Label>
              <Input
                id="loan-due"
                type="date"
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loan-notes">Notes</Label>
              <Textarea
                id="loan-notes"
                value={lendNotes}
                rows={3}
                placeholder="Optional — anything to remember about this loan."
                onChange={(event) => setLendNotes(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-3"
                onClick={() => onLendOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="h-9 px-4" disabled={pending}>
                {pending ? "Saving..." : "Record loan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={returnTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReturnTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Mark as returned</DialogTitle>
            <DialogDescription>
              {returnTarget
                ? `Confirm that ${returnTarget.borrowerName} brought ${itemName} back.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitReturn}>
            {error ? (
              <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="loan-returned-on">Returned on</Label>
              <Input
                id="loan-returned-on"
                type="date"
                value={returnedOn}
                onChange={(event) => setReturnedOn(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loan-return-notes">Notes</Label>
              <Textarea
                id="loan-return-notes"
                value={returnNotes}
                rows={3}
                placeholder="Optional — anything worth noting about the return."
                onChange={(event) => setReturnNotes(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-3"
                onClick={() => setReturnTarget(null)}
              >
                Not yet
              </Button>
              <Button type="submit" className="h-9 px-4" disabled={pending}>
                {pending ? "Saving..." : "Mark returned"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
