"use client";

import type { GuestUnavailableReason } from "@/components/guest/guest-status-screen";
import {
  type GuestPageInitialState,
  SupplierEnquiryResponseExperience,
} from "@/components/supplier/supplier-enquiry-response-experience";
import type { GuestEnquiryPublicResponse } from "@/lib/guest-responses";

export type { GuestPageInitialState };

export interface GuestEnquiryExperienceProps {
  token: string;
  initialState: GuestPageInitialState;
}

export type { GuestUnavailableReason, GuestEnquiryPublicResponse };

export function GuestEnquiryExperience({
  token,
  initialState,
}: GuestEnquiryExperienceProps) {
  const encodedToken = encodeURIComponent(token);

  return (
    <SupplierEnquiryResponseExperience
      channel="guest_link"
      openEndpointUrl={`/api/guest/${encodedToken}/open`}
      respondEndpointUrl={`/api/guest/${encodedToken}/respond`}
      initialState={initialState}
    />
  );
}
