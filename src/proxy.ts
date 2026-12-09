import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { PLAYER_COOKIE, PLAYER_COOKIE_MAX_AGE } from "@/lib/player-cookie";

/**
 * Issues the anonymous player id before any route renders. The cookie is an
 * opaque UUID, HttpOnly, and carries no personal data; it exists so streaks
 * can live on the server and so daily active players can be counted.
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  if (!request.cookies.get(PLAYER_COOKIE)?.value) {
    response.cookies.set({
      name: PLAYER_COOKIE,
      value: crypto.randomUUID(),
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PLAYER_COOKIE_MAX_AGE,
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
