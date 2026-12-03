/**
 * Developer helper: issues a session token for a given email so automated checks
 * and local QA can hit authenticated pages without going through the UI.
 *   node --experimental-strip-types --import ./scripts/register.mjs scripts/dev-session.ts ama@example.com
 * Never run this against production data.
 */
import { q, queryOne } from "../src/lib/db";
import { hashToken, randomToken } from "../src/lib/security/tokens";

const email = process.argv[2];
if (!email) {
  console.error("Usage: dev-session.ts <email>");
  process.exit(1);
}
const profile = await queryOne<{ id: string; role: string }>(
  "SELECT id, role FROM profiles WHERE email_normalised = lower($1)",
  [email],
);
if (!profile) {
  console.error("No such profile");
  process.exit(1);
}
const token = randomToken(32);
await q(
  `INSERT INTO sessions (profile_id, token_hash, expires_at, user_agent)
   VALUES ($1, $2, now() + interval '2 hours', 'dev-session-helper')`,
  [profile.id, hashToken(token)],
);
console.log(token);
process.exit(0);
