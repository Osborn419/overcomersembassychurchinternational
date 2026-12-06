/**
 * Password hashing (scrypt, N=2^15) and verification.
 *
 * scrypt is chosen because it ships in Node's standard library — no native
 * build step — and is memory-hard. Parameters are stored with each hash so
 * they can be raised later without invalidating existing passwords.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

/** Typed promise wrapper around scrypt (supports the options overload). */
function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

const N = 1 << 15; // 32768
const r = 8;
const p = 1;
const KEY_LEN = 64;
const PREFIX = "scrypt";

export const PASSWORD_MIN_LENGTH = 10;

export interface PasswordPolicyResult {
  ok: boolean;
  problems: string[];
  strength: 0 | 1 | 2 | 3 | 4;
}

const COMMON_PASSWORDS = new Set([
  "password", "password1", "passw0rd", "letmein", "welcome", "qwerty",
  "123456789", "12345678", "iloveyou", "admin123", "overcomer", "church",
]);

export function checkPasswordPolicy(password: string, context: string[] = []): PasswordPolicyResult {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > 200) problems.push("Use fewer than 200 characters.");
  if (!/[a-zA-Z]/.test(password)) problems.push("Include at least one letter.");
  if (!/[0-9]/.test(password)) problems.push("Include at least one number.");
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) problems.push("This password is too common.");
  if (/^(.)\1+$/.test(password)) problems.push("Avoid repeating a single character.");
  for (const value of context) {
    if (value && value.length >= 3 && lower.includes(value.toLowerCase())) {
      problems.push("Do not use your name or email address in your password.");
      break;
    }
  }

  let strength = 0;
  if (password.length >= 10) strength += 1;
  if (password.length >= 14) strength += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) strength += 1;
  if (/[^a-zA-Z0-9]/.test(password) || /[0-9]/.test(password)) strength += 1;
  if (problems.length > 0) strength = Math.min(strength, 1) as 0 | 1 | 2 | 3 | 4;

  return {
    ok: problems.length === 0,
    problems: [...new Set(problems)],
    strength: Math.max(0, Math.min(4, strength)) as 0 | 1 | 2 | 3 | 4,
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password.normalize("NFKC"), salt, KEY_LEN, {
    N,
    r,
    p,
    maxmem: 128 * N * r * 2,
  });
  return [
    PREFIX,
    N,
    r,
    p,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [prefix, nRaw, rRaw, pRaw, saltRaw, hashRaw] = stored.split("$");
    if (prefix !== PREFIX) return false;
    const params = {
      N: Number(nRaw),
      r: Number(rRaw),
      p: Number(pRaw),
      maxmem: 128 * Number(nRaw) * Number(rRaw) * 2,
    };
    const salt = Buffer.from(saltRaw, "base64url");
    const expected = Buffer.from(hashRaw, "base64url");
    const derived = await scrypt(password.normalize("NFKC"), salt, expected.length, params);
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
