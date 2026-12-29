/**
 * Fixtures for the visitor screenshots.
 *
 * Three synthetic guests on the local development database — a returning visitor
 * with an overdue follow-up, a first-time visitor, and a guest who did not
 * consent — so the screenshots show every state the screen has to handle.
 *
 * Safety: refuses to run with DATABASE_URL / POSTGRES_URL set, and refuses a
 * production-looking PGlite directory. It only writes to the embedded database
 * the development server uses, which is why it must run **before** the server
 * starts (PGlite is single-writer).
 */
import { q } from "@/lib/db";
import {
  createFollowUp,
  createVisit,
  createVisitorRecord,
} from "@/lib/ops/visitors";

if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
  console.error("Refusing to run: DATABASE_URL is set. This seeds a local PGlite directory only.");
  process.exit(2);
}

const dataDir = process.env.PGLITE_DATA_DIR ?? "data/pglite";
if (/(^|[\\/])(prod|production|prd|live)([\\/]|$)/i.test(dataDir)) {
  console.error(`Refusing to run: ${dataDir} looks like a production directory.`);
  process.exit(2);
}

function addDays(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const PREFIX = "synthetic.visitor.";

async function reset(): Promise<void> {
  await q("DELETE FROM visitor_records WHERE email LIKE $1", [`${PREFIX}%`]);
}

async function main(): Promise<void> {
  await reset();

  const staff = await q<{ id: string }>(
    "SELECT id FROM profiles WHERE role <> 'member' AND status = 'active' ORDER BY full_name LIMIT 1",
  );
  const ownerId = staff[0]?.id ?? null;

  const ama = await createVisitorRecord({
    fullName: "Ama Mensah (synthetic)",
    phone: "+233 24 000 1111",
    email: `${PREFIX}ama@example.test`,
    firstVisitOn: addDays(-37),
    gathering: "Sunday Morning Service",
    invitedBy: "Esi",
    heardAbout: "A friend invited her",
    contactPreference: "whatsapp",
    consentFollowUp: true,
    createdBy: ownerId,
  });
  if (!ama) throw new Error("the returning fixture could not be created");

  await createVisit({ visitorId: ama.id, visitedOn: addDays(-9), gathering: "Sunday Morning Service", createdBy: ownerId });
  await createVisit({ visitorId: ama.id, visitedOn: addDays(-2), gathering: "Sunday Morning Service", createdBy: ownerId });

  await createFollowUp({
    visitorId: ama.id,
    ownerId,
    channel: "whatsapp",
    dueOn: addDays(-3),
    note: "Thank her for coming back; ask about the women's fellowship.",
    createdBy: ownerId,
  });

  await createVisitorRecord({
    fullName: "Kofi Boateng (synthetic)",
    phone: "+233 20 000 2222",
    email: `${PREFIX}kofi@example.test`,
    firstVisitOn: addDays(-6),
    gathering: "Sunday Morning Service",
    invitedBy: null,
    heardAbout: "Walked past the church",
    contactPreference: "call",
    consentFollowUp: true,
    createdBy: ownerId,
  });

  await createVisitorRecord({
    fullName: "Yaa Owusu (synthetic)",
    phone: null,
    email: null,
    firstVisitOn: addDays(-2),
    gathering: "Midweek Service",
    invitedBy: "A neighbour",
    heardAbout: null,
    contactPreference: "none",
    consentFollowUp: false,
    createdBy: ownerId,
  });

  const count = await q<{ n: number }>(
    "SELECT count(*)::int AS n FROM visitor_records WHERE email LIKE $1 OR full_name LIKE $2",
    [`${PREFIX}%`, "%(synthetic)%"],
  );
  console.log(`Visitor fixtures ready: ${count[0]?.n ?? 0} guests, owner ${ownerId ? "assigned" : "none available"}.`);
}

await main();
