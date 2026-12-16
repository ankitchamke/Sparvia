import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

/**
 * Only explicitly public routes bypass mandatory Clerk authentication:
 * - "/" serves the public Precision Operations landing page.
 * - "/demo-preview" serves the static read-only guided walkthrough.
 * - "/sign-in(.*)" serves Clerk authentication flows.
 * - "/guest/*" and "/api/guest/*" bypass clerkMiddleware entirely before
 *   Clerk executes dev-browser handshakes or redirects carrying path tokens.
 *
 * "/demo" and "/api/demo/*" remain strictly protected.
 */
const isPublicRoute = createRouteMatcher([
  "/",
  "/demo-preview",
  "/sign-in(.*)",
]);

function isScopedGuestPath(pathname: string): boolean {
  return (
    pathname === "/guest" ||
    pathname.startsWith("/guest/") ||
    pathname === "/api/guest" ||
    pathname.startsWith("/api/guest/")
  );
}

const clerkProxy = clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) {
    return;
  }

  if (req.nextUrl.pathname.startsWith("/api/")) {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required", code: "UNAUTHENTICATED" },
        { status: 401 },
      );
    }
    return;
  }

  await auth.protect();
});

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (isScopedGuestPath(req.nextUrl.pathname)) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }

  return clerkProxy(req, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
