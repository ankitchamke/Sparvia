import { NextResponse } from "next/server";
import { assertPermission } from "@/server/auth/permissions";
import {
  assertSameOrigin,
  buildGuestReservationLink,
  resolveTrustedAppOrigin,
} from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import { issueReservationGuestToken } from "@/server/services/reservation-tokens";
import { toReservationErrorResponse } from "@/server/services/reservations";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);
    assertPermission(ctx.role, "reservations:request");

    resolveTrustedAppOrigin(request);

    const { id } = await context.params;
    const issued = await issueReservationGuestToken(ctx, id);
    const { guestPath, guestUrl } = buildGuestReservationLink({
      request,
      rawToken: issued.token,
    });

    return NextResponse.json(
      {
        reservationId: issued.reservationId,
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
    return toReservationErrorResponse(error, GUEST_TOKEN_SECURITY_HEADERS);
  }
}
