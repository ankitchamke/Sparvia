import { NextResponse } from "next/server";
import { activateConfiguredDemoSupplierMembership } from "@/server/auth/demo-provisioning";
import { toAuthErrorResponse } from "@/server/auth/errors";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const result = await activateConfiguredDemoSupplierMembership(clerkUserId);

    return NextResponse.json(result, {
      status: result.status === "activated" ? 201 : 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    const response = toAuthErrorResponse(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}
