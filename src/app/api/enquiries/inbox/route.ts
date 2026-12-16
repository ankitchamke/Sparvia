import { NextResponse } from "next/server";
import { parseSupplierInboxFilter } from "@/lib/supplier-inbox";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import { requireAuthorisedContext } from "@/server/auth/workspace";
import {
  getSupplierInboxData,
  getSupplierInboxSummary,
  SUPPLIER_INBOX_NO_STORE_HEADERS,
  toSupplierInboxErrorResponse,
} from "@/server/services/supplier-inbox";

export async function GET(request: Request) {
  try {
    const clerkUserId = await requireAuthenticatedUserId();
    const ctx = await requireAuthorisedContext(clerkUserId);

    const url = new URL(request.url);
    const mode = url.searchParams.get("mode") === "summary" ? "summary" : "full";
    const knownDigest = url.searchParams.get("knownDigest")?.trim() || null;
    const filter = parseSupplierInboxFilter(url.searchParams.get("filter"));

    if (mode === "summary") {
      const summary = await getSupplierInboxSummary(ctx);
      return NextResponse.json(
        {
          mode: "summary",
          changed: knownDigest ? summary.syncDigest !== knownDigest : true,
          ...summary,
        },
        { status: 200, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
      );
    }

    const data = await getSupplierInboxData(ctx, { filter });
    const changed = knownDigest ? data.syncDigest !== knownDigest : true;

    return NextResponse.json(
      changed
        ? {
            mode: "full",
            changed: true,
            filter,
            ...data,
          }
        : {
            mode: "full",
            changed: false,
            filter,
            actionableCount: data.actionableCount,
            counts: data.counts,
            syncDigest: data.syncDigest,
            evaluatedAt: data.evaluatedAt,
          },
      { status: 200, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
    );
  } catch (error) {
    return toSupplierInboxErrorResponse(error);
  }
}
