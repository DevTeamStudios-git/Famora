import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { env } from "@/lib/env";
import { contentPolicies } from "@/lib/csp";

/** Every page answers with a policy of its own; Next.js puts its nonce on the page's scripts. */
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return route(request);
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const { enforced, reportOnly } = contentPolicies(nonce, {
    supabase: env.NEXT_PUBLIC_SUPABASE_URL,
    tempo: process.env.NEXT_PUBLIC_TEMPO_URL ?? "https://agenda-kappa.vercel.app", // as in tempo-agenda-embed.tsx
    development: process.env.NODE_ENV === "development",
  });
  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", enforced);
  const response = await route(request);
  response.headers.set("Content-Security-Policy", enforced);
  response.headers.set("Content-Security-Policy-Report-Only", reportOnly);
  return response;
}

/**
 * Request proxy: refreshes the Auth session and performs coarse-grained
 * route protection. Fine-grained authorization (whitelist check, family
 * membership, roles) is enforced server-side in layouts/pages and server
 * actions — middleware is never the sole gate.
 */
async function route(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return response;
  }
  // Native API routes validate bearer tokens themselves and return JSON 401s.
  if (request.nextUrl.pathname.startsWith("/api/mobile")) return response;
  // Called by the database's timer, which proves itself with a secret.
  if (request.nextUrl.pathname === "/api/jobs/push") return response;

  // When the callback URL isn't in Supabase's redirect allow list, Supabase
  // sends the sign-in code to the Site URL ("/", which then becomes /login)
  // instead. Hand that code to the callback so sign-in still completes.
  // (Only these two pages: /games/join?code=… is a game code.)
  const stray = request.nextUrl;
  if ((stray.pathname === "/" || stray.pathname === "/login") && stray.searchParams.has("code")) {
    const url = stray.clone();
    url.pathname = "/auth/callback";
    url.search = "";
    url.searchParams.set("code", stray.searchParams.get("code")!);
    const next = stray.searchParams.get("next");
    if (next) url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data,
  } = await supabase.auth.getClaims();
  const user = data?.claims;

  const pathname = request.nextUrl.pathname;
  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/auth");
  const isPublicRoute =
    pathname.startsWith("/setup") ||
    pathname.startsWith("/access-denied") ||
    pathname.startsWith("/download");

  if (!user && !isPublicRoute && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Come back to the requested page (e.g. a game join link) after sign-in.
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "?start=1";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js$|manifest\\.webmanifest$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
