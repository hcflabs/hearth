import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { itemLoans, items } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export type ItemLoan = typeof itemLoans.$inferSelect;

export interface CreateLoanInput {
  borrowerName: string;
  borrowerContact?: string | null;
  dueOn?: Date | string | null;
  notes?: string | null;
}

export interface ReturnLoanInput {
  returnedOn?: Date | string | null;
  notes?: string | null;
}

export interface LoanView extends ItemLoan {
  isOverdue: boolean;
}

export interface PropertyLoanView extends LoanView {
  itemName: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function todayDateOnly(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function parseDateOnly(value: Date | string | null | undefined, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new ValidationError("Enter a date like 2026-01-31.", {
        [field]: ["That date doesn't look right."],
      });
    }
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) {
      return value;
    }
  }
  throw new ValidationError("Enter a date like 2026-01-31.", {
    [field]: ["Use a date in YYYY-MM-DD form."],
  });
}

function parseBorrowerName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Who is borrowing this?", {
      borrowerName: ["A borrower name is required."],
    });
  }
  if (name.length > 200) {
    throw new ValidationError("That name is a little too long.", {
      borrowerName: ["Keep the name under 200 characters."],
    });
  }
  return name;
}

function cleanOptional(value: unknown, max: number, field: string): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (trimmed.length > max) {
    throw new ValidationError("That entry is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return trimmed ? trimmed : null;
}

async function getRawItem(itemId: string) {
  if (!itemId || !isUuid(itemId)) {
    throw new NotFoundError("We couldn't find that item.");
  }
  const rows = await db.select().from(items).where(eq(items.id, itemId)).limit(1);
  const item = rows[0];
  if (!item || item.archivedAt) {
    throw new NotFoundError("We couldn't find that item.");
  }
  return item;
}

async function getRawLoan(loanId: string): Promise<ItemLoan> {
  if (!loanId || !isUuid(loanId)) {
    throw new NotFoundError("We couldn't find that loan.");
  }
  const rows = await db.select().from(itemLoans).where(eq(itemLoans.id, loanId)).limit(1);
  const loan = rows[0];
  if (!loan) throw new NotFoundError("We couldn't find that loan.");
  return loan;
}

function toLoanView(loan: ItemLoan, today: string): LoanView {
  return {
    ...loan,
    isOverdue: !loan.returnedOn && Boolean(loan.dueOn) && (loan.dueOn ?? "") < today,
  };
}

/**
 * Starts a loan for an item. Marks the item as loaned inside the same
 * transaction and refuses to open a second loan while one is still out.
 */
export async function createLoan(
  actor: Actor,
  itemId: string,
  input: CreateLoanInput,
): Promise<ItemLoan> {
  const item = await getRawItem(itemId);
  await requirePropertyAccess(actor, item.propertyId, "editor", "write");

  const borrowerName = parseBorrowerName(input.borrowerName);
  const borrowerContact = cleanOptional(input.borrowerContact, 200, "borrowerContact");
  const notes = cleanOptional(input.notes, 5000, "notes");
  const dueOn = parseDateOnly(input.dueOn, "dueOn");
  const loanedOn = todayDateOnly();

  if (item.status === "sold" || item.status === "disposed" || item.status === "lost") {
    throw new ConflictError("That item is no longer owned, so it can't be lent out.");
  }

  const loan = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: items.id, status: items.status, archivedAt: items.archivedAt })
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1)
      .for("update");
    const current = locked[0];
    if (!current || current.archivedAt) {
      throw new NotFoundError("We couldn't find that item.");
    }
    if (current.status === "sold" || current.status === "disposed" || current.status === "lost") {
      throw new ConflictError("That item is no longer owned, so it can't be lent out.");
    }

    const open = await tx
      .select({ id: itemLoans.id })
      .from(itemLoans)
      .where(and(eq(itemLoans.itemId, itemId), isNull(itemLoans.returnedOn)))
      .limit(1);
    if (open[0]) {
      throw new ConflictError(
        "This item already has an open loan. Return it before lending it out again.",
      );
    }

    const now = new Date();
    const inserted = await tx
      .insert(itemLoans)
      .values({
        propertyId: item.propertyId,
        itemId,
        borrowerName,
        borrowerContact,
        loanedOn,
        dueOn,
        notes,
        createdBy: actor.userId,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new Error("Loan insert returned no row");

    await tx
      .update(items)
      .set({ status: "loaned", updatedAt: now, updatedBy: actor.userId })
      .where(eq(items.id, itemId));

    return row;
  });

  await writeAudit(actor, {
    propertyId: item.propertyId,
    action: "item_loan.create",
    entityType: "item_loan",
    entityId: loan.id,
    diff: {
      itemId,
      borrowerName: loan.borrowerName,
      dueOn: loan.dueOn,
      loanedOn: loan.loanedOn,
      status: "loaned",
    },
  });

  return loan;
}

/**
 * Closes an open loan and flips the item back to owned when nothing else is
 * on loan. Runs in one transaction so status and loan history stay in sync.
 */
export async function returnLoan(
  actor: Actor,
  loanId: string,
  input: ReturnLoanInput = {},
): Promise<ItemLoan> {
  const loan = await getRawLoan(loanId);
  await requirePropertyAccess(actor, loan.propertyId, "editor", "write");

  if (loan.returnedOn) {
    throw new ConflictError("That loan was already marked as returned.");
  }

  const returnedOn = parseDateOnly(input.returnedOn, "returnedOn") ?? todayDateOnly();
  if (returnedOn < loan.loanedOn) {
    throw new ValidationError("The return date can't be before the loan date.", {
      returnedOn: ["Choose a date on or after the loan date."],
    });
  }
  const notes =
    input.notes === undefined ? undefined : cleanOptional(input.notes, 5000, "notes");

  const updated = await db.transaction(async (tx) => {
    const setValues: Partial<typeof itemLoans.$inferInsert> = { returnedOn };
    if (notes !== undefined) setValues.notes = notes;

    const updatedRows = await tx
      .update(itemLoans)
      .set(setValues)
      .where(eq(itemLoans.id, loanId))
      .returning();
    const row = updatedRows[0];
    if (!row) throw new NotFoundError("We couldn't find that loan.");

    const otherOpen = await tx
      .select({ id: itemLoans.id })
      .from(itemLoans)
      .where(and(eq(itemLoans.itemId, loan.itemId), isNull(itemLoans.returnedOn)))
      .limit(1);
    if (!otherOpen[0]) {
      await tx
        .update(items)
        .set({ status: "owned", updatedAt: new Date(), updatedBy: actor.userId })
        .where(and(eq(items.id, loan.itemId), eq(items.status, "loaned")));
    }

    return row;
  });

  await writeAudit(actor, {
    propertyId: loan.propertyId,
    action: "item_loan.return",
    entityType: "item_loan",
    entityId: loanId,
    diff: {
      itemId: loan.itemId,
      borrowerName: loan.borrowerName,
      returnedOn,
      status: "owned",
    },
  });

  return updated;
}

export async function listLoans(actor: Actor, itemId: string): Promise<LoanView[]> {
  const item = await getRawItem(itemId);
  await requirePropertyAccess(actor, item.propertyId, "viewer", "read");

  const today = todayDateOnly();
  const rows = await db
    .select()
    .from(itemLoans)
    .where(eq(itemLoans.itemId, itemId))
    .orderBy(sql`${itemLoans.returnedOn} is not null`, desc(itemLoans.createdAt));

  return rows.map((row) => toLoanView(row, today));
}

export async function listPropertyLoans(
  actor: Actor,
  propertyId: string,
): Promise<PropertyLoanView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const today = todayDateOnly();
  const rows = await db
    .select({
      loan: itemLoans,
      itemName: items.name,
    })
    .from(itemLoans)
    .innerJoin(items, eq(itemLoans.itemId, items.id))
    .where(eq(itemLoans.propertyId, propertyId))
    .orderBy(sql`${itemLoans.returnedOn} is not null`, desc(itemLoans.createdAt));

  return rows.map((row) => ({
    ...toLoanView(row.loan, today),
    itemName: row.itemName,
  }));
}
