/**
 * The backup archive format: AES-256-CBC for confidentiality, HMAC-SHA256 for
 * authenticity, with the two keys derived independently from the passphrase.
 *
 * Why not AES-GCM: OpenSSL's `enc` does not implement GCM, and doing AEAD correctly by
 * hand per chunk invites the nonce-reuse mistakes that break it. Encrypt-then-MAC with
 * separate keys is the construction the instruction allows, it is streaming-friendly,
 * and the tag covers the header as well as the ciphertext, so the salt and IV cannot be
 * swapped underneath a valid tag.
 *
 * Decryption authenticates before it decrypts. A single modified byte anywhere in the
 * file — header, ciphertext or tag — is refused, and nothing is restored from it.
 *
 *   magic  "OECIBK1\n"         8 bytes
 *   salt                      16 bytes   (scrypt)
 *   iv                        16 bytes   (AES-CBC)
 *   ciphertext                 n bytes
 *   tag                       32 bytes   HMAC-SHA256 over magic|salt|iv|ciphertext
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { createReadStream, createWriteStream, openSync, readSync, closeSync, statSync } from "node:fs";
import { PassThrough, Readable, Writable } from "node:stream";
import { finished } from "node:stream/promises";

export const MAGIC = Buffer.from("OECIBK1\n", "utf8");
export const SALT_BYTES = 16;
export const IV_BYTES = 16;
export const TAG_BYTES = 32;
export const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES;

/** scrypt cost: 2^15 blocks, 8×, one lane — about 32 MB and a fraction of a second. */
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 } as const;

export class ArchiveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveAuthError";
  }
}

export type ArchiveKeys = { encKey: Buffer; macKey: Buffer };

/**
 * Two independent keys from one passphrase. The labels keep them cryptographically
 * separate: a weakness in one derived key says nothing about the other, and the same
 * bytes are never used for both encryption and authentication.
 */
/** Overwrites a key buffer. Exported so the cleanup path can be tested directly. */
export function zeroize(buffer: Buffer | undefined | null): void {
  if (buffer && buffer.length > 0) buffer.fill(0);
}

export function deriveKeys(passphrase: string, salt: Buffer): ArchiveKeys {
  const master = scryptSync(passphrase, salt, 32, SCRYPT);
  try {
    const encKey = Buffer.from(hkdfSync("sha256", master, salt, "oeci-backup/enc/v1", 32));
    const macKey = Buffer.from(hkdfSync("sha256", master, salt, "oeci-backup/mac/v1", 32));
    return { encKey, macKey };
  } finally {
    zeroize(master);
  }
}

export type ArchiveHeader = { salt: Buffer; iv: Buffer; ciphertextBytes: number; tag: Buffer };

/** Reads and validates the framing without touching the passphrase. */
export function readHeader(path: string): ArchiveHeader {
  const size = statSync(path).size;
  if (size < HEADER_BYTES + TAG_BYTES) {
    throw new ArchiveAuthError("the archive is shorter than its own header and tag");
  }
  const header = Buffer.alloc(HEADER_BYTES);
  const descriptor = openSync(path, "r");
  try {
    readSync(descriptor, header, 0, HEADER_BYTES, 0);
  } finally {
    closeSync(descriptor);
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new ArchiveAuthError("this is not an OECI backup archive (bad magic)");
  }
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const iv = header.subarray(MAGIC.length + SALT_BYTES, HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  const tagDescriptor = openSync(path, "r");
  try {
    readSync(tagDescriptor, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    closeSync(tagDescriptor);
  }
  return { salt: Buffer.from(salt), iv: Buffer.from(iv), ciphertextBytes: size - HEADER_BYTES - TAG_BYTES, tag };
}

/**
 * Authenticates the whole file before any decryption happens. Returns the keys and the
 * byte range of the ciphertext only when the tag is correct.
 */
export async function authenticateArchive(path: string, passphrase: string) {
  const header = readHeader(path);
  const { encKey, macKey } = deriveKeys(passphrase, header.salt);
  const hmac = createHmac("sha256", macKey);
  hmac.update(MAGIC);
  hmac.update(header.salt);
  hmac.update(header.iv);

  try {
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(path, { start: HEADER_BYTES, end: HEADER_BYTES + header.ciphertextBytes - 1 });
      stream.on("data", (chunk) => hmac.update(chunk as Buffer));
      stream.on("error", reject);
      stream.on("end", resolve);
    });
  } catch (error) {
    /* A read failure must not leave key material behind. */
    zeroize(encKey);
    zeroize(macKey);
    throw error;
  }

  const computed = hmac.digest();
  macKey.fill(0);
  if (computed.length !== header.tag.length || !timingSafeEqual(computed, header.tag)) {
    /* Failed authentication never reaches decryption, and the key dies here. */
    zeroize(encKey);
    throw new ArchiveAuthError("the archive failed authentication: wrong passphrase, or the file has been modified");
  }
  return { ...header, encKey };
}

/** Encrypt-then-MAC, streaming: the plaintext is never buffered in full. */
export async function encryptArchive(input: Readable, output: Writable, passphrase: string): Promise<{ bytes: number }> {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const keys = deriveKeys(passphrase, salt);
  const header = Buffer.concat([MAGIC, salt, iv]);
  let cipher: ReturnType<typeof createCipheriv> | null = null;
  let passThrough: PassThrough | null = null;

  /* One cleanup path for every outcome: success, a failing input, a failing cipher, a
     failing pass-through, a failing output, or a completion error. Nothing derived from
     the passphrase survives this function. */
  try {
    const hmac = createHmac("sha256", keys.macKey);
    hmac.update(MAGIC);
    hmac.update(salt);
    hmac.update(iv);
    output.write(header);

    cipher = createCipheriv("aes-256-cbc", keys.encKey, iv);
    passThrough = new PassThrough();
    let written = HEADER_BYTES;

    passThrough.on("data", (chunk: Buffer) => {
      hmac.update(chunk);
      written += chunk.length;
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      input.on("error", fail);
      cipher?.on("error", fail);
      passThrough?.on("error", fail);
      output.on("error", fail);

      input.pipe(cipher as ReturnType<typeof createCipheriv>).pipe(passThrough as PassThrough).pipe(output, { end: false });

      (passThrough as PassThrough).on("end", () => {
        if (settled) return;
        settled = true;
        resolve();
      });
    });

    const tag = hmac.digest();
    output.end(tag);
    await finished(output);
    return { bytes: written + tag.length };
  } finally {
    zeroize(keys.encKey);
    zeroize(keys.macKey);
    /* Incomplete streams are torn down rather than left half-open. */
    if (!output.writableEnded) output.destroy();
    cipher?.destroy();
    passThrough?.destroy();
  }
}

/** Streams the plaintext out of an already-authenticated archive. */
/**
 * Pipes authenticated ciphertext into a decipher, forwarding source errors.
 *
 * Exported so the forwarding itself can be tested with a source that emits a genuine
 * `error` event, which a FileReadStream on a healthy file never does.
 */
export function pipeAuthenticatedCiphertext(
  ciphertext: Readable,
  authenticated: { encKey: Buffer; iv: Buffer },
): ReturnType<typeof createDecipheriv> {
  const decipher = createDecipheriv("aes-256-cbc", authenticated.encKey, authenticated.iv);
  ciphertext.on("error", (error: Error) => {
    zeroize(authenticated.encKey);
    decipher.destroy(error);
  });
  decipher.on("error", () => zeroize(authenticated.encKey));
  ciphertext.pipe(decipher);
  return decipher;
}

export function openAuthenticatedArchive(path: string, authenticated: Awaited<ReturnType<typeof authenticateArchive>>) {
  const ciphertext = createReadStream(path, {
    start: HEADER_BYTES,
    end: HEADER_BYTES + authenticated.ciphertextBytes - 1,
  });
  /* `pipe()` does not forward source errors; the helper does. */
  return pipeAuthenticatedCiphertext(ciphertext, authenticated);
}

/** The one call the backup script uses: authenticate, then hand back a readable. */
export async function openVerifiedArchive(path: string, passphrase: string) {
  const authenticated = await authenticateArchive(path, passphrase);
  const stream = openAuthenticatedArchive(path, authenticated);
  /* The key lives exactly as long as the plaintext stream does. */
  const release = () => zeroize(authenticated.encKey);
  stream.once("end", release);
  stream.once("error", release);
  stream.once("close", release);
  return {
    stream: stream as Readable,
    info: {
      ciphertextBytes: authenticated.ciphertextBytes,
      tagVerified: true as const,
    },
  };
}

/** Convenience for tests and small files: encrypt a file and return its byte length. */
export async function encryptFileToFile(source: string, destination: string, passphrase: string) {
  return await encryptArchive(createReadStream(source), createWriteStream(destination), passphrase);
}
