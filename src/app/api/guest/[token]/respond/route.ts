import { NextResponse } from "next/server";
import { MAX_GUEST_RESPONSE_PAYLOAD_BYTES } from "@/lib/guest-responses";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import {
  GuestResponseValidationError,
  submitGuestEnquiryResponse,
  toGuestResponseErrorResponse,
} from "@/server/services/guest-responses";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    assertSameOrigin(request);

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new GuestResponseValidationError(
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
        parsedLength > MAX_GUEST_RESPONSE_PAYLOAD_BYTES
      ) {
        throw new GuestResponseValidationError(
          413,
          "PAYLOAD_TOO_LARGE",
          "Response payload exceeds maximum allowed size.",
        );
      }
    }

    const rawBody = await request.text();
    if (
      Buffer.byteLength(rawBody, "utf8") > MAX_GUEST_RESPONSE_PAYLOAD_BYTES
    ) {
      throw new GuestResponseValidationError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Response payload exceeds maximum allowed size.",
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      throw new GuestResponseValidationError(
        400,
        "INVALID_JSON",
        "Invalid JSON request payload.",
      );
    }

    const { token } = await context.params;
    const outcome = await submitGuestEnquiryResponse(token, parsedJson);

    return NextResponse.json(outcome.receipt, {
      status: 201,
      headers: GUEST_TOKEN_SECURITY_HEADERS,
    });
  } catch (error) {
    return toGuestResponseErrorResponse(error);
  }
}
