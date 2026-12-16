import { NextResponse } from "next/server";
import { toAuthErrorResponse } from "@/server/auth/errors";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  createEmergencyIncident,
  IncidentValidationError,
} from "@/server/services/incidents";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          error: "Invalid JSON request payload.",
          code: "INVALID_JSON",
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const result = await createEmergencyIncident(ctx, body);

    return NextResponse.json(
      {
        status: result.status,
        incident: {
          id: result.incident.id,
          reference: result.incident.reference,
          status: result.incident.status,
          componentName: result.incident.componentName,
          urgency: result.incident.urgency,
          createdAt: result.incident.createdAt.toISOString(),
        },
      },
      {
        status: result.status === "created" ? 201 : 200,
        headers: NO_STORE_HEADERS,
      },
    );
  } catch (error) {
    if (error instanceof IncidentValidationError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          fieldErrors: error.fieldErrors,
        },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }

    const res = toAuthErrorResponse(error);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
}
