"use client";

import { useSupplierInbox } from "@/components/shell/supplier-inbox-context";
import {
  type GuestPageInitialState,
  SupplierEnquiryResponseExperience,
} from "@/components/supplier/supplier-enquiry-response-experience";
import type { SupplierEnquiryDetailViewDto } from "@/lib/supplier-inbox";

function mapDetailToInitialState(
  detail: SupplierEnquiryDetailViewDto,
): GuestPageInitialState {
  switch (detail.status) {
    case "active":
      return {
        kind: "active",
        data: {
          status: "active",
          canRespond: true,
          enquiry: detail.enquiry,
        },
      };
    case "already_submitted":
      return {
        kind: "already_submitted",
        data: {
          status: "already_submitted",
          canRespond: false,
          enquiry: {
            reference: detail.enquirySummary.reference,
            requestingBusinessName:
              detail.enquirySummary.requestingBusinessName,
            supplierBusinessName: detail.enquirySummary.supplierBusinessName,
            respondedAt: detail.receipt.respondedAt,
          },
        },
      };
    case "expired":
      return {
        kind: "unavailable",
        reason: "expired",
      };
    case "unavailable":
      return {
        kind: "unavailable",
        reason: detail.reason,
      };
  }
}

export function RegisteredEnquiryWorkspaceClient({
  enquiryId,
  initialDetail,
}: {
  enquiryId: string;
  initialDetail: SupplierEnquiryDetailViewDto;
}) {
  const inbox = useSupplierInbox();
  const initialState = mapDetailToInitialState(initialDetail);
  const initialOpenedAt =
    initialDetail.status === "active" ? initialDetail.openedAt : null;
  const encodedId = encodeURIComponent(enquiryId);

  return (
    <div className="mx-auto max-w-2xl">
      <SupplierEnquiryResponseExperience
        channel="registered_inbox"
        openEndpointUrl={`/api/enquiries/${encodedId}/open`}
        respondEndpointUrl={`/api/enquiries/${encodedId}/respond`}
        initialState={initialState}
        initialOpenedAt={initialOpenedAt}
        backHref="/enquiries"
        backLabel="Back to Incoming Enquiries"
        onSubmitted={() => inbox?.refreshNow({ forceResetDigest: true })}
      />
    </div>
  );
}
