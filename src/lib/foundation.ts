import { z } from "zod";

/** Schema for core immutable Sparvia foundation metadata and cascade timing windows. */
export const FoundationConfigSchema = z.object({
  name: z.literal("Sparvia"),
  tagline: z.literal("Find the part. Restart the line."),
  description: z
    .string()
    .min(1),
  statusMessage: z.literal("Application foundation initialised."),
  responseWindowsSeconds: z.object({
    normal: z.literal(900),
    critical: z.literal(300),
    demo: z.literal(20),
  }),
});

export type FoundationConfig = z.infer<typeof FoundationConfigSchema>;

/** Validated core foundation metadata for Sparvia Phase 04-01. */
export const FOUNDATION_CONFIG: FoundationConfig = FoundationConfigSchema.parse({
  name: "Sparvia",
  tagline: "Find the part. Restart the line.",
  description:
    "Emergency industrial spare-parts sourcing coordination platform.",
  statusMessage: "Application foundation initialised.",
  responseWindowsSeconds: {
    normal: 900,
    critical: 300,
    demo: 20,
  },
});

const OptionalEnvValueSchema = z
  .string()
  .trim()
  .transform((value) => (value.length > 0 ? value : undefined))
  .optional();

const FoundationEnvSchema = z.object({
  DATABASE_URL: OptionalEnvValueSchema,
  DATABASE_URL_UNPOOLED: OptionalEnvValueSchema,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: OptionalEnvValueSchema,
  CLERK_SECRET_KEY: OptionalEnvValueSchema,
});

export interface FoundationReadiness {
  databaseConfigured: boolean;
  migrationsConfigured: boolean;
  clerkConfigured: boolean;
}

/**
 * Evaluates optional foundation environment variables without requiring live
 * credentials or exposing any secret values.
 */
export function evaluateFoundationEnv(
  env: Record<string, string | undefined>,
): FoundationReadiness {
  const parsed = FoundationEnvSchema.parse({
    DATABASE_URL: env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: env.DATABASE_URL_UNPOOLED,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: env.CLERK_SECRET_KEY,
  });

  return {
    databaseConfigured: Boolean(parsed.DATABASE_URL),
    migrationsConfigured: Boolean(parsed.DATABASE_URL_UNPOOLED),
    clerkConfigured: Boolean(
      parsed.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && parsed.CLERK_SECRET_KEY,
    ),
  };
}
