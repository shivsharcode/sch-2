import { NextResponse } from "next/server";
import { encryptField } from "@/lib/crypto";
import { createAccount, getAccount } from "@/lib/db";
import { verifyPortalCredentials } from "@/lib/portal";
import { generateToken, getSession, saveSession, verifyCsrf } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const { session, isNew } = await getSession();
  if (isNew) {
    return NextResponse.json({ error: "Invalid session." }, { status: 403 });
  }

  let body: { email?: string; password?: string; consent?: string; csrf?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const csrfToken = request.headers.get("x-csrf-token") ?? body.csrf;
  if (!verifyCsrf(session.csrf, csrfToken)) {
    return NextResponse.json({ error: "CSRF validation failed." }, { status: 403 });
  }

  if (session.uid && (await getAccount(session.uid))) {
    return NextResponse.json({ ok: true, alreadyLoggedIn: true });
  }

  const email = (body.email ?? "").trim();
  const password = body.password ?? "";
  const consent = body.consent;

  if (!email || !password || consent !== "yes") {
    return NextResponse.json(
      { error: "Email, password, and consent are required." },
      { status: 400 }
    );
  }

  try {
    const { sid } = await verifyPortalCredentials(email, password);
    const uid = generateToken(32);

    await createAccount({
      id: uid,
      email: encryptField(email),
      password: encryptField(password),
      sid,
      status: "Connect to IIM Amritsar's Google Calendar",
    });

    const nextCsrf = generateToken(32);
    await saveSession({ uid, csrf: nextCsrf });

    return NextResponse.json(
      { ok: true, sid, csrf: nextCsrf },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        error:
          "Scheduler login or extraction failed. Check credentials or portal availability. Verification challenges require manual access.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
}
