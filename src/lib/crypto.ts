import crypto from "node:crypto";

const PREFIX = "v1";

/**
 * Parse a 32-byte encryption key from hex (64 chars), standard base64, or URL-safe base64.
 */
export function parseEncryptionKey(raw: string | undefined): Buffer {
  const value = (raw ?? "").trim();
  if (!value) {
    throw new Error("ENCRYPTION_KEY environment variable is required.");
  }

  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return Buffer.from(value, "hex");
  }

  // Support both standard base64 and URL-safe base64 (e.g. Fernet keys).
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const buf = Buffer.from(normalized, "base64");
  if (buf.length === 32) {
    return buf;
  }

  throw new Error(
    "ENCRYPTION_KEY must decode to 32 bytes (64 hex chars or 44-char base64/base64url)."
  );
}

/**
 * Derive a 32-byte key from an arbitrary secret string (used for cookie encryption).
 */
export function deriveKey(secret: string): Buffer {
  if (!secret || secret.length < 16) {
    throw new Error("APP_SECRET must be set and at least 16 characters long.");
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

/**
 * Encrypt UTF-8 plaintext using AES-256-GCM with a random 96-bit IV.
 */
export function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/**
 * Decrypt a payload produced by `encryptWithKey`.
 */
export function decryptWithKey(token: string, key: Buffer): string {
  const parts = token.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Invalid encrypted payload format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Invalid encrypted payload metadata.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function getDataKey(): Buffer {
  return parseEncryptionKey(process.env.ENCRYPTION_KEY);
}

/** Encrypt sensitive database fields (scheduler credentials, OAuth tokens). */
export function encryptField(plaintext: string): string {
  return encryptWithKey(plaintext, getDataKey());
}

/** Decrypt sensitive database fields. */
export function decryptField(ciphertext: string): string {
  return decryptWithKey(ciphertext, getDataKey());
}

/** Constant-time string comparison. */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
