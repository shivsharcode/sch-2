import { NextResponse } from "next/server";
import { deleteAccount } from "@/lib/db";
import { clearSession, getSession, verifyCsrf } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { session, isNew } = await getSession();
  if (isNew) {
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

  await deleteAccount(session.uid);
  await clearSession();

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
