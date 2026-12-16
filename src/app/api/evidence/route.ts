import { NextResponse } from "next/server";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import { getEvidenceMemoryData } from "@/server/services/evidence-memory";
import { toReservationErrorResponse } from "@/server/services/reservations";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  try {
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);

    const url = new URL(request.url);
    const data = await getEvidenceMemoryData(ctx, {
      filter: url.searchParams.get("filter"),
      q: url.searchParams.get("q"),
      category: url.searchParams.get("category"),
    });

    return NextResponse.json(data, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return toReservationErrorResponse(error, NO_STORE_HEADERS);
  }
}
