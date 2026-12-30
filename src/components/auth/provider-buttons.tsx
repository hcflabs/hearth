"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export type SocialProviderId = "google" | "github" | "microsoft";

const providerLabels: Record<SocialProviderId, string> = {
  google: "Google",
  github: "GitHub",
  microsoft: "Microsoft",
};

interface ProviderButtonsProps {
  providers: SocialProviderId[];
  onError: (message: string) => void;
}

export function ProviderButtons({ providers, onError }: ProviderButtonsProps) {
  const [pending, setPending] = useState<SocialProviderId | null>(null);

  if (providers.length === 0) return null;

  async function signInWith(provider: SocialProviderId) {
    setPending(provider);
    onError("");
    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: "/",
      });
      if (error) {
        onError(
          `We couldn't start sign-in with ${providerLabels[provider]}. Try again.`,
        );
      }
    } catch {
      onError(
        `We couldn't start sign-in with ${providerLabels[provider]}. Try again.`,
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-2">
      {providers.map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
          className="h-10 w-full"
          disabled={pending !== null}
          onClick={() => void signInWith(provider)}
        >
          {pending === provider
            ? "Opening sign-in..."
            : `Continue with ${providerLabels[provider]}`}
        </Button>
      ))}
    </div>
  );
}
