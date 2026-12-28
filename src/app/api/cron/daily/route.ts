import { NextResponse } from "next/server";
import { runAccountSync } from "@/lib/calendar-sync";
import { constantTimeEqual } from "@/lib/crypto";
import { listConnectedAccountIds } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const cronSecret = (process.env.CRON_SECRET ?? "").trim();
  const authHeader = request.headers.get("authorization") ?? "";

  if (!cronSecret || !constantTimeEqual(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const origin = new URL(request.url).origin;
  const ids = await listConnectedAccountIds();

  let synced = 0;
  let failed = 0;

  for (const uid of ids) {
    const result = await runAccountSync(uid, origin);
    if (result.status === "Synced") {
      synced += 1;
    } else {
      failed += 1;
    }
  }

  return NextResponse.json(
    { total: ids.length, synced, failed },
    { headers: { "Cache-Control": "no-store" } }
  );
}
