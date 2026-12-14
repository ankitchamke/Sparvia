import { NextResponse } from "next/server";
import { assertPermission } from "@/server/auth/permissions";
import {
  assertSameOrigin,
  buildGuestEnquiryLink,
  resolveTrustedAppOrigin,
} from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import { toCascadeErrorResponse } from "@/server/services/cascade";
import {
  GUEST_TOKEN_SECURITY_HEADERS,
  issueEnquiryGuestToken,
} from "@/server/services/guest-tokens";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);
    assertPermission(ctx.role, "enquiries:discover_dispatch");

    // Verify trusted origin configuration prior to rotating any existing token.
    resolveTrustedAppOrigin(request);

    const { id } = await context.params;
    const issued = await issueEnquiryGuestToken(ctx, id);
    const { guestPath, guestUrl } = buildGuestEnquiryLink({
      request,
      rawToken: issued.token,
    });

    return NextResponse.json(
      {
        enquiryId: issued.enquiryId,
        incidentId: issued.incidentId,
        supplierBusinessId: issued.supplierBusinessId,
        expiresAt: issued.expiresAt.toISOString(),
        isReplacement: issued.isReplacement,
        revokedPreviousCount: issued.revokedPreviousCount,
        guestPath,
        guestUrl,
      },
      { status: 201, headers: GUEST_TOKEN_SECURITY_HEADERS },
    );
  } catch (error) {
    return toCascadeErrorResponse(error, GUEST_TOKEN_SECURITY_HEADERS);
  }
}
