import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";
import type { SocialProviders } from "better-auth/social-providers";
import { config, type Config } from "@/server/config";
import { db } from "@/server/db";
import * as schema from "@/server/db/schema";
import { logger } from "@/server/logger";

export type SocialProviderId = "google" | "github" | "microsoft";

/**
 * Social providers are enabled only when every required credential is present.
 * Missing optional providers are simply absent (no empty buttons, no errors).
 */
export function buildSocialProviders(config: Config): SocialProviders {
  const providers: SocialProviders = {};

  if (config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
    };
  }

  if (config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET) {
    providers.github = {
      clientId: config.GITHUB_CLIENT_ID,
      clientSecret: config.GITHUB_CLIENT_SECRET,
    };
  }

  if (
    config.MICROSOFT_CLIENT_ID &&
    config.MICROSOFT_CLIENT_SECRET &&
    config.MICROSOFT_TENANT_ID
  ) {
    providers.microsoft = {
      clientId: config.MICROSOFT_CLIENT_ID,
      clientSecret: config.MICROSOFT_CLIENT_SECRET,
      tenantId: config.MICROSOFT_TENANT_ID,
    };
  }

  return providers;
}

const socialProviders = buildSocialProviders(config);

logger.info(
  { providers: Object.keys(socialProviders) },
  "Configured OAuth providers",
);

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: !config.ALLOW_SIGNUP,
  },
  socialProviders,
  plugins: [admin()],
  secret: config.BETTER_AUTH_SECRET,
  baseURL: config.BETTER_AUTH_URL,
  trustedOrigins: [config.APP_URL, config.BETTER_AUTH_URL],
});
