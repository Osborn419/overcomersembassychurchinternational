/**
 * The engine's real functions, executed against controlled fixtures and fake executables.
 * This is not a PostgreSQL round trip and does not pretend to be one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authenticateAndRestore, dumpAndEncrypt, filterToc, publicSchemaOwnerFromToc, runCommand, sha256OfFile } from "@/lib/backup/engine";

const dir = () => mkdtempSync(join(tmpdir(), "oeci-engine-"));

function fakeExecutable(body: string): string {
  const path = join(dir(), "fake-tool");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

const PASSPHRASE = "a-passphrase-for-the-church-backup-2026";

async function writeValidArchive(): Promise<string> {
  const { encryptArchive } = await import("@/lib/backup/archive");
  const { Readable, Writable } = await import("node:stream");
  const chunks: Buffer[] = [];
  const sink = new Writable({ write(chunk: Buffer, _e, cb) { chunks.push(Buffer.from(chunk)); cb(); } });
  await encryptArchive(Readable.from([Buffer.from("dump")]), sink, PASSPHRASE);
  const path = join(dir(), "valid.enc");
  writeFileSync(path, Buffer.concat(chunks));
  return path;
}

test("runCommand returns the exit code and both streams", async () => {
  const ok = await runCommand("sh", ["-c", "echo out; echo err 1>&2; exit 0"]);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /out/);
  assert.match(ok.stderr, /err/);

  const bad = await runCommand("sh", ["-c", "exit 7"]);
  assert.equal(bad.code, 7, "a non-zero exit is a value, not a rejection");
});

test("sha256OfFile digests the file it is given", async () => {
  const path = join(dir(), "bytes.bin");
  writeFileSync(path, "hello");
  assert.equal(await sha256OfFile(path), "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
});

test("a failing dump deletes its partial archive and throws", async () => {
  const archive = join(dir(), "partial.enc");
  const failingDump = fakeExecutable("printf 'not a real dump'; exit 1");

  await assert.rejects(
    () => dumpAndEncrypt({ sourceUrl: "postgresql://x@127.0.0.1:5432/y", env: {}, archivePath: archive, passphrase: PASSPHRASE, pgDump: failingDump }),
    /pg_dump failed \(exit 1\)/,
  );
  assert.equal(existsSync(archive), false, "a partial archive is never left behind");
});

test("an invalid archive is rejected before any restore command runs", async () => {
  const archive = join(dir(), "garbage.enc");
  writeFileSync(archive, "this is not an archive");

  await assert.rejects(
    () => authenticateAndRestore({
      archivePath: archive, passphrase: PASSPHRASE,
      restoreUrl: "postgresql://postgres@127.0.0.1:5432/oeci_verify_1",
      localEnv: {}, database: "oeci_verify_1",
    }),
    /shorter than its own header|bad magic/,
  );
});

test("a valid archive plus a non-loopback restore URL is refused by the loopback guard", async () => {
  const archive = await writeValidArchive();
  await assert.rejects(
    () => authenticateAndRestore({
      archivePath: archive, passphrase: PASSPHRASE,
      restoreUrl: "postgresql://postgres@db.example.com:5432/oeci_verify_1",
      localEnv: {}, database: "oeci_verify_1",
    }),
    /only a loopback restore database is allowed/,
    "authentication succeeds, so the refusal can only come from the guard",
  );
});

test("a failing pg_restore is actually reached, and rejects with its exit code", async () => {
  const archive = await writeValidArchive();
  const bin = mkdtempSync(join(tmpdir(), "oeci-bin-"));
  const marker = join(bin, "pg_restore.ran");

  writeFileSync(join(bin, "psql"), `#!/bin/sh
for role in anon authenticated service_role; do
  if [ "$role" = "service_role" ]; then
    echo "$role|f|f|f|f|f|f|t|t"
  else
    echo "$role|f|f|f|f|f|f|f|t"
  fi
done
exit 0
`);
  chmodSync(join(bin, "psql"), 0o755);
  writeFileSync(join(bin, "pg_restore"), `#!/bin/sh
if [ "$1" = "-l" ]; then
  cat > /dev/null
  echo "1; 1262 1 SCHEMA - public postgres"
  exit 0
fi
echo ran > "${marker}"
cat > /dev/null
exit 3
`);
  chmodSync(join(bin, "pg_restore"), 0o755);

  await assert.rejects(
    () => authenticateAndRestore({
      archivePath: archive, passphrase: PASSPHRASE,
      restoreUrl: "postgresql://postgres@127.0.0.1:5432/oeci_verify_1",
      localEnv: { PATH: `${bin}:${process.env.PATH}` },
      database: "oeci_verify_1",
    }),
    /pg_restore failed \(exit 3\)/,
  );
  assert.equal(existsSync(marker), true, "pg_restore really executed");
});

test("the ciphertext byte count is the authenticated length, not the total archive size", async () => {
  const archive = await writeValidArchive();
  const { readHeader } = await import("@/lib/backup/archive");
  const header = readHeader(archive);
  const { size } = await import("node:fs").then((fs) => fs.statSync(archive) as { size: number }, () => ({ size: 0 }));

  assert.ok(header.ciphertextBytes > 0);
  assert.ok(size > header.ciphertextBytes, "the archive is larger than its ciphertext: header and tag are separate");
  assert.equal(size - header.ciphertextBytes, 8 + 16 + 16 + 32, "magic + salt + iv + tag");
});

test("the TOC filter skips only the public schema definition", () => {
  const toc = [
    "5; 2615 16385 SCHEMA - public postgres",
    "6; 0 0 ACL - SCHEMA public postgres",
    "7; 0 0 COMMENT - SCHEMA public postgres",
    "8; 1255 16400 FUNCTION public f() postgres",
    "",
  ].join("\n");
  const filtered = filterToc(toc).split("\n");
  assert.ok(filtered[0].startsWith(";5;"), "the schema definition is commented out");
  assert.ok(filtered[1].startsWith("6;"), "the ACL entry is kept");
  assert.ok(filtered[2].startsWith("7;"), "the comment entry is kept");
  assert.ok(filtered[3].startsWith("8;"), "unrelated entries are untouched");
});

test("the public schema owner is read from the archive TOC", () => {
  
  const toc = "1; 1262 1 SCHEMA - public oeci_variant_owner\n2; 0 0 ACL - SCHEMA public postgres\n";
  assert.equal(publicSchemaOwnerFromToc(toc), "oeci_variant_owner");
  assert.equal(publicSchemaOwnerFromToc("2; 0 0 ACL - SCHEMA public postgres"), null);
});
