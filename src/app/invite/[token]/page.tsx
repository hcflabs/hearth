import { Suspense } from "react";
import Link from "next/link";
import { connection } from "@/server/connection";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthShell } from "@/components/auth/auth-shell";
import { InviteAcceptForm } from "@/components/auth/invite-accept-form";
import { getInvitationByToken } from "@/server/services/invitations";
import { propertyRoleLabel } from "@/lib/properties";
import { DEMO_INVITE_TOKENS } from "@/demo/constants";

export const metadata = {
  title: `Accept invite · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ token: string }>;
}

function demoInviteParams() {
  return DEMO_INVITE_TOKENS.map((token) => ({ token }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoInviteParams : undefined;

function signInLink(label = "Go to sign in") {
  return (
    <Link
      href="/login"
      className="inline-flex font-medium text-primary underline-offset-4 hover:underline"
    >
      {label}
    </Link>
  );
}

function PageSkeleton() {
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-background px-6 py-16">
      <section className="w-full max-w-sm rounded-[1rem] border border-border bg-card p-8">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="mt-6 h-9 w-56" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
        <div className="mt-6 space-y-4" aria-hidden>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </section>
    </main>
  );
}

async function InviteContent({ params }: PageProps) {
  await connection();
  const { token } = await params;
  const meta = await getInvitationByToken(token);

  if (!meta) {
    return (
      <AuthShell
        title="That invite link isn't right."
        description="It may have a typo, or it has already been replaced. No harm done — ask for a fresh link."
      >
        <div className="text-sm leading-6 text-muted-foreground">{signInLink()}</div>
      </AuthShell>
    );
  }

  if (meta.status === "expired") {
    return (
      <AuthShell
        title="This invite has expired."
        description="Invites last seven days. Ask the person who invited you to send a new one."
      >
        <div className="text-sm leading-6 text-muted-foreground">{signInLink()}</div>
      </AuthShell>
    );
  }

  if (meta.status === "revoked") {
    return (
      <AuthShell
        title="This invite has been revoked."
        description={`Ask the person who invited you if you still need access to ${meta.propertyName}.`}
      >
        <div className="text-sm leading-6 text-muted-foreground">{signInLink()}</div>
      </AuthShell>
    );
  }

  if (meta.status === "accepted") {
    return (
      <AuthShell
        title="This invite has been used."
        description="Try signing in if you're the person it was for."
      >
        <div className="text-sm leading-6 text-muted-foreground">
          {signInLink("Sign in instead")}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Welcome home."
      description={`You've been invited to ${meta.propertyName} as ${propertyRoleLabel(meta.role).toLowerCase()}. Choose a name and password to take a look around.`}
    >
      <InviteAcceptForm
        token={token}
        email={meta.email}
        propertyName={meta.propertyName}
        propertySlug={meta.propertySlug}
      />
    </AuthShell>
  );
}

export default function InvitePage({ params }: PageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InviteContent params={params} />
    </Suspense>
  );
}
