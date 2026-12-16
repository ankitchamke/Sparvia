import { expect, test } from "@playwright/test";

test.describe("Phase 04 authentication foundation", () => {
  test("unauthenticated root redirects to /sign-in", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("unauthenticated /operations is protected", async ({ page }) => {
    await page.goto("/operations");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("unauthenticated protected API request returns 401", async ({
    request,
  }) => {
    for (const endpoint of [
      "/api/demo/initialise",
      "/api/demo/start",
      "/api/demo/reset",
      "/api/demo/supplier-membership",
    ]) {
      const response = await request.post(endpoint, {
        data: {},
      });
      expect(response.status()).toBe(401);
      await expect(response.json()).resolves.toEqual({
        error: "Authentication required",
        code: "UNAUTHENTICATED",
      });
    }
  });

  test("unauthenticated Phase 06-03 cascade, link, and share API endpoints return 401", async ({
    request,
  }) => {
    const sampleId = "11111111-1111-4111-8111-111111111111";
    const protectedEndpoints = [
      `/api/incidents/${sampleId}/discover`,
      `/api/incidents/${sampleId}/dispatch`,
      `/api/incidents/${sampleId}/evaluate`,
      `/api/enquiries/${sampleId}/link`,
      `/api/enquiries/${sampleId}/share`,
      `/api/enquiries/${sampleId}/open`,
      `/api/enquiries/${sampleId}/respond`,
      `/api/offers/${sampleId}/review`,
      `/api/incidents/${sampleId}/reservations`,
      `/api/reservations/${sampleId}/link`,
      `/api/reservations/${sampleId}/decision`,
      `/api/reservations/${sampleId}/cancel`,
      `/api/reservations/${sampleId}/fulfilment`,
      `/api/incidents/${sampleId}/resolve`,
      `/api/incidents/${sampleId}/cancel`,
    ];

    for (const endpoint of protectedEndpoints) {
      const response = await request.post(endpoint, { data: {} });
      expect(response.status()).toBe(401);
      await expect(response.json()).resolves.toEqual({
        error: "Authentication required",
        code: "UNAUTHENTICATED",
      });
    }

    for (const getEndpoint of ["/api/enquiries/inbox", "/api/evidence"]) {
      const getResponse = await request.get(getEndpoint);
      expect(getResponse.status()).toBe(401);
      await expect(getResponse.json()).resolves.toEqual({
        error: "Authentication required",
        code: "UNAUTHENTICATED",
      });
    }
  });

  test("unauthenticated registered reservation detail page redirects to /sign-in", async ({
    page,
  }) => {
    await page.goto(
      "/enquiries/reservations/11111111-1111-4111-8111-111111111111",
    );
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("sign-in page renders Sparvia brand and authentication region", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await expect(page.getByText("Find the part. Restart the line.").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Operator Sign In" }),
    ).toBeVisible();
    await expect(
      page.getByText(/secure supplier-confirmed replacement parts/i),
    ).toBeAttached();

    // Either Clerk has loaded the sign-in form or the accessible skeleton/recovery slot is rendered
    const clerkFormOrSlot = page.locator(
      '[aria-label="Loading authentication form"], .cl-rootBox, [role="alert"]',
    );
    await expect(clerkFormOrSlot.first()).toBeVisible();
  });

  test("sign-in layout has no horizontal overflow across desktop, tablet, and mobile viewports", async ({
    page,
  }) => {
    const viewports = [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 320, height: 568 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto("/sign-in");
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }
  });
});
