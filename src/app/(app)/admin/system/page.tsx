import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/empty-state";
import { AdminNav } from "@/components/admin/admin-nav";
import { getSessionActor } from "@/server/auth/actor";
import { getSystemStatus } from "@/server/services/system";

export const metadata = {
  title: `System · Admin · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

function StatusBadge({ on, onLabel = "Configured", offLabel = "Not configured" }: {
  on: boolean;
  onLabel?: string;
  offLabel?: string;
}) {
  return <Badge variant={on ? "success" : "outline"}>{on ? onLabel : offLabel}</Badge>;
}

async function Content() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) redirect("/");

  const status = getSystemStatus();

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Household admin"
        title="System"
        description="A read-only summary of how this Hearth is set up. Secrets are never shown here — only whether each option is on."
      />
      <AdminNav />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card className="rounded-[1rem]">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Sign-in providers</CardTitle>
            <CardDescription>Which ways people can sign in.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span>Email and password</span>
              <StatusBadge on onLabel="Always available" />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Google</span>
              <StatusBadge on={status.providers.google} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>GitHub</span>
              <StatusBadge on={status.providers.github} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Microsoft Entra ID</span>
              <StatusBadge on={status.providers.microsoft} />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[1rem]">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Access and email</CardTitle>
            <CardDescription>How accounts and messages are handled.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span>Open self-signup</span>
              <StatusBadge
                on={status.allowSignup}
                onLabel="Allowed"
                offLabel="Invite only"
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Initial admin from environment</span>
              <StatusBadge on={status.bootstrapAdminConfigured} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Email delivery (SMTP)</span>
              <StatusBadge on={status.smtpConfigured} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Default currency</span>
              <span className="font-variant-numeric tabular-nums">{status.defaultCurrency}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[1rem]">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Uploads and imports</CardTitle>
            <CardDescription>Limits applied to files and spreadsheets.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span>Largest single upload</span>
              <span className="font-variant-numeric tabular-nums">
                {status.uploads.maxUploadMb} MB
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Rows per import</span>
              <span className="font-variant-numeric tabular-nums">
                {status.imports.maxRows.toLocaleString("en-US")}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[1rem]">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Alert windows</CardTitle>
            <CardDescription>How far ahead Hearth warns you.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span>Upcoming maintenance</span>
              <span className="font-variant-numeric tabular-nums">
                {status.alertWindows.maintenanceUpcomingDays} days ahead
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Warranties</span>
              <span className="font-variant-numeric tabular-nums">
                {status.alertWindows.warrantyAlertDays} days ahead
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Expiring items</span>
              <span className="font-variant-numeric tabular-nums">
                {status.alertWindows.expiryAlertDays} days ahead
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span>Pet vaccinations</span>
              <span className="font-variant-numeric tabular-nums">
                {status.alertWindows.vaccinationAlertDays} days ahead
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <p className="mt-6 text-xs leading-5 text-muted-foreground">
        Running in {status.environment} mode as {status.appName}. Change these values in the server
        environment, then restart the app.
      </p>
    </div>
  );
}

export default function AdminSystemPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
