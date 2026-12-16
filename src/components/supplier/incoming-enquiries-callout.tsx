"use client";

import { ArrowRight, Inbox } from "lucide-react";
import Link from "next/link";
import { useSupplierInbox } from "@/components/shell/supplier-inbox-context";
import { buttonVariants } from "@/components/ui/button";

export function IncomingEnquiriesCallout({
  initialCount,
}: {
  initialCount: number;
}) {
  const inbox = useSupplierInbox();
  const count = inbox?.enabled ? inbox.actionableCount : initialCount;

  if (count <= 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-signal-teal/25 bg-surface px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-signal-teal/10 text-signal-teal">
          <Inbox className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="space-y-0.5">
          <p className="text-sm font-medium text-text-primary">
            {count === 1
              ? "1 incoming request or hold awaits your action"
              : `${count} incoming requests and holds await your action`}
          </p>
          <p className="text-xs text-text-secondary">
            Review availability enquiries or accept reservation holds directly
            from your workspace inbox.
          </p>
        </div>
      </div>

      <Link
        href="/enquiries"
        className={buttonVariants({
          variant: "secondary",
          size: "sm",
          className: "shrink-0 self-start sm:self-center",
        })}
      >
        Open inbox
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}
