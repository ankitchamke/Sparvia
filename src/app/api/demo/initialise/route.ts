import { NextResponse } from "next/server";
import { provisionInitialDemoWorkspace } from "@/server/auth/demo-provisioning";
import { ForbiddenError, toAuthErrorResponse } from "@/server/auth/errors";
import { requireAuthenticatedUserId } from "@/server/auth/session";

function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }

  const host = request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError("Invalid request origin", "INVALID_ORIGIN");
  }

  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const allowedHosts = new Set<string>();
  if (host) allowedHosts.add(host);
  if (configuredUrl) {
    try {
      allowedHosts.add(new URL(configuredUrl).host);
    } catch {
      // Ignore malformed optional NEXT_PUBLIC_APP_URL during host check
    }
  }

  if (!allowedHosts.has(originHost)) {
    throw new ForbiddenError("Cross-origin mutation rejected", "INVALID_ORIGIN");
  }
}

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
