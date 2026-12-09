import { NextResponse } from "next/server";
import { getSession, saveSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const { session, isNew } = await getSession();
  if (isNew) {
    await saveSession(session);
  }
  return NextResponse.json(
    { csrf: session.csrf },
    { headers: { "Cache-Control": "no-store" } }
  );
}
