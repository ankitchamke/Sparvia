import { z } from "zod";

const NonEmptyEnvSchema = z.string().trim().min(1);

const PublicEnvSchema = z.object({
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: NonEmptyEnvSchema.optional(),
  NEXT_PUBLIC_APP_URL: NonEmptyEnvSchema.optional(),
});

const ServerEnvSchema = z.object({
  DATABASE_URL: NonEmptyEnvSchema.optional(),
  DATABASE_URL_UNPOOLED: NonEmptyEnvSchema.optional(),
  CLERK_SECRET_KEY: NonEmptyEnvSchema.optional(),
  DEMO_MODE: z.enum(["true", "false"]).optional(),
  DEMO_ADMIN_CLERK_IDS: NonEmptyEnvSchema.optional(),
});

export type ServerEnvKey =
  | "DATABASE_URL"
  | "DATABASE_URL_UNPOOLED"
  | "CLERK_SECRET_KEY"
  | "DEMO_MODE"
  | "DEMO_ADMIN_CLERK_IDS";

/**
 * Reads a required server environment variable by name and throws an error
 * naming only the missing variable (never printing values).
 */
export function getRequiredServerEnvVar(
  key: ServerEnvKey,
  env: Record<string, string | undefined> = process.env,
): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

/**
 * Validates optional server environment keys without breaking static builds
 * or exposing credential values.
 */
export function parseServerEnv(
  env: Record<string, string | undefined> = process.env,
) {
  return ServerEnvSchema.parse({
    DATABASE_URL: env.DATABASE_URL?.trim() || undefined,
    DATABASE_URL_UNPOOLED: env.DATABASE_URL_UNPOOLED?.trim() || undefined,
    CLERK_SECRET_KEY: env.CLERK_SECRET_KEY?.trim() || undefined,
    DEMO_MODE: env.DEMO_MODE?.trim() || undefined,
    DEMO_ADMIN_CLERK_IDS: env.DEMO_ADMIN_CLERK_IDS?.trim() || undefined,
  });
}

/**
 * Validates optional public environment keys without failing when unset.
 */
export function parsePublicEnv(
  env: Record<string, string | undefined> = process.env,
) {
  return PublicEnvSchema.parse({
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || undefined,
    NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL?.trim() || undefined,
  });
}
