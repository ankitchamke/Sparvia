import type { SupplierInboxFilter } from "@/lib/supplier-inbox";

export const SUPPLIER_INBOX_POLL_INTERVAL_MS = 5000;
export const SUPPLIER_INBOX_CATCHUP_COOLDOWN_MS = 800;

export function buildSupplierInboxPollUrl(params: {
  mode: "summary" | "full";
  filter?: SupplierInboxFilter;
  knownDigest?: string | null;
}): string {
  const search = new URLSearchParams();
  search.set("mode", params.mode);
  if (params.mode === "full" && params.filter) {
    search.set("filter", params.filter);
  }
  if (params.knownDigest) {
    search.set("knownDigest", params.knownDigest);
  }
  return `/api/enquiries/inbox?${search.toString()}`;
}

export function isTerminalInboxPollStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404;
}
