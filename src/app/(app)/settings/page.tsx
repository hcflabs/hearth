import { Suspense } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/empty-state";
import { AboutPanel } from "@/components/settings/about-panel";
import { AppearancePanel } from "@/components/settings/appearance-panel";
import { ProfileForm } from "@/components/settings/profile-form";
import { SessionTable, type SessionRow } from "@/components/settings/session-table";
import { TokenKeys, type TokenKeyRow } from "@/components/settings/token-keys";
import { getSessionActor } from "@/server/auth/actor";
import { auth } from "@/server/auth";
import { getOwnProfile, listOwnSessions } from "@/server/services/account";
import { listTokenKeys } from "@/server/services/tokens";
import { listAccessibleProperties } from "@/server/services/properties";
import { config } from "@/server/config";
import { DEMO_SESSION_ID } from "@/demo/constants";

const demoMode = config.DEMO_MODE;

const TAB_VALUES = new Set(["profile", "sessions", "token-keys", "appearance", "about"]);

export const metadata = {
  title: `Settings · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  searchParams: Promise<{ tab?: string | string[] }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const profile = await getOwnProfile(actor);
  if (!profile) redirect("/login");

  const params = await readSearchParams(searchParams);
  const requestedTab = typeof params.tab === "string" ? params.tab : "profile";
  const initialTab = TAB_VALUES.has(requestedTab) ? requestedTab : "profile";

  let currentSessionId: string | null;
  if (demoMode) {
    currentSessionId = DEMO_SESSION_ID;
  } else {
    const session = await auth.api.getSession({ headers: await headers() });
    currentSessionId = session?.session.id ?? null;
  }

  const [sessions, tokens, properties] = await Promise.all([
    listOwnSessions(actor),
    listTokenKeys(actor),
    listAccessibleProperties(actor),
  ]);

  const sessionRows: SessionRow[] = sessions.map((item) => ({
    id: item.id,
    userAgent: item.userAgent,
    ipAddress: item.ipAddress,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    expiresAt: item.expiresAt.toISOString(),
    current: item.id === currentSessionId,
  }));

  const tokenRows: TokenKeyRow[] = tokens.map((item) => ({
    id: item.id,
    name: item.name,
    tokenPrefix: item.tokenPrefix,
    scopes: item.scopes,
    propertyId: item.propertyId,
    propertyName: item.propertyName,
    lastUsedAt: item.lastUsedAt ? item.lastUsedAt.toISOString() : null,
    expiresAt: item.expiresAt ? item.expiresAt.toISOString() : null,
    revokedAt: item.revokedAt ? item.revokedAt.toISOString() : null,
    createdAt: item.createdAt.toISOString(),
    status: item.status,
  }));

  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Your account"
        title="Settings"
        description="Your profile, how Hearth looks, the devices signed in to your account, and API keys for scripts."
      />

      <Tabs defaultValue={initialTab} className="mt-8 gap-6">
        <TabsList variant="line" className="justify-start gap-6 border-b border-border p-0">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="token-keys">API token keys</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-2">
          <ProfileForm name={profile.name} email={profile.email} role={profile.role} />
        </TabsContent>

        <TabsContent value="sessions" className="mt-2">
          <SessionTable sessions={sessionRows} />
        </TabsContent>

        <TabsContent value="token-keys" className="mt-2">
          <TokenKeys
            tokens={tokenRows}
            properties={properties.map((property) => ({ id: property.id, name: property.name }))}
          />
        </TabsContent>

        <TabsContent value="appearance" className="mt-2">
          <AppearancePanel />
        </TabsContent>

        <TabsContent value="about" className="mt-2">
          <AboutPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function SettingsPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
