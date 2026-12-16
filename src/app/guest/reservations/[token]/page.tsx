import {
  ReservationDecisionExperience,
  type ReservationDecisionInitialState,
} from "@/components/supplier/reservation-decision-experience";
import { GuestTokenError } from "@/server/services/guest-tokens";
import { getGuestReservationPublicView } from "@/server/services/reservations";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function mapTokenCodeToReason(
  code: string,
): Extract<ReservationDecisionInitialState, { kind: "unavailable" }>["reason"] {
  switch (code) {
    case "INVALID_TOKEN_FORMAT":
      return "malformed";
    case "GUEST_RESERVATION_LINK_UNAVAILABLE":
      return "not_found";
    case "GUEST_LINK_REVOKED":
      return "revoked";
    case "GUEST_RESERVATION_EXPIRED":
      return "expired";
    case "INCIDENT_NOT_ACTIVE_FOR_RESERVATION":
      return "incident_closed";
    case "RESERVATION_CANCELLED":
      return "reservation_cancelled";
    default:
      return "temporary_error";
  }
}

export default async function GuestReservationDecisionPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let initialState: ReservationDecisionInitialState;

  try {
    const view = await getGuestReservationPublicView(token);
    if (view.status === "already_decided") {
      initialState = {
        kind: "already_decided",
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
        reason: mapTokenCodeToReason(error.code),
      };
    } else {
      initialState = {
        kind: "unavailable",
        reason: "temporary_error",
      };
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <ReservationDecisionExperience
        channel="guest_link"
        decisionEndpointUrl={`/api/guest/${encodeURIComponent(token)}/decision`}
        initialState={initialState}
      />
    </div>
  );
}
