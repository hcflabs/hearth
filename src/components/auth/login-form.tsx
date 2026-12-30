"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";
import {
  ProviderButtons,
  type SocialProviderId,
} from "@/components/auth/provider-buttons";

interface LoginFormProps {
  providers: SocialProviderId[];
  allowSignup: boolean;
}

export function LoginForm({ providers, allowSignup }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");

    try {
      const { error: signInError } = await authClient.signIn.email({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(
          "That didn't work. Check your email and password and try again.",
        );
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError(
        "That didn't work. Check your email and password and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-10"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-10"
          />
        </div>

        <Button type="submit" className="h-10 w-full" disabled={pending}>
          {pending ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      {providers.length > 0 ? (
        <div className="mt-6 space-y-4">
          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">or</span>
            <Separator className="flex-1" />
          </div>
          <ProviderButtons providers={providers} onError={setError} />
        </div>
      ) : null}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {allowSignup ? (
          <>
            New here?{" "}
            <Link
              href="/signup"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Create an account
            </Link>
          </>
        ) : (
          "Need access? Ask a household admin for an invite."
        )}
      </p>
    </div>
  );
}
