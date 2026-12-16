import { expect, test } from "@playwright/test";

test.describe("Phase 05-01 application shell route boundaries and auth regression", () => {
  const protectedRoutes = [
    "/operations",
    "/incidents",
    "/incidents/new",
    "/incidents/00000000-0000-0000-0000-000000000000",
    "/enquiries",
    "/enquiries/00000000-0000-0000-0000-000000000000",
    "/network",
    "/network/00000000-0000-0000-0000-000000000000",
    "/evidence",
    "/demo",
  ];

  for (const route of protectedRoutes) {
    test(`unauthenticated ${route} redirects to /sign-in without exposing workspace shell`, async ({
      page,
    }) => {
      await page.goto(route);
      await expect(page).toHaveURL(/\/sign-in/);
      await expect(
        page.locator('aside[aria-label="Primary workspace navigation"]'),
      ).toHaveCount(0);
    });
  }

  test("unauthenticated POST /api/incidents returns 401", async ({ request }) => {
    const response = await request.post("/api/incidents", {
      data: {},
    });
    expect(response.status()).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Authentication required",
      code: "UNAUTHENTICATED",
    });
  });

  test("sign-in screen renders cleanly with zero console errors across required viewports", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
      { width: 1366, height: 768 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto("/sign-in");
      await expect(
        page.getByRole("heading", { name: "Operator Sign In" }),
      ).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("mobile Chromium emulation produces zero hydration warnings or console errors", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    const hydrationWarnings: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      const text = msg.text();
      if (/hydrat/i.test(text)) {
        hydrationWarnings.push(text);
      }
      if (msg.type() === "error") {
        consoleErrors.push(text);
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/sign-in");
    await expect(
      page.getByRole("heading", { name: "Operator Sign In" }),
    ).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    expect(hydrationWarnings).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    await context.close();
  });
});
