import { NextResponse } from "next/server";
import { constantTimeEqual, encryptField } from "@/lib/crypto";
import { getAccount, updateAccount } from "@/lib/db";
import { exchangeCodeForTokens, getGoogleOAuthConfig } from "@/lib/google";
import { getSession, saveSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const { session } = await getSession();

  const expectedState = session.oauthState;
  const codeVerifier = session.codeVerifier;
  const uid = session.uid;

  const returnedState = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";

  const account = await getAccount(uid);
  if (
    !account ||
    !expectedState ||
    !codeVerifier ||
    !constantTimeEqual(expectedState, returnedState)
  ) {
    return NextResponse.json({ error: "Invalid OAuth state or session." }, { status: 403 });
  }

  try {
    if (!code) {
      throw new Error("Missing authorization code.");
    }
    const config = getGoogleOAuthConfig(origin);
    const tokens = await exchangeCodeForTokens({
      config,
      code,
      codeVerifier,
    });

    await updateAccount(account.id, {
      token: encryptField(JSON.stringify(tokens)),
      status: "Queued",
    });

    await saveSession({
      uid: account.id,
      csrf: session.csrf,
    });

    return NextResponse.redirect(new URL("/?autosync=1", origin));
  } catch {
    await saveSession({
      uid: account.id,
      csrf: session.csrf,
      error: "Google authorization failed. Try connecting again.",
    });
    return NextResponse.redirect(new URL("/", origin));
  }
}
