/**
 * The archive is a security boundary: if authentication can be bypassed, a modified
 * archive could be restored into a verification database and reported as good.
 *
 * These tests modify real ciphertext bytes on disk — not mocks — and prove every such
 * change is refused before a single byte is decrypted.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { buffer } from "node:stream/consumers";
import {
  ArchiveAuthError,
  MAGIC,
  authenticateArchive,
  deriveKeys,
  encryptArchive,
  openVerifiedArchive,
  readHeader,
} from "@/lib/backup/archive";

const PASSPHRASE = "a-passphrase-for-the-church-backup-2026";

function workspace(): string {
  return mkdtempSync(join(tmpdir(), "oeci-archive-"));
}

async function makeArchive(plaintext: Buffer): Promise<string> {
  const path = join(workspace(), "archive.enc");
  const chunks: Buffer[] = [];
  const collecting = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  await encryptArchive(Readable.from([plaintext]), collecting, PASSPHRASE);
  writeFileSync(path, Buffer.concat(chunks));
  return path;
}

async function decryptToBuffer(path: string) {
  const { stream } = await openVerifiedArchive(path, PASSPHRASE);
  return await buffer(stream);
}

test("a round trip returns exactly the original bytes", async () => {
  const plaintext = Buffer.from("CREATE TABLE profiles (id uuid);\n".repeat(2000));
  const path = await makeArchive(plaintext);

  const restored = await decryptToBuffer(path);
  assert.equal(restored.length, plaintext.length);
  assert.ok(restored.equals(plaintext));
});

test("the format is framed, and the tag is not decorative", async () => {
  const path = await makeArchive(Buffer.from("dump bytes"));
  const raw = readFileSync(path);
  const header = readHeader(path);

  assert.ok(raw.subarray(0, MAGIC.length).equals(MAGIC));
  assert.equal(header.salt.length, 16);
  assert.equal(header.iv.length, 16);
  assert.equal(header.tag.length, 32);
  assert.equal(header.ciphertextBytes, raw.length - 8 - 16 - 16 - 32);
});

test("a modified ciphertext byte is refused before decryption", async () => {
  const path = await makeArchive(Buffer.from("x".repeat(4096)));
  const raw = readFileSync(path);
  const middle = 8 + 16 + 16 + 100;
  raw[middle] = raw[middle] ^ 0xff;
  writeFileSync(path, raw);

  await assert.rejects(() => decryptToBuffer(path), ArchiveAuthError);
});

test("a modified authentication tag is refused", async () => {
  const path = await makeArchive(Buffer.from("payload"));
  const raw = readFileSync(path);
  raw[raw.length - 1] = raw[raw.length - 1] ^ 0x01;
  writeFileSync(path, raw);

  await assert.rejects(() => decryptToBuffer(path), /failed authentication/);
});

test("a modified header (the IV) is refused, so the tag covers the framing", async () => {
  const path = await makeArchive(Buffer.from("payload"));
  const raw = readFileSync(path);
  raw[8 + 16] = raw[8 + 16] ^ 0x0f;
  writeFileSync(path, raw);

  await assert.rejects(() => decryptToBuffer(path), ArchiveAuthError);
});

test("the wrong passphrase is refused, and says why", async () => {
  const path = await makeArchive(Buffer.from("payload"));

  await assert.rejects(
    () => authenticateArchive(path, "the-wrong-passphrase-entirely"),
    /wrong passphrase, or the file has been modified/,
  );
});

test("a truncated archive is refused", async () => {
  const path = await makeArchive(Buffer.from("payload".repeat(100)));
  const raw = readFileSync(path);
  writeFileSync(path, raw.subarray(0, raw.length - 40));

  await assert.rejects(() => decryptToBuffer(path), ArchiveAuthError);
});

test("a file that is not an archive is refused", async () => {
  const path = join(workspace(), "not-an-archive.bin");
  writeFileSync(path, Buffer.alloc(200, 7));

  await assert.rejects(() => decryptToBuffer(path), /bad magic/);
});

test("the encryption and authentication keys are different", () => {
  const salt = Buffer.alloc(16, 3);
  const { encKey, macKey } = deriveKeys(PASSPHRASE, salt);

  assert.equal(encKey.length, 32);
  assert.equal(macKey.length, 32);
  assert.ok(!encKey.equals(macKey), "one passphrase must not yield the same key twice");

  const again = deriveKeys(PASSPHRASE, salt);
  assert.ok(again.encKey.equals(encKey), "derivation is deterministic for the same salt");
  const otherSalt = deriveKeys(PASSPHRASE, Buffer.alloc(16, 4));
  assert.ok(!otherSalt.encKey.equals(encKey), "a different salt gives different keys");
});
