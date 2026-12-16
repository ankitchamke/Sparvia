import { NextResponse } from "next/server";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import {
  getGuestReservationPublicView,
  toReservationErrorResponse,
} from "@/server/services/reservations";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const result = await getGuestReservationPublicView(token);
    return NextResponse.json(result, {
      status: 200,
      headers: GUEST_TOKEN_SECURITY_HEADERS,
    });
  } catch (error) {
    return toReservationErrorResponse(error, GUEST_TOKEN_SECURITY_HEADERS);
  }
}
