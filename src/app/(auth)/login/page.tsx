import { Suspense } from "react";
import { connection } from "@/server/connection";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { buildSocialProviders, type SocialProviderId } from "@/server/auth";
import { config } from "@/server/config";

export const metadata = { title: `Sign in · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}` };

async function LoginFormSection() {
  await connection();
  const providers = Object.keys(
    buildSocialProviders(config),
  ) as SocialProviderId[];

  return <LoginForm providers={providers} allowSignup={config.ALLOW_SIGNUP} />;
}

function FormSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="space-y-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-10 w-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-10 w-full" />
      </div>
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell description="Sign in to pick up where you left off.">
      <Suspense fallback={<FormSkeleton />}>
        <LoginFormSection />
      </Suspense>
    </AuthShell>
  );
}
