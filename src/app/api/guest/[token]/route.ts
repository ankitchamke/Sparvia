import { NextResponse } from "next/server";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import {
  getGuestEnquiryPublicView,
  toGuestResponseErrorResponse,
} from "@/server/services/guest-responses";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const result = await getGuestEnquiryPublicView(token);
    return NextResponse.json(result, {
      status: 200,
      headers: GUEST_TOKEN_SECURITY_HEADERS,
    });
  } catch (error) {
    return toGuestResponseErrorResponse(error);
  }
}
