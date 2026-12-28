import { NextResponse } from "next/server";
import { runAccountSync } from "@/lib/calendar-sync";
import { getAccount } from "@/lib/db";
import { getSession, verifyCsrf } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const { session, isNew } = await getSession();
  if (isNew || !session.uid) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
  }

  let body: { csrf?: string } = {};
  try {
    body = (await request.json()) as { csrf?: string };
  } catch {
    // Allow empty JSON body when X-CSRF-Token header is provided.
  }

  const csrfToken = request.headers.get("x-csrf-token") ?? body.csrf;
  if (!verifyCsrf(session.csrf, csrfToken)) {
    return NextResponse.json({ error: "CSRF validation failed." }, { status: 403 });
  }

  const account = await getAccount(session.uid);
  if (!account || !account.token) {
    return NextResponse.json({ error: "Google Calendar not connected." }, { status: 403 });
  }

  const origin = new URL(request.url).origin;
  const result = await runAccountSync(account.id, origin);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
