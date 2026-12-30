import { auth } from "@/server/auth";
import { ConflictError, ValidationError } from "@/server/http/errors";
import type { CreateCredentialUserInput, CredentialUser } from "./types";

const MIN_PASSWORD_LENGTH = 8;

/**
 * Creates a user with a credential (email + password) account without going
 * through an authenticated admin endpoint. Used by initial-admin bootstrap,
 * invites, and admin user creation.
 */
export async function createCredentialUser(
  input: CreateCredentialUserInput,
): Promise<CredentialUser> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const role = input.role ?? "user";

  if (!name) throw new ValidationError("Tell us their name.", { name: ["A name is required."] });
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`, {
      password: [`Use at least ${MIN_PASSWORD_LENGTH} characters.`],
    });
  }

  const ctx = await auth.$context;

  const existing = await ctx.internalAdapter.findUserByEmail(email);
  if (existing) {
    throw new ConflictError("A user with that email already exists.");
  }

  const hashedPassword = await ctx.password.hash(input.password);

  const created = await ctx.internalAdapter.createUser(
    {
      email,
      name,
      role,
    },
    { method: "admin" },
  );

  try {
    await ctx.internalAdapter.linkAccount({
      providerId: "credential",
      accountId: created.id,
      password: hashedPassword,
      userId: created.id,
    });
  } catch (error) {
    await ctx.internalAdapter.deleteUser(created.id).catch(() => undefined);
    throw error;
  }

  return {
    id: created.id,
    email: created.email,
    name: created.name,
    role: created.role ?? role,
  };
}
