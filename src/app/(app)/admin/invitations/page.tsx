import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { format } from "date-fns";
import { MailPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { AdminNav } from "@/components/admin/admin-nav";
import { getSessionActor } from "@/server/auth/actor";
import { listAllInvitations } from "@/server/services/invitations";
import { propertyRoleLabel } from "@/lib/properties";

export const metadata = {
  title: `Invitations · Admin · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

const STATUS_LABELS: Record<InvitationStatus, string> = {
  pending: "Pending",
  accepted: "Accepted",
  revoked: "Revoked",
  expired: "Expired",
};

const STATUS_VARIANTS: Record<InvitationStatus, "secondary" | "success" | "outline" | "warning"> = {
  pending: "secondary",
  accepted: "success",
  revoked: "outline",
  expired: "warning",
};

function friendlyDate(value: Date): string {
  try {
    return format(value, "MMM d, y");
  } catch {
    return value.toISOString();
  }
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) redirect("/");

  const invitations = await listAllInvitations(actor);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Household admin"
        title="Invitations"
        description="Every invite across every property, with its current status. Owners create invites from each property's settings."
      />
      <AdminNav />

      {invitations.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={<MailPlus className="size-5" strokeWidth={1.5} aria-hidden />}
            title="No invitations yet"
            description="When a property owner invites someone, it will show up here with its status and expiry."
          />
        </div>
      ) : (
        <div className="mt-8 overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Recipient</TableHead>
                  <TableHead className="h-11 px-4">Property</TableHead>
                  <TableHead className="h-11 px-4">Access</TableHead>
                  <TableHead className="h-11 px-4">Status</TableHead>
                  <TableHead className="h-11 px-4">Sent</TableHead>
                  <TableHead className="h-11 px-4">Expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((invitation) => (
                  <TableRow key={invitation.id} className="[&>td]:py-3">
                    <TableCell className="px-4">
                      <div className="font-medium text-foreground">{invitation.email}</div>
                    </TableCell>
                    <TableCell className="px-4">
                      <div className="text-sm text-foreground">{invitation.propertyName}</div>
                      <div className="text-xs text-muted-foreground">/{invitation.propertySlug}</div>
                    </TableCell>
                    <TableCell className="px-4 text-sm text-foreground">
                      {propertyRoleLabel(invitation.role)}
                    </TableCell>
                    <TableCell className="px-4">
                      <Badge variant={STATUS_VARIANTS[invitation.status]}>
                        {STATUS_LABELS[invitation.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 text-sm text-muted-foreground">
                      {friendlyDate(invitation.createdAt)}
                    </TableCell>
                    <TableCell className="px-4 text-sm text-muted-foreground">
                      {friendlyDate(invitation.expiresAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminInvitationsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
