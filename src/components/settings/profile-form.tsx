"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

interface ProfileFormProps {
  name: string;
  email: string;
  role: string;
}

interface ApiErrorBody {
  error?: { message?: string };
}

export function ProfileForm({ name: initialName, email, role }: ProfileFormProps) {
  const router = useRouter();

  const [name, setName] = useState(initialName);
  const [namePending, setNamePending] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameNotice, setNameNotice] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNamePending(true);
    setNameError("");
    setNameNotice("");
    try {
      const response = await fetch("/api/v1/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setNameError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setNameNotice("Your name is updated.");
      router.refresh();
    } catch {
      setNameError("That didn't save. Try again.");
    } finally {
      setNamePending(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    setPasswordNotice("");

    if (newPassword.length < 8) {
      setPasswordError("Use at least 8 characters for the new password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The two new passwords don't match.");
      return;
    }

    setPasswordPending(true);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      });
      if (result.error) {
        setPasswordError(
          "That didn't work. Check your current password and try again.",
        );
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Your password is changed.");
    } catch {
      setPasswordError("That didn't work. Check your current password and try again.");
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">Profile</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            The name shown next to your changes in the audit log.
          </p>
        </div>

        {nameError ? (
          <p
            role="alert"
            className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {nameError}
          </p>
        ) : null}
        {nameNotice ? (
          <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
            {nameNotice}
          </p>
        ) : null}

        <form onSubmit={saveName} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-10 max-w-md"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-email">Email</Label>
            <Input
              id="profile-email"
              value={email}
              readOnly
              disabled
              className="h-10 max-w-md bg-muted/50"
            />
            <p className="text-xs leading-5 text-muted-foreground">
              {role === "admin" ? "App admin" : "Member"} · Ask an admin if your email needs to
              change.
            </p>
          </div>
          <Button
            type="submit"
            className="h-9 px-4"
            disabled={namePending || !name.trim() || name.trim() === initialName}
          >
            {namePending ? "Saving..." : "Save name"}
          </Button>
        </form>
      </section>

      <section className="space-y-4 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">Password</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Choose something only you know. You&apos;ll stay signed in on this device.
          </p>
        </div>

        {passwordError ? (
          <p
            role="alert"
            className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {passwordError}
          </p>
        ) : null}
        {passwordNotice ? (
          <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
            {passwordNotice}
          </p>
        ) : null}

        <form onSubmit={changePassword} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="h-10 max-w-md"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="h-10 max-w-md"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="h-10 max-w-md"
            />
          </div>
          <Button type="submit" className="h-9 px-4" disabled={passwordPending}>
            {passwordPending ? "Changing..." : "Change password"}
          </Button>
        </form>
      </section>
    </div>
  );
}
