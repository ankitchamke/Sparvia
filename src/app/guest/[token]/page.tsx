import {
  GuestEnquiryExperience,
  type GuestPageInitialState,
} from "@/components/guest/guest-enquiry-experience";
import type { GuestUnavailableReason } from "@/components/guest/guest-status-screen";
import { GuestTokenError } from "@/server/services/guest-tokens";
import { getGuestEnquiryPublicView } from "@/server/services/guest-responses";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function mapTokenErrorToGuestReason(code: string): GuestUnavailableReason {
  switch (code) {
    case "INVALID_TOKEN_FORMAT":
      return "malformed";
    case "GUEST_LINK_UNAVAILABLE":
      return "not_found";
    case "GUEST_LINK_REVOKED":
      return "revoked";
    case "GUEST_LINK_EXPIRED":
    case "ENQUIRY_EXPIRED":
      return "expired";
    case "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY":
      return "incident_closed";
    case "ENQUIRY_CANCELLED":
      return "enquiry_cancelled";
    default:
      return "temporary_error";
  }
}

export default async function GuestEnquiryPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let initialState: GuestPageInitialState;

  try {
    const view = await getGuestEnquiryPublicView(token);
    if (view.status === "already_submitted") {
      initialState = {
        kind: "already_submitted",
        data: view,
      };
    } else {
      initialState = {
        kind: "active",
        data: view,
      };
    }
  } catch (error) {
    if (error instanceof GuestTokenError) {
      initialState = {
        kind: "unavailable",
        reason: mapTokenErrorToGuestReason(error.code),
      };
    } else {
      initialState = {
        kind: "unavailable",
        reason: "temporary_error",
      };
    }
  }

  return <GuestEnquiryExperience token={token} initialState={initialState} />;
}
