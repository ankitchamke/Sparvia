import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";
import {
  recordGuestEnquiryOpened,
  toGuestResponseErrorResponse,
} from "@/server/services/guest-responses";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    assertSameOrigin(request);
    const { token } = await context.params;
    const result = await recordGuestEnquiryOpened(token);
    return NextResponse.json(result, {
      status: 200,
      headers: GUEST_TOKEN_SECURITY_HEADERS,
    });
  } catch (error) {
    return toGuestResponseErrorResponse(error);
  }
}
