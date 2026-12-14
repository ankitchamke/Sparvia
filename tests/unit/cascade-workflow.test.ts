import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canAcknowledgeEnquiryShared,
  canIssueOrReplaceEnquiryLink,
  computeWave1Deadlines,
  deriveWorkspaceCascadeActions,
  DispatchWave1InputSchema,
  evaluateWaveCountdown,
  inferWaveTimingMode,
} from "@/lib/cascade";
import { generateGuestToken } from "@/server/auth/guest-tokens";
import {
  buildGuestEnquiryLink,
  resolveTrustedAppOrigin,
  TrustedOriginError,
} from "@/server/auth/request-origin";
import { GUEST_TOKEN_SECURITY_HEADERS } from "@/server/services/guest-tokens";

const mockHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  persistIncidentDiscoverySnapshot: vi.fn(),
  initiateWaveOne: vi.fn(),
  issueEnquiryGuestToken: vi.fn(),
  acknowledgeEnquiryShared: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockHarness.requireAuthenticatedUserId,
}));
vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockHarness.requireAuthorisedContext,
}));
vi.mock("@/server/services/cascade", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/cascade")>();
  return {
    ...actual,
    persistIncidentDiscoverySnapshot:
      mockHarness.persistIncidentDiscoverySnapshot,
    initiateWaveOne: mockHarness.initiateWaveOne,
    acknowledgeEnquiryShared: mockHarness.acknowledgeEnquiryShared,
  };
});
vi.mock("@/server/services/guest-tokens", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/guest-tokens")>();
  return {
    ...actual,
    issueEnquiryGuestToken: mockHarness.issueEnquiryGuestToken,
  };
});

import { POST as linkPost } from "@/app/api/enquiries/[id]/link/route";
import { POST as sharePost } from "@/app/api/enquiries/[id]/share/route";
import { POST as discoverPost } from "@/app/api/incidents/[id]/discover/route";
import { POST as dispatchPost } from "@/app/api/incidents/[id]/dispatch/route";

describe("Cascade timing, countdown, and workspace action logic", () => {
  const startedAt = new Date("2026-12-10T10:00:00.000Z");

  it("computes standard normal and critical Wave 1 deadlines separately from 60-minute enquiry expiry", () => {
    const normal = computeWave1Deadlines({
      urgency: "normal",
      timingMode: "standard",
      startedAt,
    });
    expect(normal.wave1WindowMs).toBe(15 * 60 * 1000);
    expect(normal.enquiryWindowMs).toBe(60 * 60 * 1000);
    expect(normal.responseDeadline.toISOString()).toBe(
      "2026-12-10T10:15:00.000Z",
    );
    expect(normal.enquiryExpiresAt.toISOString()).toBe(
      "2026-12-10T11:00:00.000Z",
    );

    const critical = computeWave1Deadlines({
      urgency: "critical",
      timingMode: "standard",
      startedAt,
    });
    expect(critical.wave1WindowMs).toBe(5 * 60 * 1000);
    expect(critical.responseDeadline.toISOString()).toBe(
      "2026-12-10T10:05:00.000Z",
    );
    expect(critical.enquiryExpiresAt.toISOString()).toBe(
      "2026-12-10T11:00:00.000Z",
    );
  });

  it("computes accelerated demo deadlines (20s Wave 1, 3m enquiry) and rejects client-supplied durations", () => {
    const demoCritical = computeWave1Deadlines({
      urgency: "critical",
      timingMode: "accelerated_demo",
      startedAt,
    });
    expect(demoCritical.wave1WindowMs).toBe(20 * 1000);
    expect(demoCritical.enquiryWindowMs).toBe(3 * 60 * 1000);
    expect(demoCritical.responseDeadline.toISOString()).toBe(
      "2026-12-10T10:00:20.000Z",
    );
    expect(demoCritical.enquiryExpiresAt.toISOString()).toBe(
      "2026-12-10T10:03:00.000Z",
    );

    expect(DispatchWave1InputSchema.parse({})).toEqual({
      timingMode: "standard",
    });
    expect(
      DispatchWave1InputSchema.safeParse({
        timingMode: "standard",
        wave1WindowMs: 1000,
      }).success,
    ).toBe(false);
  });

  it("evaluates persisted server deadlines deterministically before, at, and after expiry", () => {
    const deadline = new Date("2026-12-10T10:05:00.000Z");

    const before = evaluateWaveCountdown({
      responseDeadline: deadline,
      now: new Date("2026-12-10T10:03:45.000Z"),
    });
    expect(before).toEqual({
      isExpired: false,
      remainingMs: 75_000,
      elapsedSinceExpiryMs: 0,
      formattedRemaining: "01:15",
      formattedElapsedSinceExpiry: "00:00",
    });

    const atDeadline = evaluateWaveCountdown({
      responseDeadline: deadline,
      now: deadline,
    });
    expect(atDeadline.isExpired).toBe(true);
    expect(atDeadline.formattedRemaining).toBe("00:00");
    expect(atDeadline.formattedElapsedSinceExpiry).toBe("00:00");

    const after = evaluateWaveCountdown({
      responseDeadline: deadline,
      now: new Date("2026-12-10T10:06:12.000Z"),
    });
    expect(after).toEqual({
      isExpired: true,
      remainingMs: 0,
      elapsedSinceExpiryMs: 72_000,
      formattedRemaining: "00:00",
      formattedElapsedSinceExpiry: "01:12",
    });
  });

  it("derives snapshot lifecycle and Wave 1 action eligibility accurately across states", () => {
    expect(
      deriveWorkspaceCascadeActions({
        incidentStatus: "open",
        hasWave1: false,
        hasPersistedDiscovery: false,
        wave1CandidateCount: 0,
        totalCandidateCount: 0,
        staleWave1Candidates: false,
      }),
    ).toEqual({
      canDiscover: true,
      canRefreshDiscovery: false,
      canInitiateWave1: false,
      hasCoverageGap: false,
    });

    expect(
      deriveWorkspaceCascadeActions({
        incidentStatus: "open",
        hasWave1: false,
        hasPersistedDiscovery: true,
        wave1CandidateCount: 0,
        totalCandidateCount: 0,
        staleWave1Candidates: false,
      }),
    ).toEqual({
      canDiscover: false,
      canRefreshDiscovery: true,
      canInitiateWave1: false,
      hasCoverageGap: true,
    });

    expect(
      deriveWorkspaceCascadeActions({
        incidentStatus: "open",
        hasWave1: false,
        hasPersistedDiscovery: true,
        wave1CandidateCount: 2,
        totalCandidateCount: 4,
        staleWave1Candidates: false,
      }),
    ).toEqual({
      canDiscover: false,
      canRefreshDiscovery: true,
      canInitiateWave1: true,
      hasCoverageGap: false,
    });

    expect(
      deriveWorkspaceCascadeActions({
        incidentStatus: "open",
        hasWave1: false,
        hasPersistedDiscovery: true,
        wave1CandidateCount: 2,
        totalCandidateCount: 4,
        staleWave1Candidates: true,
      }),
    ).toEqual({
      canDiscover: false,
      canRefreshDiscovery: true,
      canInitiateWave1: false,
      hasCoverageGap: false,
    });

    expect(
      deriveWorkspaceCascadeActions({
        incidentStatus: "sourcing",
        hasWave1: true,
        hasPersistedDiscovery: true,
        wave1CandidateCount: 2,
        totalCandidateCount: 4,
        staleWave1Candidates: false,
      }),
    ).toEqual({
      canDiscover: false,
      canRefreshDiscovery: false,
      canInitiateWave1: false,
      hasCoverageGap: false,
    });
  });

  it("enforces manual sharing and link replacement eligibility rules", () => {
    const now = new Date("2026-12-10T10:10:00.000Z");
    const expiresAt = new Date("2026-12-10T11:00:00.000Z");

    expect(
      canAcknowledgeEnquiryShared({
        enquiryStatus: "prepared",
        sharedAt: null,
        hasActiveGuestToken: false,
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(false);

    expect(
      canAcknowledgeEnquiryShared({
        enquiryStatus: "prepared",
        sharedAt: null,
        hasActiveGuestToken: true,
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(true);

    expect(
      canAcknowledgeEnquiryShared({
        enquiryStatus: "awaiting_response",
        sharedAt: now,
        hasActiveGuestToken: true,
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(false);

    expect(
      canIssueOrReplaceEnquiryLink({
        incidentStatus: "sourcing",
        enquiryStatus: "prepared",
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(true);

    expect(
      canIssueOrReplaceEnquiryLink({
        incidentStatus: "sourcing",
        enquiryStatus: "responded",
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(false);

    expect(
      canIssueOrReplaceEnquiryLink({
        incidentStatus: "resolved",
        enquiryStatus: "awaiting_response",
        enquiryExpiresAt: expiresAt,
        now,
      }),
    ).toBe(false);

    expect(
      inferWaveTimingMode({
        startedAt,
        responseDeadline: new Date(startedAt.getTime() + 20_000),
      }),
    ).toBe("accelerated_demo");
    expect(
      inferWaveTimingMode({
        startedAt,
        responseDeadline: new Date(startedAt.getTime() + 300_000),
      }),
    ).toBe("standard");
  });
});

describe("Trusted application origin and route security boundaries", () => {
  const sampleIncidentId = "11111111-1111-4111-8111-111111111111";
  const sampleEnquiryId = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    vi.clearAllMocks();
    mockHarness.requireAuthenticatedUserId.mockResolvedValue("user_ops_1");
    mockHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "user_ops_1",
      workspaceId: "33333333-3333-4333-8333-333333333333",
      workspaceName: "Demo",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_ops_1",
      businessId: "44444444-4444-4444-8444-444444444444",
      businessName: "Vidarbha Precision Engineering",
      businessType: "manufacturer",
      membershipId: "55555555-5555-4555-8555-555555555555",
      role: "operator",
    });
  });

  it("ignores spoofed Host / X-Forwarded-Host headers when NEXT_PUBLIC_APP_URL is configured", () => {
    const request = new Request("http://internal.local/api/enquiries/1/link", {
      method: "POST",
      headers: {
        host: "evil.example",
        "x-forwarded-host": "attacker.example",
      },
    });
    const rawToken = generateGuestToken();
    const { guestPath, guestUrl } = buildGuestEnquiryLink({
      request,
      rawToken,
      env: { NEXT_PUBLIC_APP_URL: "https://sparvia.example.com/operations" },
    });

    expect(guestPath).toBe(`/guest/${rawToken}`);
    expect(guestUrl).toBe(`https://sparvia.example.com/guest/${rawToken}`);
  });

  it("allows unproxied localhost fallback when NEXT_PUBLIC_APP_URL is unset and fails closed on proxy headers or non-loopback hosts", () => {
    const localReq = new Request("http://localhost:3000/api/enquiries/1/link", {
      method: "POST",
      headers: { host: "localhost:3000" },
    });
    expect(resolveTrustedAppOrigin(localReq, {})).toBe("http://localhost:3000");

    const proxiedReq = new Request(
      "http://localhost:3000/api/enquiries/1/link",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "x-forwarded-host": "evil.example",
        },
      },
    );
    expect(() => resolveTrustedAppOrigin(proxiedReq, {})).toThrow(
      TrustedOriginError,
    );

    const untrustedReq = new Request(
      "https://spoofed.example/api/enquiries/1/link",
      { method: "POST" },
    );
    expect(() => resolveTrustedAppOrigin(untrustedReq, {})).toThrow(
      TrustedOriginError,
    );
  });

  it("rejects cross-site and cross-origin mutations on discover, dispatch, link, and share routes", async () => {
    const crossSiteReq = new Request(
      `http://localhost:3000/api/incidents/${sampleIncidentId}/discover`,
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
      },
    );

    const discoverRes = await discoverPost(crossSiteReq, {
      params: Promise.resolve({ id: sampleIncidentId }),
    });
    expect(discoverRes.status).toBe(403);
    expect(mockHarness.requireAuthenticatedUserId).not.toHaveBeenCalled();

    const crossOriginShare = new Request(
      `http://localhost:3000/api/enquiries/${sampleEnquiryId}/share`,
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example",
        },
      },
    );
    const shareRes = await sharePost(crossOriginShare, {
      params: Promise.resolve({ id: sampleEnquiryId }),
    });
    expect(shareRes.status).toBe(403);
    expect(mockHarness.acknowledgeEnquiryShared).not.toHaveBeenCalled();
  });

  it("rejects arbitrary client-supplied deadlines on Wave 1 dispatch and sets no-store + security headers on link generation", async () => {
    const badDispatchReq = new Request(
      `http://localhost:3000/api/incidents/${sampleIncidentId}/dispatch`,
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          timingMode: "standard",
          wave1WindowMs: 5000,
        }),
      },
    );
    const badDispatchRes = await dispatchPost(badDispatchReq, {
      params: Promise.resolve({ id: sampleIncidentId }),
    });
    expect(badDispatchRes.status).toBe(400);
    expect(mockHarness.initiateWaveOne).not.toHaveBeenCalled();

    const rawToken = generateGuestToken();
    mockHarness.issueEnquiryGuestToken.mockResolvedValue({
      token: rawToken,
      tokenId: "66666666-6666-4666-8666-666666666666",
      enquiryId: sampleEnquiryId,
      incidentId: sampleIncidentId,
      supplierBusinessId: "77777777-7777-4777-8777-777777777777",
      expiresAt: new Date("2026-12-10T11:00:00.000Z"),
      isReplacement: false,
      revokedPreviousCount: 0,
    });

    const linkReq = new Request(
      `http://localhost:3000/api/enquiries/${sampleEnquiryId}/link`,
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      },
    );
    const linkRes = await linkPost(linkReq, {
      params: Promise.resolve({ id: sampleEnquiryId }),
    });
    expect(linkRes.status).toBe(201);
    expect(linkRes.headers.get("Cache-Control")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["Cache-Control"],
    );
    expect(linkRes.headers.get("X-Robots-Tag")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["X-Robots-Tag"],
    );
    expect(linkRes.headers.get("Referrer-Policy")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["Referrer-Policy"],
    );

    const payload = (await linkRes.json()) as Record<string, unknown>;
    expect(payload.guestPath).toBe(`/guest/${rawToken}`);
    expect(payload.tokenHash).toBeUndefined();
    expect(payload.token).toBeUndefined();
  });
});
