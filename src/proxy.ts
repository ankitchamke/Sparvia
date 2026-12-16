import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

/**
 * Only explicitly public routes bypass mandatory Clerk authentication:
 * - "/" handles its own authenticated/unauthenticated redirect cleanly.
 * - "/sign-in(.*)" serves Clerk authentication flows.
 * - "/guest(.*)" and "/api/guest(.*)" are reserved for future scoped guest-token routes.
 */
const isPublicRoute = createRouteMatcher([
  "/",
  "/sign-in(.*)",
  "/guest(.*)",
  "/api/guest(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) {
    if (
      req.nextUrl.pathname.startsWith("/guest") ||
      req.nextUrl.pathname.startsWith("/api/guest")
    ) {
      const response = NextResponse.next();
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    }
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

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
