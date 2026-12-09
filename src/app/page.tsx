import DashboardClient, { type PublicAccount } from "@/components/DashboardClient";
import { getAccount } from "@/lib/db";
import { formatMonthLabel, getSyncMonths } from "@/lib/schedule-parser";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ autosync?: string }>;
}) {
  const params = await searchParams;
  const { session, isNew } = await getSession();
  const row = session.uid ? await getAccount(session.uid) : null;

  let publicAccount: PublicAccount | null = null;
  if (row) {
    let counts: Record<string, number> = {};
    try {
      counts = row.counts ? (JSON.parse(row.counts) as Record<string, number>) : {};
    } catch {
      counts = {};
    }
    publicAccount = {
      sid: row.sid,
      googleConnected: Boolean(row.token),
      status: row.status,
      lastSync: row.last_sync,
      counts,
    };
  }

  const months = getSyncMonths().map(formatMonthLabel);

  return (
    <DashboardClient
      initialAccount={publicAccount}
      initialCsrf={isNew ? null : session.csrf}
      initialError={session.error ?? null}
      months={months}
      autoSync={params.autosync === "1"}
    />
  );
}
