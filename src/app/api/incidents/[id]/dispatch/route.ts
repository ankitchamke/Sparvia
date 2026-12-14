import { NextResponse } from "next/server";
import { DispatchWave1InputSchema } from "@/lib/cascade";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  CascadeError,
  initiateWaveOne,
  toCascadeErrorResponse,
} from "@/server/services/cascade";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);
    const { id } = await context.params;

    const rawBody = await request.text();
    let parsedJson: unknown = {};
    if (rawBody.trim().length > 0) {
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new CascadeError(
          400,
          "INVALID_JSON",
          "Invalid JSON request payload.",
        );
      }
    }

    const input = DispatchWave1InputSchema.safeParse(parsedJson);
    if (!input.success) {
      throw new CascadeError(
        400,
        "INVALID_DISPATCH_INPUT",
        "Unsupported Wave 1 initiation options.",
      );
    }

    const result = await initiateWaveOne(ctx, id, undefined, {
      timingMode: input.data.timingMode,
    });

    return NextResponse.json(result, {
      status: result.alreadyInitiated ? 200 : 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return toCascadeErrorResponse(error, NO_STORE_HEADERS);
  }
}
