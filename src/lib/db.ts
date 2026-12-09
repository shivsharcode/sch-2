import { Pool } from "pg";

export interface AccountRow {
  id: string;
  email: string;
  password: string;
  sid: number;
  token: string | null;
  calendar: string | null;
  status: string;
  last_sync: string | null;
  counts: string | null;
}

const ALLOWED_UPDATE_COLUMNS = new Set([
  "email",
  "password",
  "sid",
  "token",
  "calendar",
  "status",
  "last_sync",
  "counts",
]);

const globalForDb = globalThis as unknown as {
  __pgPool?: Pool;
  __schemaReady?: Promise<void>;
};

function getPool(): Pool {
  if (!globalForDb.__pgPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL environment variable is required.");
    }
    globalForDb.__pgPool = new Pool({
      connectionString,
      max: 5,
    });
  }
  return globalForDb.__pgPool;
}

async function ensureSchema(): Promise<void> {
  if (!globalForDb.__schemaReady) {
    globalForDb.__schemaReady = getPool()
      .query(
        `CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          password TEXT NOT NULL,
          sid INTEGER NOT NULL,
          token TEXT,
          calendar TEXT,
          status TEXT NOT NULL,
          last_sync TEXT,
          counts TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`
      )
      .then(() => undefined)
      .catch((err) => {
        globalForDb.__schemaReady = undefined;
        throw err;
      });
  }
  return globalForDb.__schemaReady;
}

export async function getAccount(uid: string | undefined): Promise<AccountRow | null> {
  if (!uid) return null;
  await ensureSchema();
  const result = await getPool().query<AccountRow>(
    "SELECT id, email, password, sid, token, calendar, status, last_sync, counts FROM accounts WHERE id = $1",
    [uid]
  );
  return result.rows[0] ?? null;
}

export async function createAccount(params: {
  id: string;
  email: string;
  password: string;
  sid: number;
  status: string;
}): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO accounts (id, email, password, sid, status)
     VALUES ($1, $2, $3, $4, $5)`,
    [params.id, params.email, params.password, params.sid, params.status]
  );
}

export async function updateAccount(
  uid: string,
  fields: Partial<Omit<AccountRow, "id">>
): Promise<void> {
  const entries = Object.entries(fields).filter(
    ([key, val]) => ALLOWED_UPDATE_COLUMNS.has(key) && val !== undefined
  );
  if (entries.length === 0) return;

  await ensureSchema();
  const setClauses = entries.map(([key], idx) => `${key} = $${idx + 1}`);
  setClauses.push(`updated_at = NOW()`);
  const values = entries.map(([, val]) => val);
  values.push(uid);

  await getPool().query(
    `UPDATE accounts SET ${setClauses.join(", ")} WHERE id = $${values.length}`,
    values
  );
}

export async function deleteAccount(uid: string | undefined): Promise<void> {
  if (!uid) return;
  await ensureSchema();
  await getPool().query("DELETE FROM accounts WHERE id = $1", [uid]);
}

export async function listConnectedAccountIds(): Promise<string[]> {
  await ensureSchema();
  const result = await getPool().query<{ id: string }>(
    "SELECT id FROM accounts WHERE token IS NOT NULL ORDER BY created_at ASC"
  );
  return result.rows.map((r) => r.id);
}
