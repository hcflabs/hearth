"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Plus, Receipt } from "lucide-react";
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
import { attachmentDownloadUrl } from "@/lib/attachments";
import { formatDate, formatMoney } from "@/lib/items";
import type { ProjectExpenseRow } from "@/lib/projects";

export interface ExpenseAttachmentOption {
  id: string;
  filename: string;
  kind: string;
}

export interface ExpenseTaskOption {
  id: string;
  title: string;
}

interface ExpenseTableProps {
  projectId: string;
  currency: string;
  expenses: ProjectExpenseRow[];
  tasks: ExpenseTaskOption[];
  attachments: ExpenseAttachmentOption[];
  canWrite: boolean;
}

const NONE_VALUE = "__none__";

function todayInput(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

interface ExpenseFormBodyProps {
  projectId: string;
  currency: string;
  tasks: ExpenseTaskOption[];
  attachments: ExpenseAttachmentOption[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}

function ExpenseFormBody({
  projectId,
  currency,
  tasks,
  attachments,
  onSaved,
  onCancel,
}: ExpenseFormBodyProps) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [incurredOn, setIncurredOn] = useState(() => todayInput());
  const [category, setCategory] = useState("");
  const [taskId, setTaskId] = useState(NONE_VALUE);
  const [attachmentId, setAttachmentId] = useState(NONE_VALUE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const taskItems = [
    { value: NONE_VALUE, label: "No task" },
    ...tasks.map((task) => ({ value: task.id, label: task.title })),
  ];
  const attachmentItems = [
    { value: NONE_VALUE, label: "No receipt attached" },
    ...attachments.map((attachment) => ({
      value: attachment.id,
      label: attachment.filename,
    })),
  ];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!description.trim()) {
      setError("Describe this expense.");
      return;
    }
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric < 0) {
      setError("Enter an amount of zero or more.");
      return;
    }
    const amountCents = Math.round(numeric * 100);
    if (!incurredOn) {
      setError("Choose the date this was spent.");
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/v1/projects/${projectId}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: description.trim(),
          amountCents,
          incurredOn,
          category: category.trim() ? category.trim() : null,
          taskId: taskId === NONE_VALUE ? null : taskId,
          attachmentId: attachmentId === NONE_VALUE ? null : attachmentId,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      onSaved("Expense added");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="expense-description">What was it for?</Label>
        <Input
          id="expense-description"
          value={description}
          maxLength={1000}
          placeholder="Lumber and gate hinges"
          onChange={(event) => setDescription(event.target.value)}
          required
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="expense-amount">Amount ({currency})</Label>
          <Input
            id="expense-amount"
            inputMode="decimal"
            value={amount}
            placeholder="0.00"
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-date">Date</Label>
          <Input
            id="expense-date"
            type="date"
            value={incurredOn}
            onChange={(event) => setIncurredOn(event.target.value)}
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="expense-category">Category</Label>
        <Input
          id="expense-category"
          value={category}
          maxLength={120}
          placeholder="Optional — materials, labor, permits"
          onChange={(event) => setCategory(event.target.value)}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="expense-task">Linked task</Label>
          <Select
            items={taskItems}
            value={taskId}
            onValueChange={(value) => {
              if (typeof value === "string") setTaskId(value);
            }}
          >
            <SelectTrigger id="expense-task" className="h-9 w-full">
              <SelectValue>
                {taskItems.find((item) => item.value === taskId)?.label ?? "No task"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {taskItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-receipt">Receipt</Label>
          <Select
            items={attachmentItems}
            value={attachmentId}
            onValueChange={(value) => {
              if (typeof value === "string") setAttachmentId(value);
            }}
          >
            <SelectTrigger id="expense-receipt" className="h-9 w-full">
              <SelectValue>
                {attachmentItems.find((item) => item.value === attachmentId)?.label ??
                  "No receipt attached"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {attachmentItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Upload receipts on the Files tab, then pick one here.
          </p>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : "Add expense"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ExpenseTable({
  projectId,
  currency,
  expenses,
  tasks,
  attachments,
  canWrite,
}: ExpenseTableProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const totalCents = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {expenses.length === 0
            ? "No expenses yet"
            : `${expenses.length === 1 ? "1 expense" : `${expenses.length} expenses`} · ${formatMoney(totalCents, currency)}`}
        </p>
        {canWrite ? (
          <Button
            type="button"
            className="h-9 gap-1.5 px-3.5"
            onClick={() => {
              setError("");
              setNotice("");
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden />
            Add expense
          </Button>
        ) : null}
      </div>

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

      {expenses.length === 0 ? (
        <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Receipt className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">
            No expenses yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            When you spend something on this project, add it here so the budget stays honest.
          </p>
          {canWrite ? (
            <Button
              type="button"
              className="mt-6 h-9 gap-1.5 px-4"
              onClick={() => {
                setError("");
                setNotice("");
                setFormOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden />
              Add the first expense
            </Button>
          ) : null}
        </section>
      ) : (
        <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-3">Date</TableHead>
                <TableHead className="h-11 px-3">Expense</TableHead>
                <TableHead className="h-11 px-3">Category</TableHead>
                <TableHead className="h-11 px-3">Task</TableHead>
                <TableHead className="h-11 px-3">Receipt</TableHead>
                <TableHead className="h-11 px-3 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((expense) => (
                <TableRow key={expense.id}>
                  <TableCell className="whitespace-nowrap px-3 py-3 text-sm text-muted-foreground">
                    {formatDate(expense.incurredOn)}
                  </TableCell>
                  <TableCell className="max-w-[320px] px-3 py-3">
                    <p className="font-medium text-foreground">{expense.description}</p>
                  </TableCell>
                  <TableCell className="px-3 py-3 text-sm text-muted-foreground">
                    {expense.category ?? "—"}
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate px-3 py-3 text-sm text-muted-foreground">
                    {expense.taskTitle ?? "—"}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-sm">
                    {expense.attachmentId ? (
                      <a
                        href={attachmentDownloadUrl(expense.attachmentId)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary underline underline-offset-4 hover:text-primary/80"
                      >
                        View receipt
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-foreground">
                    {formatMoney(expense.amountCents, currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={formOpen}
        onOpenChange={(next) => {
          if (!next) setFormOpen(false);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add an expense</DialogTitle>
            <DialogDescription>
              Record what was spent on this project so the budget reflects reality.
            </DialogDescription>
          </DialogHeader>
          <ExpenseFormBody
            key={formOpen ? "open" : "closed"}
            projectId={projectId}
            currency={currency}
            tasks={tasks}
            attachments={attachments}
            onSaved={(message) => {
              setFormOpen(false);
              setNotice(message);
              router.refresh();
            }}
            onCancel={() => setFormOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
