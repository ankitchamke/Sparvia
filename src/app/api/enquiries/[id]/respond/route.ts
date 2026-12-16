import { NextResponse } from "next/server";
import { MAX_GUEST_RESPONSE_PAYLOAD_BYTES } from "@/lib/guest-responses";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  GuestResponseValidationError,
  submitRegisteredEnquiryResponse,
} from "@/server/services/guest-responses";
import {
  SUPPLIER_INBOX_NO_STORE_HEADERS,
  toSupplierInboxErrorResponse,
} from "@/server/services/supplier-inbox";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);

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

    const { id } = await context.params;
    const outcome = await submitRegisteredEnquiryResponse(ctx, id, parsedJson);

    return NextResponse.json(outcome.receipt, {
      status: 201,
      headers: SUPPLIER_INBOX_NO_STORE_HEADERS,
    });
  } catch (error) {
    return toSupplierInboxErrorResponse(error);
  }
}
