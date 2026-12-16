import { NextRequest, type NextFetchEvent } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockClerkInner = vi.fn();
const mockAuthProtect = vi.fn();
const mockAuth = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  createRouteMatcher: (patterns: string[]) => {
    const regexes = patterns.map((p) => new RegExp(`^${p}$`));
    return (req: NextRequest) => regexes.some((rx) => rx.test(req.nextUrl.pathname));
  },
  clerkMiddleware: (
    handler: (
      auth: (() => Promise<{ userId: string | null }>) & { protect: typeof mockAuthProtect },
      req: NextRequest,
      event: NextFetchEvent,
    ) => unknown,
  ) => {
    return async (req: NextRequest, event: NextFetchEvent) => {
      mockClerkInner(req.nextUrl.pathname);
      const authFn = Object.assign(() => mockAuth(), { protect: mockAuthProtect });
      return handler(authFn, req, event);
    };
  },
}));

const dummyEvent = {} as NextFetchEvent;

describe("proxy routing & guest security isolation", () => {
  beforeEach(() => {
    mockClerkInner.mockReset();
    mockAuthProtect.mockReset();
    mockAuth.mockReset();
  });

  it.each([
    "/guest/test-token-123",
    "/guest/reservations/test-token-123",
    "/api/guest/test-token-123",
    "/api/guest/test-token-123/respond",
    "/api/guest/reservations/test-token-123",
  ])("bypasses Clerk middleware entirely for scoped guest route %s", async (pathname) => {
    const { default: proxy } = await import("@/proxy");
    const req = new NextRequest(`https://sparvia.vercel.app${pathname}`);
    const res = await proxy(req, dummyEvent);

    expect(mockClerkInner).not.toHaveBeenCalled();
    expect(mockAuthProtect).not.toHaveBeenCalled();
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
    expect(res?.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res?.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("does not treat similarly prefixed paths like /guestbook as guest routes", async () => {
    const { default: proxy } = await import("@/proxy");
    const req = new NextRequest("https://sparvia.vercel.app/guestbook");
    await proxy(req, dummyEvent);

    expect(mockClerkInner).toHaveBeenCalledWith("/guestbook");
    expect(mockAuthProtect).toHaveBeenCalledTimes(1);
  });

  it("still enforces Clerk 401 on unauthenticated non-guest /api/* routes", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const { default: proxy } = await import("@/proxy");
    const req = new NextRequest("https://sparvia.vercel.app/api/evidence");
    const res = await proxy(req, dummyEvent);

    expect(mockClerkInner).toHaveBeenCalledWith("/api/evidence");
    expect(res?.status).toBe(401);
  });

  it("allows /, /demo-preview, and /sign-in through Clerk public check without protect()", async () => {
    const { default: proxy } = await import("@/proxy");
    await proxy(new NextRequest("https://sparvia.vercel.app/"), dummyEvent);
    await proxy(
      new NextRequest("https://sparvia.vercel.app/demo-preview"),
      dummyEvent,
    );
    await proxy(new NextRequest("https://sparvia.vercel.app/sign-in"), dummyEvent);

    expect(mockClerkInner).toHaveBeenCalledTimes(3);
    expect(mockAuthProtect).not.toHaveBeenCalled();
  });

  it("keeps /demo, /demo-preview/extra, and /api/demo/* strictly protected", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const { default: proxy } = await import("@/proxy");

    await proxy(new NextRequest("https://sparvia.vercel.app/demo"), dummyEvent);
    await proxy(
      new NextRequest("https://sparvia.vercel.app/demo-preview/extra"),
      dummyEvent,
    );
    expect(mockAuthProtect).toHaveBeenCalledTimes(2);

    const apiRes = await proxy(
      new NextRequest("https://sparvia.vercel.app/api/demo/start"),
      dummyEvent,
    );
    expect(apiRes?.status).toBe(401);
  });
});
