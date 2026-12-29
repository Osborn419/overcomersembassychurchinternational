/**
 * Publishing a verified archive: one file, one name, one path, everywhere.
 *
 * Run #16 failed here. The engine wrote the archive at `<work>/backup.dump.enc`, the
 * script uploaded `<work>/oeci-production.dump.enc` (a file that never existed) and the
 * manifest described `oeci-production-<date>.dump.enc`. Three modules each built a name
 * from their own assumptions, so the release was created, then the upload failed, then
 * the listing check, the `.sha256` name, the download pattern, the read-back path and the
 * cleanup all disagreed as well. The run left an empty release behind and could not have
 * proved anything even if the upload had succeeded.
 *
 * The repair is structural rather than a corrected string: the caller generates the
 * archive once, keeps its real path, and passes that path here. Every later step — the
 * manifest name, the checksum sidecar, the uploaded file, the asset listing, the
 * download pattern, the read-back digest and the cleanup list — is derived from
 * `basename(archivePath)` or from the path itself. Nothing in this module invents a
 * filename, and anything that disagrees with the file on disk is a refusal, not a
 * warning.
 *
 * Import-safe: no top-level work, no environment reading, and the `gh` calls go through
 * an injected runner, which is what lets the regression suite drive the whole publication
 * against a fake `gh` without a token, a network or a release.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import { finished } from "node:stream/promises";
import { isPrivateRepository } from "./production-connection";
import { verifyReadBack } from "./remote";

export type CommandResult = { code: number; stdout: string; stderr: string };
/** The one command runner the publication uses. `engine.runCommand` satisfies it. */
export type CommandRunner = (command: string, args: string[], env?: Record<string, string>) => Promise<CommandResult>;
export type Log = (message: string) => void;

/** The suffix every publishable archive carries. */
export const ARCHIVE_SUFFIX = ".dump.enc";

/** A digest has to be a real SHA-256 before it is written anywhere. */
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * The authoritative archive filename for a run, derived from nothing but its start time.
 *
 * This is the only place a backup archive's name is constructed. It is passed *into* the
 * engine, so the file on disk, the manifest, the checksum sidecar and the release asset
 * are the same name by construction rather than by coincidence.
 */
export function archiveNameFor(startedAtUtc: string): string {
  const date = /^\d{4}-\d{2}-\d{2}/.exec(startedAtUtc)?.[0];
  if (!date) throw new Error(`the run's start time "${startedAtUtc}" is not an ISO-8601 UTC timestamp, so no archive name can be derived from it`);
  return `oeci-production-${date}${ARCHIVE_SUFFIX}`;
}

/**
 * A name that can be a file in this run's directory and an asset on a release, or a
 * refusal. A separator, a parent reference or a foreign suffix is refused here rather
 * than at the upload, where the failure would only be found after a dump.
 */
export function validateArchiveFileName(name: string): { ok: true } | { ok: false; reason: string } {
  if (!name) return { ok: false, reason: "the archive name is empty" };
  if (name !== basename(name)) return { ok: false, reason: `the archive name "${name}" contains a path separator` };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
    return { ok: false, reason: `the archive name "${name}" is not a plain asset name (letters, digits, dot, dash, underscore)` };
  }
  if (!name.endsWith(ARCHIVE_SUFFIX)) {
    return { ok: false, reason: `the archive name "${name}" does not end in ${ARCHIVE_SUFFIX}, so it would not be recognised as an encrypted dump` };
  }
  return { ok: true };
}

/** The checksum sidecar's name, derived from the archive's own name. Never restated. */
export function checksumNameFor(archiveName: string): string {
  return `${archiveName}.sha256`;
}

/**
 * The sidecar's content, in `sha256sum -c` form: the digest line first, then the
 * authentication detail as a comment so `sha256sum -c` stays usable on the download.
 */
export function checksumTextFor(input: { sha256: string; archiveName: string; authenticatedBytes: number | null }): string {
  const digest = input.sha256.toLowerCase();
  const comment = input.authenticatedBytes === null
    ? "# authenticated ciphertext length is unknown for this run"
    : `# authenticated ciphertext ${input.authenticatedBytes} bytes`;
  return `${digest}  ${input.archiveName}\n${comment}\n`;
}

export type ParsedChecksum = { sha256: string; fileName: string; authenticatedBytes: number | null };

/**
 * Reads a sidecar back. Exactly one digest line, naming exactly one file, or nothing:
 * two digest lines mean two archives and an ambiguous read-back.
 */
export function parseChecksum(text: string): ParsedChecksum | null {
  let found: ParsedChecksum | null = null;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith("#")) continue;
    const match = /^([0-9a-fA-F]{64})[ \t]+\*?(.+)$/.exec(line);
    if (!match) continue;
    if (found) return null;
    found = { sha256: match[1].toLowerCase(), fileName: match[2].trim(), authenticatedBytes: null };
  }
  if (!found) return null;
  const detail = /^#\s*authenticated ciphertext (\d+) bytes\s*$/m.exec(text);
  found.authenticatedBytes = detail ? Number(detail[1]) : null;
  return found;
}

export type PublicationPlan = {
  /** The real file: the one the engine wrote and the one that gets uploaded. */
  archivePath: string;
  archiveName: string;
  archiveBytes: number;
  archiveSha256: string;
  checksumPath: string;
  checksumName: string;
  checksumText: string;
  tag: string;
  readbackDir: string;
  assetNames: string[];
};

export type PlanResult = { ok: true; plan: PublicationPlan } | { ok: false; reasons: string[] };

/**
 * Turns the verified archive into a publication plan, refusing rather than repairing.
 *
 * `archiveName` is the name the caller asked the engine for; `archivePath` is what the
 * engine actually returned. They must agree — that single check is the Run #16 failure
 * made impossible. The file must exist, be non-empty, be the size that was verified, and
 * carry a well-formed digest, because a release asset that is empty or short is not a
 * backup.
 */
export function planPublication(input: {
  archivePath: string;
  archiveName: string;
  sha256: string;
  bytes: number;
  authenticatedBytes: number | null;
  startedAtUtc: string;
  workDir: string;
}): PlanResult {
  const reasons: string[] = [];

  const name = validateArchiveFileName(input.archiveName);
  if (!name.ok) reasons.push(name.reason);

  if (!isAbsolute(input.archivePath)) reasons.push(`the archive path "${input.archivePath}" is not absolute, so it cannot be the file that was verified`);
  const onDisk = basename(input.archivePath);
  if (onDisk !== input.archiveName) {
    reasons.push(`the archive on disk is named "${onDisk}" but the run is publishing "${input.archiveName}"; one of them is not the verified archive`);
  }
  if (!existsSync(input.archivePath)) {
    reasons.push(`no archive exists at ${input.archivePath}`);
    return { ok: false, reasons };
  }
  const actualBytes = statSync(input.archivePath).size;
  if (actualBytes === 0) reasons.push(`the archive at ${input.archivePath} is empty`);
  if (input.bytes <= 0) reasons.push(`the verified archive size is ${input.bytes} bytes, which cannot be a dump`);
  if (actualBytes !== input.bytes) {
    reasons.push(`the archive on disk is ${actualBytes} bytes, the verified archive was ${input.bytes} bytes`);
  }
  if (!SHA256.test(input.sha256.toLowerCase())) reasons.push(`"${input.sha256}" is not a SHA-256 digest`);

  const archiveName = input.archiveName;
  const checksumName = checksumNameFor(archiveName);
  const checksumPath = join(input.workDir, checksumName);

  /* The sidecar must sit beside the archive and be a different file, or writing it would
     overwrite the archive it describes. */
  if (resolve(checksumPath) === resolve(input.archivePath)) reasons.push("the checksum sidecar would overwrite the archive");

  if (reasons.length) return { ok: false, reasons };

  return {
    ok: true,
    plan: {
      archivePath: input.archivePath,
      archiveName,
      archiveBytes: input.bytes,
      archiveSha256: input.sha256.toLowerCase(),
      checksumPath,
      checksumName,
      checksumText: checksumTextFor({ sha256: input.sha256, archiveName, authenticatedBytes: input.authenticatedBytes }),
      tag: `backup-${input.startedAtUtc.replace(/[:.]/g, "-")}`,
      readbackDir: join(input.workDir, "readback"),
      assetNames: [archiveName, checksumName],
    },
  };
}

export type ReleaseAsset = { name: string; size?: number | null };

/**
 * What the release actually holds, compared with what was uploaded.
 *
 * `gh release view --json assets` is parsed rather than substring-matched: the old check
 * passed as soon as the manifest's name appeared anywhere in the JSON, which is true of a
 * name that was never uploaded. A missing asset, a duplicated asset, an empty asset, an
 * asset of the wrong size, or an archive sitting under a different name all refuse.
 */
export function verifyReleaseAssets(input: {
  archiveName: string;
  checksumName: string;
  archiveBytes: number;
  assets: ReleaseAsset[];
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const names = input.assets.map((asset) => asset.name);
  const count = (name: string) => names.filter((value) => value === name).length;

  if (count(input.archiveName) === 0) reasons.push(`the release does not list the archive ${input.archiveName}`);
  if (count(input.archiveName) > 1) reasons.push(`the release lists ${input.archiveName} ${count(input.archiveName)} times`);
  if (count(input.checksumName) === 0) reasons.push(`the release does not list the checksum ${input.checksumName}`);
  if (count(input.checksumName) > 1) reasons.push(`the release lists ${input.checksumName} ${count(input.checksumName)} times`);

  for (const asset of input.assets) {
    if (asset.name === input.archiveName) {
      if (asset.size === 0) reasons.push(`the uploaded archive ${asset.name} is empty`);
      else if (typeof asset.size === "number" && asset.size !== input.archiveBytes) {
        reasons.push(`the uploaded archive ${asset.name} is ${asset.size} bytes, the verified archive is ${input.archiveBytes} bytes`);
      }
      continue;
    }
    if (asset.name.endsWith(ARCHIVE_SUFFIX)) {
      reasons.push(`the release holds an archive under a different name (${asset.name}); the verified archive is ${input.archiveName}`);
    }
  }

  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
}

/** Reads the assets out of `gh release view --json assets`, or null if it cannot be read. */
export function parseReleaseAssets(stdout: string): ReleaseAsset[] | null {
  try {
    const parsed = JSON.parse(stdout) as { assets?: unknown };
    if (!Array.isArray(parsed.assets)) return null;
    const assets: ReleaseAsset[] = [];
    for (const entry of parsed.assets) {
      if (!entry || typeof entry !== "object") return null;
      const name = (entry as { name?: unknown }).name;
      if (typeof name !== "string" || !name) return null;
      const size = (entry as { size?: unknown }).size;
      assets.push({ name, size: typeof size === "number" ? size : null });
    }
    return assets;
  } catch {
    return null;
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash("sha256");
  await finished(createReadStream(path).on("data", (chunk) => hash.update(chunk)));
  return hash.digest("hex");
}

export type PublishResult =
  | { ok: true; plan: PublicationPlan; remoteSha: string; remoteBytes: number }
  | { ok: false; reasons: string[]; releaseCreated: boolean; releaseRemoved: boolean | null };

/**
 * Uploads the verified archive and its checksum, then proves what storage received.
 *
 * Every failure returns a result instead of exiting, so the caller can clean up its
 * temporary files before it fails the job. A release this call created but could not
 * populate is deleted again: an empty release that says "Production backup" is worse than
 * no release, because it is evidence of a backup that does not exist. Only the release
 * created by this invocation is ever removed, and only while it holds nothing but the
 * assets this invocation uploaded.
 */
export async function publishArchive(options: {
  run: CommandRunner;
  repo: string;
  workDir: string;
  archivePath: string;
  archiveName: string;
  sha256: string;
  bytes: number;
  authenticatedBytes: number | null;
  startedAtUtc: string;
  log?: Log;
  notes?: string;
}): Promise<PublishResult> {
  const log: Log = options.log ?? (() => {});
  const planned = planPublication({
    archivePath: options.archivePath,
    archiveName: options.archiveName,
    sha256: options.sha256,
    bytes: options.bytes,
    authenticatedBytes: options.authenticatedBytes,
    startedAtUtc: options.startedAtUtc,
    workDir: options.workDir,
  });
  if (!planned.ok) return { ok: false, reasons: planned.reasons, releaseCreated: false, releaseRemoved: null };
  const plan = planned.plan;

  /* The bytes about to be uploaded are digested again. A file that changed since it was
     verified is not the archive that was restored and compared. */
  const diskSha = await sha256Of(plan.archivePath);
  if (diskSha !== plan.archiveSha256) {
    return {
      ok: false,
      reasons: [`the archive at ${plan.archivePath} now digests to ${diskSha}, but the verified digest was ${plan.archiveSha256}`],
      releaseCreated: false,
      releaseRemoved: null,
    };
  }

  writeFileSync(plan.checksumPath, plan.checksumText, { mode: 0o600 });

  /* The destination must be private, and we ask rather than assume. */
  const metadata = await options.run("gh", ["api", `repos/${options.repo}`]);
  if (metadata.code !== 0) {
    return {
      ok: false,
      reasons: [`the destination ${options.repo} could not be read; refusing to publish to a repository whose privacy cannot be established`],
      releaseCreated: false,
      releaseRemoved: null,
    };
  }
  let parsed: { private?: unknown } = {};
  try {
    parsed = JSON.parse(metadata.stdout) as { private?: unknown };
  } catch {
    return { ok: false, reasons: [`the destination ${options.repo} returned unreadable metadata; refusing to publish`], releaseCreated: false, releaseRemoved: null };
  }
  if (!isPrivateRepository(parsed)) {
    return {
      ok: false,
      reasons: [`the destination ${options.repo} is not private; an encrypted backup is still not for public storage`],
      releaseCreated: false,
      releaseRemoved: null,
    };
  }

  const create = await options.run("gh", [
    "release", "create", plan.tag, "--repo", options.repo,
    "--title", `Production backup ${plan.tag}`,
    "--notes", options.notes ?? "Encrypted production backup. The passphrase is held separately and is not stored here.",
    "--latest=false",
  ]);
  let releaseCreated = create.code === 0;
  if (create.code !== 0) {
    /* `gh` can fail after the release exists. Ask, so a release that was created is still
       rolled back rather than left behind. */
    releaseCreated = (await options.run("gh", ["release", "view", plan.tag, "--repo", options.repo, "--json", "tagName"])).code === 0;
    if (!releaseCreated) {
      return { ok: false, reasons: [`gh release create failed: ${create.stderr.trim().slice(0, 300)}`], releaseCreated: false, releaseRemoved: null };
    }
  }

  const fail = async (reasons: string[]): Promise<PublishResult> => {
    const removed = await rollbackRelease(options.run, options.repo, plan, log);
    return { ok: false, reasons, releaseCreated: true, releaseRemoved: removed };
  };

  const upload = await options.run("gh", [
    "release", "upload", plan.tag, plan.archivePath, plan.checksumPath, "--repo", options.repo,
  ]);
  if (upload.code !== 0) return await fail([`gh release upload failed: ${upload.stderr.trim().slice(0, 300)}`]);

  const listed = await options.run("gh", ["release", "view", plan.tag, "--repo", options.repo, "--json", "assets"]);
  if (listed.code !== 0) return await fail([`the release assets could not be listed: ${listed.stderr.trim().slice(0, 300)}`]);
  const assets = parseReleaseAssets(listed.stdout);
  if (assets === null) return await fail(["the release asset listing was not readable JSON"]);

  const listing = verifyReleaseAssets({
    archiveName: plan.archiveName,
    checksumName: plan.checksumName,
    archiveBytes: plan.archiveBytes,
    assets,
  });
  if (!listing.ok) return await fail(listing.reasons);

  /* Creating a release proves a release exists, not that it holds the right bytes. */
  mkdirSync(plan.readbackDir, { recursive: true });
  const downloaded = await options.run("gh", [
    "release", "download", plan.tag, "--repo", options.repo, "--pattern", plan.archiveName, "--dir", plan.readbackDir,
  ]);
  if (downloaded.code !== 0) return await fail([`the archive could not be downloaded again for verification: ${downloaded.stderr.trim().slice(0, 300)}`]);

  const readBackPath = join(plan.readbackDir, plan.archiveName);
  if (!existsSync(readBackPath)) return await fail([`the download did not produce ${plan.archiveName}`]);
  const remoteSha = await sha256Of(readBackPath);
  const remoteBytes = statSync(readBackPath).size;

  const checksumDownload = await options.run("gh", [
    "release", "download", plan.tag, "--repo", options.repo, "--pattern", plan.checksumName, "--dir", plan.readbackDir,
  ]);
  const checksumPath = join(plan.readbackDir, plan.checksumName);
  const checksumRaw = checksumDownload.code === 0 && existsSync(checksumPath) ? readFileSync(checksumPath, "utf8") : null;
  const readBack = verifyReadBack({
    localSha: plan.archiveSha256,
    localBytes: plan.archiveBytes,
    remoteSha,
    remoteBytes,
    checksumAssetSha: checksumRaw,
  });
  if (!readBack.ok) return await fail(readBack.reasons);

  /* The sidecar has to name this archive. A digest that matches while naming another file
     is the old failure wearing the new fix as a costume. */
  const sidecar = checksumRaw === null ? null : parseChecksum(checksumRaw);
  if (sidecar === null) return await fail(["the checksum asset could not be parsed as a single digest line"]);
  if (sidecar.fileName !== plan.archiveName) {
    return await fail([`the checksum asset names "${sidecar.fileName}" rather than "${plan.archiveName}"`]);
  }

  log(`published ${plan.archiveName}: ${remoteBytes} bytes, SHA-256 ${remoteSha}, release ${plan.tag} in ${options.repo}`);
  return { ok: true, plan, remoteSha, remoteBytes };
}

/**
 * Removes a release this run created but could not populate. It is deliberately timid:
 * any asset that this run did not upload means the release is not solely ours, so it is
 * left alone and the caller reports that instead of destroying evidence.
 */
async function rollbackRelease(run: CommandRunner, repo: string, plan: PublicationPlan, log: Log): Promise<boolean | null> {
  const view = await run("gh", ["release", "view", plan.tag, "--repo", repo, "--json", "assets"]);
  if (view.code !== 0) {
    log(`::notice title=Publication::release ${plan.tag} does not exist, so there is nothing to roll back`);
    return true;
  }
  const assets = parseReleaseAssets(view.stdout);
  if (assets === null) {
    log(`::warning title=Publication::release ${plan.tag} could not be read, so it was not removed; delete it by hand if it is empty`);
    return false;
  }
  const foreign = assets.filter((asset) => !plan.assetNames.includes(asset.name));
  if (foreign.length > 0) {
    log(`::warning title=Publication::release ${plan.tag} holds assets this run did not upload (${foreign.map((a) => a.name).join(", ")}); leaving it in place rather than deleting someone else's release`);
    return false;
  }
  const deleted = await run("gh", ["release", "delete", plan.tag, "--repo", repo, "--yes", "--cleanup-tag"]);
  if (deleted.code !== 0) {
    log(`::warning title=Publication::the empty release ${plan.tag} could not be removed: ${deleted.stderr.trim().slice(0, 200)}`);
    return false;
  }
  const gone = await run("gh", ["release", "view", plan.tag, "--repo", repo, "--json", "tagName"]);
  if (gone.code === 0) {
    log(`::warning title=Publication::the empty release ${plan.tag} is still listed after deletion`);
    return false;
  }
  log(`the release ${plan.tag} was created, held nothing verifiable, and has been removed`);
  return true;
}

/**
 * The list of paths a run may delete, normalised and de-duplicated.
 *
 * The caller names its own files — this module does not know what a report or a
 * certificate is called — and nothing is ever returned that the caller did not name. That
 * is what makes cleanup an explicit list instead of a glob over a directory that could
 * hold a previous archive, the owner's copy, or the checkout.
 */
export function runArtifacts(input: { paths: (string | null | undefined)[] }): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const path of input.paths) {
    if (!path) continue;
    const full = resolve(path);
    if (seen.has(full)) continue;
    seen.add(full);
    unique.push(full);
  }
  return unique;
}

export type CleanupResult = { removed: string[]; kept: string[]; errors: string[] };

function isInside(directory: string, path: string): boolean {
  const root = resolve(directory);
  const full = resolve(path);
  return full === root || full.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
}

/**
 * Deletes the files a run wrote and confirms each one is gone.
 *
 * A path outside the run's own working directory is refused rather than followed: the
 * working directory is `oeci-backup-<uuid>` inside the runner's temp directory, so a bug
 * here cannot reach a previous backup, an archive the owner kept, or the checkout.
 */
export function removeRunArtifacts(input: { workDir: string; paths: string[] }): CleanupResult {
  const result: CleanupResult = { removed: [], kept: [], errors: [] };
  for (const path of input.paths) {
    const full = resolve(path);
    if (!isInside(input.workDir, full)) {
      result.errors.push(`refusing to remove ${full}: outside the run's working directory ${resolve(input.workDir)}`);
      continue;
    }
    try {
      if (!existsSync(full)) {
        result.kept.push(full);
        continue;
      }
      rmSync(full, { recursive: true, force: true });
    } catch (error) {
      result.errors.push(`could not remove ${full}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (existsSync(full)) result.errors.push(`${full} still exists after removal`);
    else result.removed.push(full);
  }
  return result;
}
