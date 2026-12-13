import { NextResponse } from "next/server";
import { provisionInitialDemoWorkspace } from "@/server/auth/demo-provisioning";
import { toAuthErrorResponse } from "@/server/auth/errors";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const result = await provisionInitialDemoWorkspace(clerkUserId);

    return NextResponse.json(
      {
        status: result.status,
        workspace: {
          id: result.workspace.id,
          name: result.workspace.name,
          mode: result.workspace.mode,
        },
        business: result.business,
        membership: result.membership,
      },
      { status: result.status === "created" ? 201 : 200 },
    );
  } catch (error) {
    return toAuthErrorResponse(error);
  }
}
