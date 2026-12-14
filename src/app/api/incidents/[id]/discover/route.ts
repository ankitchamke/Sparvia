import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  persistIncidentDiscoverySnapshot,
  toCascadeErrorResponse,
} from "@/server/services/cascade";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);
    const { id } = await context.params;

    const snapshot = await persistIncidentDiscoverySnapshot(ctx, id);
    return NextResponse.json(snapshot, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return toCascadeErrorResponse(error, NO_STORE_HEADERS);
  }
}
