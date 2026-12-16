import { NextResponse } from "next/server";
import { EvaluateCascadeInputSchema } from "@/lib/cascade";
import { serializeIncidentWorkspacePatch } from "@/lib/incident-workspace";
import { assertSameOrigin } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  CascadeError,
  evaluateIncidentCascade,
  toCascadeErrorResponse,
} from "@/server/services/cascade";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";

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

    const input = EvaluateCascadeInputSchema.safeParse(parsedJson);
    if (!input.success) {
      throw new CascadeError(
        400,
        "INVALID_EVALUATE_INPUT",
        "Unsupported cascade evaluation parameters.",
      );
    }

    const evaluation = await evaluateIncidentCascade(ctx, id, undefined, {
      mode: input.data.mode,
    });

    const syncFingerprint = await getIncidentSourcingSyncDigest(
      ctx,
      evaluation.incidentId,
    );

    const needsPatch =
      evaluation.changed ||
      !input.data.knownFingerprint ||
      input.data.knownFingerprint !== syncFingerprint;

    let workspacePatch = null;
    if (needsPatch) {
      const workspaceData = await getIncidentWorkspaceData(
        ctx,
        evaluation.incidentId,
      );
      workspacePatch = serializeIncidentWorkspacePatch(workspaceData);
    }

    return NextResponse.json(
      {
        evaluation,
        changed: needsPatch,
        syncFingerprint,
        workspacePatch,
      },
      {
        status: evaluation.escalatedToWave2 ? 201 : 200,
        headers: NO_STORE_HEADERS,
      },
    );
  } catch (error) {
    return toCascadeErrorResponse(error, NO_STORE_HEADERS);
  }
}
