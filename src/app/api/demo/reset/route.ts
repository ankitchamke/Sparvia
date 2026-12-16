import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { toCascadeErrorResponse } from "@/server/services/cascade";
import {
  DemoValidationError,
  restartDemoScenario,
} from "@/server/services/demo-controls";
import { IncidentValidationError } from "@/server/services/incidents";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();

    const rawBody = await request.text();
    let parsedBody: unknown = {};
    if (rawBody.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON request payload.", code: "INVALID_JSON" },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
    }

    const result = await restartDemoScenario(clerkUserId, parsedBody);
    return NextResponse.json(result, {
      status: result.action === "existing" ? 200 : 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (
      error instanceof DemoValidationError ||
      error instanceof IncidentValidationError
    ) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: NO_STORE_HEADERS },
      );
    }
    return toCascadeErrorResponse(error, NO_STORE_HEADERS);
  }
}
