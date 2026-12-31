import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { LockKeyhole } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import {
  canManageProperty,
  getProperty,
  listMembers,
  type Property,
} from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { PropertyForm } from "@/components/properties/property-form";
import { MemberTable } from "@/components/properties/member-table";
import { InvitationTable, type InvitationRow } from "@/components/properties/invitation-table";
import { propertyKindLabel, propertyRoleLabel } from "@/lib/properties";
import { listInvitations } from "@/server/services/invitations";
import { DEMO_PROPERTY_IDS } from "@/demo/constants";

interface PageProps {
  params: Promise<{ propertyId: string }>;
}

function demoPropertySettingsParams() {
  return DEMO_PROPERTY_IDS.map((propertyId) => ({ propertyId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoPropertySettingsParams : undefined;

function Unavailable({ title, description }: { title: string; description: string }) {
  return (
    <div className="mx-auto w-full max-w-lg px-6 py-16">
      <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <LockKeyhole className="size-5" strokeWidth={1.5} aria-hidden />
        </div>
        <h1 className="mt-4 font-heading text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
      </section>
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="mt-8 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="space-y-4 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </div>
  );
}

function editable(property: Property) {
  return {
    id: property.id,
    name: property.name,
    slug: property.slug,
    kind: property.kind,
    addressLine1: property.addressLine1,
    addressLine2: property.addressLine2,
    city: property.city,
    region: property.region,
    postalCode: property.postalCode,
    country: property.country,
    timezone: property.timezone,
    currency: property.currency,
    notes: property.notes,
  };
}

async function SettingsContent({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  const { propertyId } = await params;

  let property: Property;
  try {
    property = await getProperty(actor, propertyId);
  } catch {
    return (
      <Unavailable
        title="This place isn't available"
        description="It may have been archived, or you may not have access to it. Head back to your properties to see what you can open."
      />
    );
  }

  const canManage = await canManageProperty(actor, propertyId);
  if (!canManage) {
    return (
      <Unavailable
        title="Only owners can change settings"
        description="You can still use this property day to day. Ask an owner if you need something changed."
      />
    );
  }

  const members = await listMembers(actor, propertyId);
  const role = await getEffectiveRole(actor, propertyId);
  const invitationRows: InvitationRow[] = (await listInvitations(actor, propertyId)).map((item) => ({
    id: item.id,
    email: item.email,
    role: item.role,
    status: item.status,
    expiresAt: item.expiresAt.toISOString(),
    acceptedAt: item.acceptedAt ? item.acceptedAt.toISOString() : null,
    createdAt: item.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-10 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Property settings
          </p>
          <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {property.name}
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            The details and people for this place. Changes here are saved as soon as
            you confirm them.
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Badge variant="secondary">{propertyKindLabel(property.kind)}</Badge>
          <Badge variant="outline">
            {role === "admin" ? "App admin" : propertyRoleLabel(role ?? "viewer")}
          </Badge>
        </div>
      </div>

      <Tabs defaultValue="general" className="mt-8 gap-6">
        <TabsList variant="line" className="justify-start gap-6 border-b border-border p-0">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="members">Members</TabsTrigger>
          <TabsTrigger value="invitations">Invitations</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>General details</CardTitle>
              <CardDescription>
                How this property is named and described across Hearth.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <PropertyForm mode="edit" property={editable(property)} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="members">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>People with access</CardTitle>
              <CardDescription>
                Who can see this property, and what they can change.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <MemberTable propertyId={property.id} members={members} canManage />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="invitations">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Invites for this place</CardTitle>
              <CardDescription>
                Pending, accepted, and revoked invites.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <InvitationTable propertyId={property.id} invitations={invitationRows} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function PropertySettingsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsContent params={params} />
    </Suspense>
  );
}
