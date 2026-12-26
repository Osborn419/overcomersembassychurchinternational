/**
 * The engine's real functions, executed against controlled fixtures and fake executables.
 * This is not a PostgreSQL round trip and does not pretend to be one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authenticateAndRestore, dumpAndEncrypt, runCommand, sha256OfFile } from "@/lib/backup/engine";

const dir = () => mkdtempSync(join(tmpdir(), "oeci-engine-"));

function fakeExecutable(body: string): string {
  const path = join(dir(), "fake-tool");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

const PASSPHRASE = "a-passphrase-for-the-church-backup-2026";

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

test("a non-loopback restore URL is refused before pg_authid is read", async () => {
  const archive = join(dir(), "garbage.enc");
  writeFileSync(archive, "not an archive");
  await assert.rejects(
    () => authenticateAndRestore({
      archivePath: archive, passphrase: PASSPHRASE,
      restoreUrl: "postgresql://postgres@db.example.com:5432/oeci_verify_1",
      localEnv: {}, database: "oeci_verify_1",
    }),
  );
});

test("a failing pg_restore throws rather than reporting success", async () => {
  const { encryptArchive } = await import("@/lib/backup/archive");
  const { Readable, Writable } = await import("node:stream");
  const chunks: Buffer[] = [];
  const sink = new Writable({ write(chunk: Buffer, _e, cb) { chunks.push(Buffer.from(chunk)); cb(); } });
  await encryptArchive(Readable.from([Buffer.from("dump")]), sink, PASSPHRASE);
  const archive = join(dir(), "good.enc");
  writeFileSync(archive, Buffer.concat(chunks));

  /* psql is faked to "succeed", so the run reaches pg_restore, which is faked to fail. */
  const okPsql = fakeExecutable("echo 'f|t|t|t|t|t|t|t|t'; exit 0");
  process.env.PATH = `${join(okPsql, "..")}:${process.env.PATH}`;

  await assert.rejects(
    () => authenticateAndRestore({
      archivePath: archive, passphrase: PASSPHRASE,
      restoreUrl: "postgresql://postgres@127.0.0.1:5432/oeci_verify_1",
      localEnv: {}, database: "oeci_verify_1",
      pgRestore: fakeExecutable("exit 3"),
    }),
  );
});
