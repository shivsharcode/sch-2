import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  decryptField,
  encryptField,
  parseEncryptionKey,
} from "../src/lib/crypto";
import {
  decodeSessionCookie,
  encodeSessionCookie,
  verifyCsrf,
} from "../src/lib/session";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("crypto and session", () => {
  it("parses hex, base64, and Fernet base64url encryption keys", () => {
    const rawKey = crypto.randomBytes(32);
    expect(parseEncryptionKey(rawKey.toString("hex")).equals(rawKey)).toBe(true);
    expect(parseEncryptionKey(rawKey.toString("base64")).equals(rawKey)).toBe(true);
    expect(parseEncryptionKey(rawKey.toString("base64url")).equals(rawKey)).toBe(true);
    expect(() => parseEncryptionKey("too-short")).toThrow();
  });

  it("encrypts and decrypts fields with AES-256-GCM and rejects tampering", () => {
    process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
    const cipher = encryptField("super-secret-password");
    expect(cipher).not.toContain("super-secret-password");
    expect(decryptField(cipher)).toBe("super-secret-password");

    const tampered = cipher.slice(0, -2) + (cipher.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptField(tampered)).toThrow();
  });

  it("encodes and decodes stateless session cookies securely", () => {
    process.env.APP_SECRET = "test-app-secret-with-plenty-of-entropy-1234";
    const encoded = encodeSessionCookie({
      uid: "user-1",
      csrf: "csrf-token-1",
      oauthState: "state-1",
    });

    const decoded = decodeSessionCookie(encoded);
    expect(decoded).toEqual({
      uid: "user-1",
      csrf: "csrf-token-1",
      oauthState: "state-1",
      codeVerifier: undefined,
      error: undefined,
    });

    expect(decodeSessionCookie("invalid.token")).toBeNull();
  });

  it("validates CSRF tokens in constant time", () => {
    expect(verifyCsrf("abc123", "abc123")).toBe(true);
    expect(verifyCsrf("abc123", "abc124")).toBe(false);
    expect(verifyCsrf("abc123", "")).toBe(false);
  });
});
