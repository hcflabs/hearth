export type TokenScope = "read" | "write";

export interface Actor {
  userId: string;
  isAdmin: boolean;
  token?: {
    scopes: TokenScope[];
    propertyId: string | null;
  };
}

export type CredentialRole = "user" | "admin";

export interface CreateCredentialUserInput {
  email: string;
  name: string;
  password: string;
  role?: CredentialRole;
}

export interface CredentialUser {
  id: string;
  email: string;
  name: string;
  role: string;
}
