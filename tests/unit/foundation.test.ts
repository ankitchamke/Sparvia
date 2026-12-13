import { describe, expect, it } from "vitest";
import {
  evaluateFoundationEnv,
  FOUNDATION_CONFIG,
  FoundationConfigSchema,
} from "@/lib/foundation";

describe("Sparvia foundation configuration", () => {
  it("validates approved product identity and server response windows", () => {
    const parsed = FoundationConfigSchema.parse(FOUNDATION_CONFIG);

    expect(parsed.name).toBe("Sparvia");
    expect(parsed.tagline).toBe("Find the part. Restart the line.");
    expect(parsed.statusMessage).toBe("Application foundation initialised.");
    expect(parsed.responseWindowsSeconds).toEqual({
      normal: 900,
      critical: 300,
      demo: 20,
    });
  });

  it("evaluates empty environment placeholders without requiring live credentials", () => {
    const emptyReadiness = evaluateFoundationEnv({
      DATABASE_URL: "",
      DATABASE_URL_UNPOOLED: "   ",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined,
      CLERK_SECRET_KEY: "",
    });

    expect(emptyReadiness).toEqual({
      databaseConfigured: false,
      migrationsConfigured: false,
      clerkConfigured: false,
    });
  });

  it("reports readiness flags without exposing environment values", () => {
    const partialReadiness = evaluateFoundationEnv({
      DATABASE_URL: "postgresql://placeholder.invalid/sparvia",
      DATABASE_URL_UNPOOLED: "",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_placeholder",
      CLERK_SECRET_KEY: undefined,
    });

    expect(partialReadiness).toEqual({
      databaseConfigured: true,
      migrationsConfigured: false,
      clerkConfigured: false,
    });
  });
});
