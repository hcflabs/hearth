import { Suspense } from "react";
import Link from "next/link";
import { connection } from "@/server/connection";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignupForm } from "@/components/auth/signup-form";
import { buildSocialProviders, type SocialProviderId } from "@/server/auth";
import { config } from "@/server/config";

export const metadata = { title: `Create an account · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}` };

async function SignupFormSection() {
  await connection();

  if (!config.ALLOW_SIGNUP) {
    return (
      <div className="space-y-4 text-sm leading-6 text-muted-foreground">
        <p>
          Sign-up is closed right now. Ask a household admin for an invite, or
          sign in if you already have an account.
        </p>
        <Link
          href="/login"
          className="inline-flex font-medium text-primary underline-offset-4 hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  const providers = Object.keys(
    buildSocialProviders(config),
  ) as SocialProviderId[];

  return <SignupForm providers={providers} />;
}

function FormSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="space-y-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-10 w-full" />
      </div>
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

export default function SignupPage() {
  return (
    <AuthShell description="Create your account. A household admin can add you to a property once you're in.">
      <Suspense fallback={<FormSkeleton />}>
        <SignupFormSection />
      </Suspense>
    </AuthShell>
  );
}
