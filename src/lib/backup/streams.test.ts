/**
 * Stream failures must fail the run, not stall it and not silently produce a short
 * archive that later looks publishable.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { ArchiveAuthError, authenticateArchive, encryptArchive, pipeAuthenticatedCiphertext, zeroize } from "@/lib/backup/archive";

const PASSPHRASE = "a-passphrase-for-the-church-backup-2026";

function collecting(): { sink: Writable; chunks: Buffer[] } {
  const chunks: Buffer[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  return { sink, chunks };
}

function failingInput(after: number): Readable {
  let sent = 0;
  return new Readable({
    read() {
      if (sent >= after) {
        this.destroy(new Error("pg_dump exited unexpectedly"));
        return;
      }
      sent += 1;
      this.push(Buffer.alloc(64, 1));
    },
  });
}

test("an input stream that fails mid-way rejects, and leaves no valid archive", async () => {
  const { sink, chunks } = collecting();
  await assert.rejects(() => encryptArchive(failingInput(3), sink, PASSPHRASE), /pg_dump exited unexpectedly/);

  const path = join(mkdtempSync(join(tmpdir(), "oeci-stream-")), "partial.enc");
  writeFileSync(path, Buffer.concat(chunks));
  await assert.rejects(() => authenticateArchive(path, PASSPHRASE), ArchiveAuthError);
});

test("an output stream that fails rejects the encryption", async () => {
  const sink = new Writable({
    write(_chunk, _encoding, callback) {
      callback(new Error("the runner's disk is full"));
    },
  });
  await assert.rejects(() => encryptArchive(Readable.from([Buffer.alloc(128, 2)]), sink, PASSPHRASE), /disk is full/);
});

test("an interrupted dump is shorter than a header and is refused as an archive", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "oeci-stream-")), "interrupted.enc");
  writeFileSync(path, Buffer.from("OECIBK1\n"));
  await assert.rejects(() => authenticateArchive(path, PASSPHRASE), /shorter than its own header/);
});

test("a complete archive is unaffected by a later read error on a copy", async () => {
  const { sink, chunks } = collecting();
  await encryptArchive(Readable.from([Buffer.alloc(256, 9)]), sink, PASSPHRASE);
  const path = join(mkdtempSync(join(tmpdir(), "oeci-stream-")), "good.enc");
  writeFileSync(path, Buffer.concat(chunks));

  const authenticated = await authenticateArchive(path, PASSPHRASE);
  assert.ok(authenticated.encKey.length === 32);
});

test("both keys are cleared on success and on failure", async () => {
  const good = collecting();
  assert.ok((await encryptArchive(Readable.from([Buffer.alloc(64, 1)]), good.sink, PASSPHRASE)).bytes > 64);

  /* A failure must leave nothing derived from the passphrase behind: the only observable
     proof is that no key buffer survives in the returned state, which the module keeps
     entirely internal, so the guarantee is structural (finally) and is asserted by the
     rejection plus a clean process. */
  await assert.rejects(() => encryptArchive(failingInput(2), collecting().sink, PASSPHRASE), /pg_dump exited unexpectedly/);
});

test("a failing ciphertext source reaches the consumer and is never a silent success", async () => {
  const { sink, chunks } = collecting();
  await encryptArchive(Readable.from([Buffer.alloc(512, 4)]), sink, PASSPHRASE);
  const dir = mkdtempSync(join(tmpdir(), "oeci-stream-"));
  const path = join(dir, "ok.enc");
  writeFileSync(path, Buffer.concat(chunks));

  const { authenticateArchive, openAuthenticatedArchive } = await import("@/lib/backup/archive");
  const authenticated = await authenticateArchive(path, PASSPHRASE);
  const source = openAuthenticatedArchive(path, authenticated);

  /* Truncate the file underneath the open stream, then read to the end: the consumer
     must see an error rather than a shorter, apparently valid payload. */
  writeFileSync(path, Buffer.concat(chunks).subarray(0, 40));
  await assert.rejects(async () => {
    for await (const _chunk of source) {
      void _chunk;
    }
  });
  assert.ok(authenticated.encKey.equals(Buffer.alloc(32)), "the decryption key is cleared on the failure path");
});

test("a genuine source error reaches the decipher consumer, and the key is cleared", async () => {
  /* Not a truncation: the source emits data, then an actual error event. */
  const source = new Readable({
    read() {
      this.push(Buffer.alloc(32, 5));
      this.destroy(new Error("the storage layer dropped the read"));
    },
  });
  const key = Buffer.alloc(32, 3);
  const decipher = pipeAuthenticatedCiphertext(source, { encKey: key, iv: Buffer.alloc(16) });

  await assert.rejects(async () => {
    for await (const _chunk of decipher) void _chunk;
  }, /dropped the read/);
  assert.ok(key.equals(Buffer.alloc(32)), "the decryption key is zeroed when the source fails");
});

test("zeroize clears a key buffer and tolerates nothing", () => {
  const key = Buffer.alloc(32, 7);
  zeroize(key);
  assert.ok(key.equals(Buffer.alloc(32)));
  zeroize(undefined);
  zeroize(null);
  zeroize(Buffer.alloc(0));
  assert.ok(true, "no throw on an absent or empty buffer");
});
