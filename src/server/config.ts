import { z } from "zod";

const booleanString = z.preprocess((value) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return value;
}, z.boolean());

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalEmail = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.email().optional(),
);

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (value) => /^postgres(ql)?:\/\//.test(value),
      "DATABASE_URL must be a postgres connection string",
    ),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.url(),
  APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("Hearth"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  ALLOW_SIGNUP: booleanString.default(false),
  INITIAL_ADMIN_EMAIL: optionalEmail,
  INITIAL_ADMIN_PASSWORD: optionalString,
  DEFAULT_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, "DEFAULT_CURRENCY must be a 3-letter uppercase ISO code")
    .default("USD"),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GITHUB_CLIENT_ID: optionalString,
  GITHUB_CLIENT_SECRET: optionalString,
  MICROSOFT_CLIENT_ID: optionalString,
  MICROSOFT_CLIENT_SECRET: optionalString,
  MICROSOFT_TENANT_ID: optionalString,
  UPLOAD_DIR: z.string().min(1).default("/data/uploads"),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(25),
  IMPORT_MAX_ROWS: z.coerce.number().int().positive().default(10000),
  MAINTENANCE_UPCOMING_DAYS: z.coerce.number().int().nonnegative().default(30),
  WARRANTY_ALERT_DAYS: z.coerce.number().int().nonnegative().default(90),
  EXPIRY_ALERT_DAYS: z.coerce.number().int().nonnegative().default(30),
  VACCINATION_ALERT_DAYS: z.coerce.number().int().nonnegative().default(30),
  SMTP_URL: optionalString,
  MAIL_FROM: optionalEmail,
  // --- Static demo build ----------------------------------------------------
  // DEMO_MODE renders the app from bundled demo data (no database, auth
  // server, or uploads). Used by `pnpm run build:static`.
  DEMO_MODE: booleanString.default(false),
  // Base path for GitHub Pages project sites (e.g. `/hearth`). Read at build
  // time by next.config.ts; exposed to the client as NEXT_PUBLIC_BASE_PATH.
  BASE_PATH: z.string().default(""),
});

const DEMO_DATABASE_URL = "postgresql://demo:***@localhost:5432/hearth_demo";
const DEMO_AUTH_SECRET = "hearth-demo-static-build-secret-not-for-production-use";
const DEMO_AUTH_URL = "https://hearth-demo.example";

/** Demo builds must work with zero environment variables configured. */
function applyDemoDefaults(env: Record<string, unknown>): Record<string, unknown> {
  const demo =
    env.DEMO_MODE === true ||
    env.DEMO_MODE === "true" ||
    env.NEXT_PUBLIC_DEMO_MODE === "1" ||
    env.NEXT_PUBLIC_DEMO_MODE === "true";
  if (!demo) return env;
  const next = { ...env };
  if (!next.DATABASE_URL) next.DATABASE_URL = DEMO_DATABASE_URL;
  if (!next.BETTER_AUTH_SECRET) next.BETTER_AUTH_SECRET = DEMO_AUTH_SECRET;
  if (!next.BETTER_AUTH_URL) next.BETTER_AUTH_URL = DEMO_AUTH_URL;
  if (!next.APP_URL) next.APP_URL = DEMO_AUTH_URL;
  return next;
}

export type Config = z.infer<typeof envSchema>;

/** Every environment key the app reads. Used by tests to keep `.env.example` complete. */
export const configKeys = Object.keys(envSchema.shape) as (keyof Config)[];

export function loadConfig(env: Record<string, unknown> = process.env): Config {
  const parsed = envSchema.safeParse(applyDemoDefaults(env));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const config: Config = loadConfig();
