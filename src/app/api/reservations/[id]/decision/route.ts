import { NextResponse } from "next/server";
import { MAX_RESERVATION_PAYLOAD_BYTES } from "@/lib/reservations";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  ReservationError,
  submitRegisteredReservationDecision,
  toReservationErrorResponse,
} from "@/server/services/reservations";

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

    const rawBody = await request.text();
    if (
      Buffer.byteLength(rawBody, "utf8") > MAX_RESERVATION_PAYLOAD_BYTES
    ) {
      throw new ReservationError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Reservation decision payload exceeds maximum allowed size.",
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
    } catch {
      throw new ReservationError(
        400,
        "INVALID_JSON",
        "Invalid JSON request payload.",
      );
    }

    const outcome = await submitRegisteredReservationDecision(
      ctx,
      id,
      parsedJson,
    );

    return NextResponse.json(outcome, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return toReservationErrorResponse(error, NO_STORE_HEADERS);
  }
}
