"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface InviteAcceptFormProps {
  token: string;
  email: string;
  propertyName: string;
  propertySlug: string;
}

interface ApiErrorBody {
  error?: { message?: string; issues?: Record<string, string[]> };
}

export function InviteAcceptForm({
  token,
  email,
  propertyName,
  propertySlug,
}: InviteAcceptFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");

    try {
      const response = await fetch(`/api/v1/invitations/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email, password }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        const fieldError = body.error?.issues?.password?.[0] ?? body.error?.issues?.name?.[0];
        setError(fieldError ?? body.error?.message ?? "That didn't work. Try again.");
        return;
      }

      const body = (await response.json()) as {
        ok: boolean;
        propertySlug: string;
        signedIn: boolean;
      };

      if (body.signedIn) {
        router.replace(`/p/${body.propertySlug || propertySlug}`);
        router.refresh();
      } else {
        router.replace("/login?invited=1");
        router.refresh();
      }
    } catch {
      setError("That didn't work. Try again.");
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
          <Label htmlFor="invite-email">Email</Label>
          <Input
            id="invite-email"
            name="email"
            type="email"
            value={email}
            readOnly
            className="h-10 bg-muted/50 text-muted-foreground"
          />
          <p className="text-xs leading-5 text-muted-foreground">
            This invite is for {email}. You&apos;re joining {propertyName}.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="invite-name">Your name</Label>
          <Input
            id="invite-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="h-10"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="invite-password">Password</Label>
          <Input
            id="invite-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-10"
          />
          <p className="text-xs leading-5 text-muted-foreground">
            At least 8 characters. If you already have an account with this email, use your
            existing password and we&apos;ll add this property to it.
          </p>
        </div>

        <Button type="submit" className="h-10 w-full" disabled={pending}>
          {pending ? "Joining..." : "Accept invite"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already set up?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
