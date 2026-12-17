import { NextResponse, type NextRequest } from "next/server";
import { TOUR_COOKIE } from "@/lib/i18n";

/** Turu görmüş ziyaretçi ana sayfa yerine doğrudan çalışma alanına gider. `/?tour=1` turu yeniden açar. */
export function proxy(req: NextRequest) {
  if (req.cookies.get(TOUR_COOKIE)?.value === "done" && !req.nextUrl.searchParams.has("tour")) {
    return NextResponse.redirect(new URL("/app", req.url));
  }
}

export const config = { matcher: "/" };
