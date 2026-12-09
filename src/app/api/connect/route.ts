import { NextResponse } from "next/server";
import { getAccount } from "@/lib/db";
import { buildAuthorizationUrl, getGoogleOAuthConfig } from "@/lib/google";
import { getSession, saveSession, verifyCsrf } from "@/lib/session";

export const dynamic = "force-dynamic";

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
  if (!account) {
    return NextResponse.json({ error: "Account not found." }, { status: 403 });
  }

  if (account.token) {
    return NextResponse.json({ alreadyConnected: true });
  }

  const origin = new URL(request.url).origin;
  const config = getGoogleOAuthConfig(origin);
  const { url, state, codeVerifier } = buildAuthorizationUrl(config);

  await saveSession({
    ...session,
    oauthState: state,
    codeVerifier,
    error: undefined,
  });

  return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
}
