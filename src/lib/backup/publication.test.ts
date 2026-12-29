/**
 * Publishing regression: Run #16.
 *
 * The run that failed wrote its archive at `<work>/backup.dump.enc`, uploaded
 * `<work>/oeci-production.dump.enc` — a file no component had written — and described the
 * archive in its manifest as `oeci-production-<date>.dump.enc`. The release was created,
 * the upload failed, and the listing, the checksum sidecar, the download pattern, the
 * read-back path and the cleanup each used a name of their own.
 *
 * These tests reproduce that state and the states either side of it. They drive the real
 * publication code against a fake `gh` that behaves like the release API, so "the uploader
 * selects the correct file", "the asset listing checks the correct name", "the read-back
 * downloads the same archive" and "cleanup removes only this run's files" are asserted
 * from observed commands and bytes rather than from reading the source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  ARCHIVE_SUFFIX,
  archiveNameFor,
  checksumNameFor,
  checksumTextFor,
  parseChecksum,
  parseReleaseAssets,
  planPublication,
  publishArchive,
  removeRunArtifacts,
  runArtifacts,
  validateArchiveFileName,
  verifyReleaseAssets,
  type CommandResult,
  type CommandRunner,
} from "@/lib/backup/publication";
import { archivePathFor, DEFAULT_ARCHIVE_FILENAME } from "@/lib/backup/engine";
import { buildManifest, renderReport } from "@/lib/backup/remote";

const STARTED_AT = "2026-12-29T05:30:12.345Z";
const ARCHIVE_NAME = "oeci-production-2026-12-29.dump.enc";
const REPO = "Osborn419/oeci-backups";

const workDirFor = () => mkdtempSync(join(tmpdir(), "oeci-publish-"));

/** A stand-in archive: the publication layer digests bytes, it does not decrypt them. */
function writeArchive(path: string, bytes = 4096): { sha256: string; bytes: number } {
  const payload = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i += 1) payload[i] = (i * 37 + 11) % 251;
  writeFileSync(path, payload);
  return { sha256: createHash("sha256").update(payload).digest("hex"), bytes };
}

function parseArgs(args: string[]): { positional: string[]; flags: Record<string, string | true> } {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const equals = name.indexOf("=");
    if (equals >= 0) {
      flags[name.slice(0, equals)] = name.slice(equals + 1);
      continue;
    }
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[name] = next;
      i += 1;
    } else {
      flags[name] = true;
    }
  }
  return { positional, flags };
}

/**
 * A release store that answers the five `gh` commands the publication uses. Its behaviour
 * is switchable so the failure modes of Run #16 can be reproduced exactly.
 */
class FakeGitHub {
  readonly calls: string[][] = [];
  readonly releases = new Map<string, Map<string, Buffer>>();
  repoPrivate: boolean | null = true;
  failUpload = false;
  /** Run #16: the archive lands on the release under a different name. */
  uploadArchiveAs: string | null = null;
  /** Run #16's sidecar risk: the checksum asset names another archive. */
  checksumNamesFile: string | null = null;
  /** A truncated upload: the asset is listed, but not with the verified bytes. */
  truncateUpload = false;
  corruptDownload = false;
  unreadableAssetJson = false;

  run: CommandRunner = async (_command, args): Promise<CommandResult> => {
    this.calls.push([...args]);
    const [group, sub, ...rest] = args;
    /* `positional` is what follows the subcommand: the tag, then the files. */
    const { positional, flags } = parseArgs(rest);
    const repo = typeof flags.repo === "string" ? flags.repo : "";

    if (group === "api") {
      if (this.repoPrivate === null) return { code: 1, stdout: "", stderr: "HTTP 404: Not Found" };
      assert.equal(repo, "", "gh api takes the repository in the path, not a --repo flag");
      assert.equal(sub, `repos/${REPO}`, "the publication asks about its own destination");
      return { code: 0, stdout: JSON.stringify({ private: this.repoPrivate }), stderr: "" };
    }
    if (group !== "release") return { code: 127, stdout: "", stderr: `unexpected command ${group}` };
    assert.equal(repo, REPO, "every release command names the private destination");

    if (sub === "create") {
      const tag = positional[0];
      if (!tag) return { code: 1, stdout: "", stderr: "no tag" };
      if (this.releases.has(tag)) return { code: 1, stdout: "", stderr: "release already exists" };
      this.releases.set(tag, new Map());
      return { code: 0, stdout: "", stderr: "" };
    }

    if (sub === "upload") {
      const tag = positional[0];
      const release = this.releases.get(tag);
      if (!release) return { code: 1, stdout: "", stderr: "release not found" };
      if (this.failUpload) return { code: 1, stdout: "", stderr: "HTTP 422: Validation Failed" };
      for (const file of positional.slice(1)) {
        if (!existsSync(file)) return { code: 1, stdout: "", stderr: `no such file: ${file}` };
        let name = basename(file);
        let content = readFileSync(file);
        if (name.endsWith(ARCHIVE_SUFFIX) && this.uploadArchiveAs) name = this.uploadArchiveAs;
        if (name.endsWith(ARCHIVE_SUFFIX) && this.truncateUpload) content = content.subarray(0, 16);
        if (name.endsWith(`${ARCHIVE_SUFFIX}.sha256`) && this.checksumNamesFile) {
          /* The digest stays correct; only the file it names changes. */
          const [first, ...others] = content.toString("utf8").split("\n");
          const digest = first.trim().split(/\s+/)[0];
          content = Buffer.from([`${digest}  ${this.checksumNamesFile}`, ...others].join("\n"));
        }
        release.set(name, Buffer.from(content));
      }
      return { code: 0, stdout: "", stderr: "" };
    }

    if (sub === "view") {
      const tag = positional[0];
      const release = this.releases.get(tag);
      if (!release) return { code: 1, stdout: "", stderr: "release not found" };
      if (flags.json === "assets") {
        if (this.unreadableAssetJson) return { code: 0, stdout: "not json at all", stderr: "" };
        const assets = [...release.entries()].map(([name, content]) => ({ name, size: content.length }));
        return { code: 0, stdout: JSON.stringify({ assets }), stderr: "" };
      }
      return { code: 0, stdout: JSON.stringify({ tagName: tag }), stderr: "" };
    }

    if (sub === "download") {
      const tag = positional[0];
      const release = this.releases.get(tag);
      if (!release) return { code: 1, stdout: "", stderr: "release not found" };
      const pattern = typeof flags.pattern === "string" ? flags.pattern : "";
      const dir = typeof flags.dir === "string" ? flags.dir : "";
      const content = release.get(pattern);
      if (!content) return { code: 1, stdout: "", stderr: "no assets match the requested pattern" };
      mkdirSync(dir, { recursive: true });
      const bytes = Buffer.from(content);
      if (this.corruptDownload && pattern.endsWith(ARCHIVE_SUFFIX)) bytes[bytes.length - 1] ^= 0xff;
      writeFileSync(join(dir, pattern), bytes);
      return { code: 0, stdout: "", stderr: "" };
    }

    if (sub === "delete") {
      const tag = positional[0];
      this.releases.delete(tag);
      return { code: 0, stdout: "", stderr: "" };
    }

    return { code: 127, stdout: "", stderr: `unexpected release subcommand ${sub}` };
  };

  /** The asset names on a release, or null when the release does not exist. */
  assetsOn(tag: string): string[] | null {
    const release = this.releases.get(tag);
    return release ? [...release.keys()].sort() : null;
  }

  commands(): string[] {
    return this.calls.map((args) => args.slice(0, 2).join(" "));
  }
}

/* ------------------------------------------------------- the authoritative name */

test("the archive's name is derived from the run's start time, in one place", () => {
  assert.equal(archiveNameFor(STARTED_AT), ARCHIVE_NAME);
  assert.equal(archiveNameFor("2026-01-05T00:00:00.000Z"), "oeci-production-2026-01-05.dump.enc");
  assert.throws(() => archiveNameFor("yesterday"), /not an ISO-8601/);
  assert.throws(() => archiveNameFor(""), /not an ISO-8601/);
});

test("the engine writes the name it was given, and returns that exact path", () => {
  const work = workDirFor();
  assert.equal(archivePathFor(work, ARCHIVE_NAME), `${work}/${ARCHIVE_NAME}`);
  assert.equal(basename(archivePathFor(work, ARCHIVE_NAME)), ARCHIVE_NAME);
  assert.equal(archivePathFor(work), `${work}/${DEFAULT_ARCHIVE_FILENAME}`);

  for (const bad of ["../escape.dump.enc", "sub/dir.dump.enc", "..", ".", ".hidden.dump.enc"]) {
    assert.throws(() => archivePathFor(work, bad), /path separator|plain file name/, `${bad} must be refused`);
  }
});

test("an archive name that cannot be a file and an asset is refused", () => {
  assert.deepEqual(validateArchiveFileName(ARCHIVE_NAME), { ok: true });
  for (const bad of ["", "oeci-production-2026-12-29.tar.gz", "../x.dump.enc", "a/b.dump.enc", ".dump.enc", "-x.dump.enc"]) {
    assert.equal(validateArchiveFileName(bad).ok, false, `${bad} must be refused`);
  }
});

/* ------------------------------------------------------------- the manifest */

test("the manifest names the archive that was actually written, not a second name", () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);

  const manifest = buildManifest({
    startedAtUtc: STARTED_AT,
    finishedAtUtc: "2026-12-29T05:41:00.000Z",
    mode: "full",
    serverVersion: "17.6",
    pgDumpVersion: "pg_dump (PostgreSQL) 17.6",
    host: "runner",
    database: "postgres",
    connections: 3,
    archivePath,
    archiveBytes: bytes,
    archiveSha256: sha256,
    restoreDatabase: "oeci_verify_1",
    timings: { dumpSeconds: 1, encryptSeconds: 0, restoreSeconds: 2, compareSeconds: 3 },
    cpuSeconds: 4,
    peakMemoryMb: 128,
    differences: [],
    verdict: "verified",
  });

  assert.equal(manifest.archive.name, ARCHIVE_NAME);
  assert.equal(manifest.archive.name, basename(archivePath), "the manifest describes the file's own name");
  assert.equal(manifest.archive.sha256, sha256);
  assert.equal(manifest.archive.bytes, bytes);
  assert.match(renderReport(manifest, []), new RegExp(`Archive: ${ARCHIVE_NAME}`));
});

/* ------------------------------------------------------ plan and checksum */

test("the checksum sidecar names the archive and parses back to it", () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);

  const planned = planPublication({
    archivePath, archiveName: ARCHIVE_NAME, sha256, bytes, authenticatedBytes: 4000,
    startedAtUtc: STARTED_AT, workDir: work,
  });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;

  assert.equal(planned.plan.checksumName, checksumNameFor(ARCHIVE_NAME));
  assert.equal(planned.plan.checksumName, `${ARCHIVE_NAME}.sha256`);
  assert.deepEqual(planned.plan.assetNames, [ARCHIVE_NAME, `${ARCHIVE_NAME}.sha256`]);
  assert.equal(planned.plan.tag, "backup-2026-12-29T05-30-12-345Z");

  const parsed = parseChecksum(planned.plan.checksumText);
  assert.ok(parsed, "the sidecar parses");
  assert.equal(parsed.sha256, sha256);
  assert.equal(parsed.fileName, ARCHIVE_NAME, "the checksum references the exact archive");
  assert.equal(parsed.authenticatedBytes, 4000);

  /* `sha256sum -c` must stay usable on a download: the digest line first, comments after. */
  assert.match(planned.plan.checksumText.split("\n")[0], new RegExp(`^${sha256}  ${ARCHIVE_NAME}$`));
  assert.equal(parseChecksum(`${sha256}  a.dump.enc\n${sha256}  b.dump.enc\n`), null, "two digest lines are ambiguous");
  assert.equal(parseChecksum("no digest here\n"), null);
  assert.equal(checksumTextFor({ sha256, archiveName: ARCHIVE_NAME, authenticatedBytes: null }).includes("unknown"), true);
});

test("Run #16: a plan whose name disagrees with the file on disk is refused", () => {
  const work = workDirFor();
  /* The engine wrote backup.dump.enc; the script intended to publish the dated name. This
     is the exact pair that made Run #16 upload a file that never existed. */
  const archivePath = archivePathFor(work);
  const { sha256, bytes } = writeArchive(archivePath);

  const planned = planPublication({
    archivePath, archiveName: ARCHIVE_NAME, sha256, bytes, authenticatedBytes: null,
    startedAtUtc: STARTED_AT, workDir: work,
  });
  assert.equal(planned.ok, false);
  if (planned.ok) return;
  const reasons = planned.reasons.join(" | ");
  assert.match(reasons, /archive on disk is named "backup\.dump\.enc" but the run is publishing "oeci-production-2026-12-29\.dump\.enc"/);
});

test("a missing, empty, short or wrong-sized archive is refused", () => {
  const work = workDirFor();
  const missing = planPublication({
    archivePath: join(work, ARCHIVE_NAME), archiveName: ARCHIVE_NAME, sha256: "0".repeat(64), bytes: 10,
    authenticatedBytes: null, startedAtUtc: STARTED_AT, workDir: work,
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.reasons.join(" | "), /no archive exists/);

  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  writeFileSync(archivePath, "");
  const empty = planPublication({ archivePath, archiveName: ARCHIVE_NAME, sha256: "0".repeat(64), bytes: 10, authenticatedBytes: null, startedAtUtc: STARTED_AT, workDir: work });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.reasons.join(" | "), /is empty/);

  const { sha256, bytes } = writeArchive(archivePath);
  const short = planPublication({ archivePath, archiveName: ARCHIVE_NAME, sha256, bytes: bytes + 1, authenticatedBytes: null, startedAtUtc: STARTED_AT, workDir: work });
  assert.equal(short.ok, false);
  if (!short.ok) assert.match(short.reasons.join(" | "), /the verified archive was \d+ bytes/);

  const badDigest = planPublication({ archivePath, archiveName: ARCHIVE_NAME, sha256: "not-a-digest", bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT, workDir: work });
  assert.equal(badDigest.ok, false);
  if (!badDigest.ok) assert.match(badDigest.reasons.join(" | "), /is not a SHA-256 digest/);
});

/* ---------------------------------------------------------- release assets */

test("the release listing must hold the archive and its checksum, once each", () => {
  const ok = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME, checksumName: checksumNameFor(ARCHIVE_NAME), archiveBytes: 4096,
    assets: [{ name: ARCHIVE_NAME, size: 4096 }, { name: `${ARCHIVE_NAME}.sha256`, size: 130 }],
  });
  assert.deepEqual(ok, { ok: true, reasons: [] });

  const missingArchive = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME, checksumName: checksumNameFor(ARCHIVE_NAME), archiveBytes: 4096,
    assets: [{ name: `${ARCHIVE_NAME}.sha256`, size: 130 }],
  });
  assert.equal(missingArchive.ok, false);
  assert.match(missingArchive.reasons.join(" | "), /does not list the archive/);

  const duplicated = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME, checksumName: checksumNameFor(ARCHIVE_NAME), archiveBytes: 4096,
    assets: [{ name: ARCHIVE_NAME, size: 4096 }, { name: ARCHIVE_NAME, size: 4096 }, { name: `${ARCHIVE_NAME}.sha256`, size: 130 }],
  });
  assert.equal(duplicated.ok, false);
  assert.match(duplicated.reasons.join(" | "), /2 times/);

  const emptyAsset = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME, checksumName: checksumNameFor(ARCHIVE_NAME), archiveBytes: 4096,
    assets: [{ name: ARCHIVE_NAME, size: 0 }, { name: `${ARCHIVE_NAME}.sha256`, size: 130 }],
  });
  assert.equal(emptyAsset.ok, false);
  assert.match(emptyAsset.reasons.join(" | "), /is empty/);

  const wrongSize = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME, checksumName: checksumNameFor(ARCHIVE_NAME), archiveBytes: 4096,
    assets: [{ name: ARCHIVE_NAME, size: 1024 }, { name: `${ARCHIVE_NAME}.sha256`, size: 130 }],
  });
  assert.equal(wrongSize.ok, false);
  assert.match(wrongSize.reasons.join(" | "), /is 1024 bytes/);
});

test("Run #16: an archive stored under the wrong name is refused by the listing", () => {
  /* This is the state the failed run was heading for: the release holds an archive, but
     not the one the manifest, the checksum and the read-back are about. */
  const checked = verifyReleaseAssets({
    archiveName: ARCHIVE_NAME,
    checksumName: checksumNameFor(ARCHIVE_NAME),
    archiveBytes: 4096,
    assets: [{ name: "oeci-production.dump.enc", size: 4096 }, { name: "oeci-production.dump.enc.sha256", size: 130 }],
  });
  assert.equal(checked.ok, false);
  const reasons = checked.reasons.join(" | ");
  assert.match(reasons, /does not list the archive oeci-production-2026-12-29\.dump\.enc/);
  assert.match(reasons, /holds an archive under a different name \(oeci-production\.dump\.enc\)/);
  assert.match(reasons, /does not list the checksum oeci-production-2026-12-29\.dump\.enc\.sha256/);
});

test("an unreadable asset listing is not treated as an empty or a good one", () => {
  assert.equal(parseReleaseAssets("not json"), null);
  assert.equal(parseReleaseAssets('{"assets":"none"}'), null);
  assert.equal(parseReleaseAssets('{"assets":[{"size":1}]}'), null);
  assert.deepEqual(parseReleaseAssets('{"assets":[{"name":"a","size":3}]}'), [{ name: "a", size: 3 }]);
});

/* ---------------------------------------------------- publication, end to end */

test("the uploaded file is the archive the engine wrote, and the read-back proves it", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: bytes - 96, startedAtUtc: STARTED_AT,
  });

  assert.equal(published.ok, true, published.ok ? "" : published.reasons.join(" | "));
  if (!published.ok) return;

  /* The uploader selected the real file, and the real file only. */
  const upload = gh.calls.find((args) => args[0] === "release" && args[1] === "upload");
  assert.ok(upload, "an upload happened");
  assert.deepEqual(upload.slice(2, 5), ["backup-2026-12-29T05-30-12-345Z", archivePath, join(work, `${ARCHIVE_NAME}.sha256`)]);
  assert.ok(existsSync(archivePath), "the upload names the archive on disk");

  /* The release holds exactly the authoritative name and its checksum. */
  assert.deepEqual(gh.assetsOn("backup-2026-12-29T05-30-12-345Z"), [`${ARCHIVE_NAME}.sha256`, ARCHIVE_NAME].sort());

  /* The listing check asked for the authoritative name. */
  const listing = gh.calls.find((args) => args[1] === "view" && args.includes("assets"));
  assert.ok(listing);

  /* The read-back downloaded that name, and the digest is the verified one. */
  assert.equal(published.remoteSha, sha256);
  assert.equal(published.remoteBytes, bytes);
  const downloads = gh.calls.filter((args) => args[1] === "download");
  assert.deepEqual(downloads.map((args) => args[args.indexOf("--pattern") + 1]), [ARCHIVE_NAME, `${ARCHIVE_NAME}.sha256`]);
  assert.equal(published.plan.archiveName, ARCHIVE_NAME);
  assert.equal(published.plan.checksumPath, join(work, `${ARCHIVE_NAME}.sha256`));
  assert.equal(published.plan.readbackDir, join(work, "readback"));
});

test("Run #16: an upload under a different name fails, and the foreign release is left alone", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.uploadArchiveAs = "oeci-production.dump.enc";

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });

  assert.equal(published.ok, false, "a release holding a differently-named archive is not a published backup");
  if (published.ok) return;
  assert.match(published.reasons.join(" | "), /different name \(oeci-production\.dump\.enc\)/);
  assert.equal(published.releaseCreated, true);
  assert.equal(published.releaseRemoved, false, "the release holds an asset this run did not upload by name, so it is not deleted");
  assert.equal(gh.commands().includes("release delete"), false);
});

test("a failed upload is rolled back rather than left as an empty release", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.failUpload = true;

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });

  assert.equal(published.ok, false);
  if (published.ok) return;
  assert.match(published.reasons.join(" | "), /gh release upload failed/);
  assert.equal(published.releaseRemoved, true);
  assert.ok(gh.commands().includes("release delete"), "the empty release was deleted");
  assert.equal(gh.releases.size, 0, "no release survives a failed publication");
});

test("a truncated upload fails verification and is not reported as a backup", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.truncateUpload = true;

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  if (!published.ok) assert.match(published.reasons.join(" | "), /is 16 bytes, the verified archive is 4096 bytes/);
});

test("a corrupted read-back fails on the digest", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.corruptDownload = true;

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  if (!published.ok) assert.match(published.reasons.join(" | "), /does not match the verified digest/);
});

test("a checksum asset that names another archive fails, even when the digest matches", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.checksumNamesFile = "oeci-production.dump.enc";

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  if (!published.ok) assert.match(published.reasons.join(" | "), /names "oeci-production\.dump\.enc" rather than/);
});

test("an unreadable asset listing prevents publication", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const gh = new FakeGitHub();
  gh.unreadableAssetJson = true;

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  if (!published.ok) assert.match(published.reasons.join(" | "), /not readable JSON/);
});

test("a missing archive never reaches the release, and no release is created", async () => {
  const work = workDirFor();
  const gh = new FakeGitHub();
  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath: join(work, ARCHIVE_NAME),
    archiveName: ARCHIVE_NAME, sha256: "0".repeat(64), bytes: 0, authenticatedBytes: null,
    startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  assert.deepEqual(gh.commands(), [], "nothing at all was sent to the destination");
});

test("an archive that changed after verification is not uploaded", async () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  writeArchive(archivePath, 8192); /* rewritten after the digest was verified */
  const gh = new FakeGitHub();

  const published = await publishArchive({
    run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
    sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
  });
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.match(published.reasons.join(" | "), /now digests to|the archive on disk is 8192 bytes/);
  }
  assert.deepEqual(gh.commands(), [], "a changed archive is refused before a release exists");
});

test("an unreadable or public destination is refused before anything is created", async () => {
  for (const state of [null, false]) {
    const work = workDirFor();
    const archivePath = archivePathFor(work, ARCHIVE_NAME);
    const { sha256, bytes } = writeArchive(archivePath);
    const gh = new FakeGitHub();
    gh.repoPrivate = state;

    const published = await publishArchive({
      run: gh.run, repo: REPO, workDir: work, archivePath, archiveName: ARCHIVE_NAME,
      sha256, bytes, authenticatedBytes: null, startedAtUtc: STARTED_AT,
    });
    assert.equal(published.ok, false, `private=${String(state)} must refuse`);
    assert.equal(gh.releases.size, 0, "no release is created for a destination that is not private");
    assert.equal(gh.commands().includes("release create"), false);
  }
});

/* ---------------------------------------------------------------- cleanup */

test("cleanup removes this run's files and nothing else", () => {
  const work = workDirFor();
  const archivePath = archivePathFor(work, ARCHIVE_NAME);
  const { sha256, bytes } = writeArchive(archivePath);
  const checksumPath = join(work, checksumNameFor(ARCHIVE_NAME));
  writeFileSync(checksumPath, checksumTextFor({ sha256, archiveName: ARCHIVE_NAME, authenticatedBytes: bytes - 96 }));
  mkdirSync(join(work, "readback"), { recursive: true });
  writeFileSync(join(work, "readback", ARCHIVE_NAME), "copy");
  writeFileSync(join(work, "ca.pem"), "certificate");
  writeFileSync(join(work, "backup-report.md"), "report");
  writeFileSync(join(work, "manifest.json"), "{}");

  /* A previous backup and an unrelated file share the directory: neither may be touched. */
  const previous = join(work, "oeci-production-2026-12-28.dump.enc");
  const unrelated = join(work, "notes.txt");
  writeFileSync(previous, "yesterday's archive");
  writeFileSync(unrelated, "a note");

  const paths = runArtifacts({
    paths: [archivePath, checksumPath, join(work, "readback"), join(work, "ca.pem"), join(work, "backup-report.md"), join(work, "manifest.json")],
  });
  const result = removeRunArtifacts({ workDir: work, paths });

  assert.deepEqual(result.errors, []);
  for (const gone of [archivePath, checksumPath, join(work, "readback"), join(work, "ca.pem"), join(work, "backup-report.md"), join(work, "manifest.json")]) {
    assert.equal(existsSync(gone), false, `${gone} must be removed`);
  }
  assert.equal(readFileSync(previous, "utf8"), "yesterday's archive", "a previous backup survives");
  assert.equal(readFileSync(unrelated, "utf8"), "a note", "an unrelated file survives");
  assert.ok(result.removed.includes(archivePath));
  assert.equal(result.removed.includes(previous), false, "cleanup never reported the previous archive");
});

test("cleanup refuses a path outside the run's working directory", () => {
  const work = workDirFor();
  const outside = join(mkdtempSync(join(tmpdir(), "oeci-elsewhere-")), "oeci-production-2026-12-27.dump.enc");
  writeFileSync(outside, "an archive someone kept");

  const result = removeRunArtifacts({ workDir: work, paths: [outside, join(work, "does-not-exist.pem")] });
  assert.equal(existsSync(outside), true, "a file outside the run is never deleted");
  assert.match(result.errors.join(" | "), /outside the run's working directory/);
  assert.ok(result.kept.includes(join(work, "does-not-exist.pem")), "an absent file is reported as kept, not as an error");
});

test("the artifact list is the run's own files, de-duplicated and inside the working directory", () => {
  const work = workDirFor();
  const archivePath = join(work, ARCHIVE_NAME);
  const paths = runArtifacts({
    paths: [
      archivePath,
      join(work, `${ARCHIVE_NAME}.sha256`),
      join(work, "readback"),
      join(work, "backup-report.md"),
      null,
      undefined,
      archivePath,
    ],
  });
  assert.equal(new Set(paths).size, paths.length, "no duplicates");
  assert.equal(paths.filter((path) => path === archivePath).length, 1);
  assert.deepEqual(
    paths.sort(),
    [
      join(work, ARCHIVE_NAME),
      join(work, `${ARCHIVE_NAME}.sha256`),
      join(work, "backup-report.md"),
      join(work, "readback"),
    ].sort(),
  );

  /* The default engine name is not part of a managed run: nothing sweeps for it. */
  assert.equal(paths.includes(join(work, DEFAULT_ARCHIVE_FILENAME)), false);
  rmSync(work, { recursive: true, force: true });
});
