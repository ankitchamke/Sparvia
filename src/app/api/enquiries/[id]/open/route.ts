import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import { recordRegisteredEnquiryOpened } from "@/server/services/guest-responses";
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
    const { id } = await context.params;

    const outcome = await recordRegisteredEnquiryOpened(ctx, id);

    return NextResponse.json(outcome, {
      status: 200,
      headers: SUPPLIER_INBOX_NO_STORE_HEADERS,
    });
  } catch (error) {
    return toSupplierInboxErrorResponse(error);
  }
}
