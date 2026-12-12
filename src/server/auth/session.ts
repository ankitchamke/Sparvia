import "server-only";
import { auth } from "@clerk/nextjs/server";
import { UnauthenticatedError } from "./errors";

/**
 * Resolves the verified Clerk user ID exclusively from the server-side session.
 * Never accepts client-supplied identity fields.
 */
export async function requireAuthenticatedUserId(): Promise<string> {
  const { userId } = await auth();
  if (!userId || userId.trim().length === 0) {
    throw new UnauthenticatedError();
  }
  return userId;
}

/**
 * Returns the verified Clerk user ID or null without throwing.
 */
export async function getOptionalAuthenticatedUserId(): Promise<string | null> {
  const { userId } = await auth();
  return userId && userId.trim().length > 0 ? userId : null;
}
