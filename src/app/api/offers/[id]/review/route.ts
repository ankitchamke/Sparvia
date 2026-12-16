import { NextResponse } from "next/server";
import { MAX_OFFER_REVIEW_PAYLOAD_BYTES } from "@/lib/offer-review";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  OfferReviewError,
  reviewSubmittedOffer,
  toOfferReviewErrorResponse,
} from "@/server/services/offer-review";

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
      Buffer.byteLength(rawBody, "utf8") > MAX_OFFER_REVIEW_PAYLOAD_BYTES
    ) {
      throw new OfferReviewError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Review request payload exceeds allowed size limit.",
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
    } catch {
      throw new OfferReviewError(
        400,
        "INVALID_JSON",
        "Invalid JSON request payload.",
      );
    }

    const result = await reviewSubmittedOffer(ctx, id, parsedJson);

    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return toOfferReviewErrorResponse(error, NO_STORE_HEADERS);
  }
}
