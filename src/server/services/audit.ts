import { db } from "@/server/db";
import { auditEvents, type AuditEntityType } from "@/server/db/schema/audit";

export interface AuditActor {
  userId: string;
}

export interface AuditInput {
  propertyId: string | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  diff?: unknown;
}

export async function writeAudit(actor: AuditActor, input: AuditInput): Promise<void> {
  await db.insert(auditEvents).values({
    propertyId: input.propertyId,
    actorId: actor.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    diff: input.diff ?? null,
  });
}
