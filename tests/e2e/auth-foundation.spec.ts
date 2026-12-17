import { expect, test } from "@playwright/test";

test.describe("Phase 04 authentication foundation & public judge entry", () => {
  test("unauthenticated root renders public landing page and navigates to demo-preview and sign-in", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.stack ?? err.message));
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", {
        name: "Find the part. Restart the line.",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("No ERP. No inventory uploads."),
    ).toBeVisible();

    await page.getByRole("link", { name: /Explore Demo/i }).first().click();
    await expect(page).toHaveURL(/\/demo-preview$/);
    await expect(
      page.getByText("Experience Sparvia in 6 interactive steps"),
    ).toBeVisible();
    await expect(page.getByText("Step 1 / 6")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Production stopped" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Step 1: Stoppage \(current step\)/i }),
    ).toHaveAttribute("aria-current", "step");

    // Step through all 6 stages using contextual primary actions and interactive controls
    await page.getByRole("button", { name: /Find suppliers/i }).click();
    await expect(
      page.getByRole("heading", { name: "Progressive Confirmation Cascade" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Simulate Wave 2 expansion/i })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { name: "Central India Packaging Works" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: /Request stock confirmation/i })
      .click();
    await expect(
      page.getByRole("heading", { name: "Paper-based supplier participation" }),
    ).toBeVisible();
    const stockCheckbox = page.getByRole("button", {
      name: /I have physically checked that 1 unit is available/i,
    });
    await expect(stockCheckbox).toHaveAttribute("aria-pressed", "true");
    await stockCheckbox.click();
    await expect(stockCheckbox).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: /Compare offers/i }).click();
    await expect(
      page.getByRole("heading", { name: "Downtime-aware decision" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Select recovery option/i }).click();
    await expect(
      page.getByRole("heading", {
        name: "Trusted fulfilment and restoration",
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Complete recovery/i }).click();
    await expect(
      page.getByRole("heading", { name: "Historical Evidence Memory" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Recovery complete · Historical Evidence Memory updated/i),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Open Workspace/i }),
    ).toBeVisible();

    // Verify backward, direct-stage keyboard, and restart navigation
    await page.getByRole("button", { name: /Previous/i }).click();
    await expect(
      page.getByRole("heading", {
        name: "Trusted fulfilment and restoration",
      }),
    ).toBeVisible();
    const step2Btn = page.getByRole("button", {
      name: /Step 2: Cascade \(completed\)/i,
    });
    await step2Btn.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Progressive Confirmation Cascade" }),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Restart$/i }).click();
    await expect(
      page.getByRole("heading", { name: "Production stopped" }),
    ).toBeVisible();
    await expect(page.getByText("Step 1 / 6")).toBeVisible();

    await page.getByRole("link", { name: /Sign In/i }).first().click();
    await expect(page).toHaveURL(/\/sign-in/);
    expect(pageErrors).toEqual([]);
  });

  test("public landing and /demo-preview have no horizontal overflow or console errors across required viewports", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);

      for (const path of ["/", "/demo-preview"]) {
        await page.goto(path);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
      }

      // Ensure primary action on /demo-preview is visible within initial viewport
      const primaryCta = page.getByRole("button", { name: /Find suppliers/i });
      await expect(primaryCta).toBeVisible();
      const box = await primaryCta.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("unauthenticated /operations, /incidents, and /demo are protected", async ({
    page,
  }) => {
    for (const protectedPath of ["/operations", "/incidents", "/demo"]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/sign-in/);
    }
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
