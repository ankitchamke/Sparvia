import { NextResponse } from "next/server";
import { MAX_RESERVATION_PAYLOAD_BYTES } from "@/lib/reservations";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import {
  ReservationError,
  submitGuestReservationDecision,
  toReservationErrorResponse,
} from "@/server/services/reservations";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    assertSameOrigin(request);

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new ReservationError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Request Content-Type must be application/json.",
      );
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null) {
      const parsedLength = Number.parseInt(declaredLength, 10);
      if (
        Number.isFinite(parsedLength) &&
        parsedLength > MAX_RESERVATION_PAYLOAD_BYTES
      ) {
        throw new ReservationError(
          413,
          "PAYLOAD_TOO_LARGE",
          "Reservation decision payload exceeds maximum allowed size.",
        );
      }
    }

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
      parsedJson = JSON.parse(rawBody);
    } catch {
      throw new ReservationError(
        400,
        "INVALID_JSON",
        "Invalid JSON request payload.",
      );
    }

    const { token } = await context.params;
    const outcome = await submitGuestReservationDecision(token, parsedJson);

    return NextResponse.json(outcome.receipt, {
      status: 200,
      headers: GUEST_TOKEN_SECURITY_HEADERS,
    });
  } catch (error) {
    return toReservationErrorResponse(error, GUEST_TOKEN_SECURITY_HEADERS);
  }
}
