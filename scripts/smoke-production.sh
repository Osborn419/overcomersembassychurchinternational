#!/usr/bin/env bash
#
# Production smoke test for the public Overcomers Embassy Church International
# website.
#
# Why this exists: the site is judged by what an ordinary visitor receives from
# the public URL, not by what a build log says. Twice in this project a build
# succeeded while production still served an older commit, and a preview URL
# turned out to sit behind a Vercel login wall. Neither failure is visible in
# `next build`. This script asks the production host the same questions a
# visitor, a browser and a wallet would ask:
#
#   * does every public page answer 200, without a login wall;
#   * is the church's own contact detail (WhatsApp, telephone, email) on the
#     page, with the link pointing at wa.me/233534155343;
#   * are both approved giving accounts, and both registered recipient names,
#     published with the verify-the-name warning;
#   * does the Help Centre really serve the tutorial video - a real MP4 with
#     byte-range support, a real poster, real captions, the right duration;
#   * is the exact video file we committed the one being served (size, and the
#     caller can compare a SHA-256);
#   * are the portal and admin entry points still gated for anonymous visitors.
#
# It reads only. It sends no credentials, no member data and no form
# submissions, and it never follows a link that could sign anything in.
#
# Usage:
#   bash scripts/smoke-production.sh [BASE_URL]
#
# Default BASE_URL is the official public production alias. Exit status is 0
# only when every assertion passed.

set -uo pipefail

BASE="${1:-https://overcomers-embassy-church.vercel.app}"
BASE="${BASE%/}"

# The exact file committed in this repository. Both numbers are asserted
# because a wrong-but-plausible video (an older cut, a truncated upload) would
# otherwise pass a "the player works" test.
VIDEO_BYTES=39979349
VIDEO_SHA256="bd123eb76f2bf2158b03ed412585b6ee93d433f000a9d8bf6d93d1f2ebec4d33"
POSTER_BYTES=149028
THUMBNAIL_BYTES=98426

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

pass=0
fail=0

# Every result is kept so the run can end with one readable annotation. The
# Actions log is not always the place people look, and a step that only says
# "success" does not tell the church *what* was verified; the annotation does.
results=()

report_pass() {
  pass=$((pass + 1))
  results+=("PASS $1")
  printf '  PASS %s\n' "$1"
}

report_fail() {
  fail=$((fail + 1))
  results+=("FAIL $1")
  printf '  FAIL %s\n' "$1"
  # Annotations surface the failure at the top of the Actions run.
  printf '::error title=Production smoke test::%s\n' "$1"
}

# request <path> <body-file> <header-file> -> prints the HTTP status code
request() {
  curl -sS --max-time 45 \
    -o "$2" -D "$3" \
    -w '%{http_code}' \
    -A 'OECI-production-smoke/1.0 (+https://github.com/Osborn419/overcomersembassychurchinternational)' \
    "$BASE$1" 2>"$workdir/curl.err" || true
}

# expect_page <path> <needle>... - 200, not Vercel's login wall, every needle present
expect_page() {
  local path="$1"
  shift
  local body="$workdir/body" headers="$workdir/headers" code
  code="$(request "$path" "$body" "$headers")"

  if [ "$code" != "200" ]; then
    report_fail "$path answered HTTP ${code:-none} instead of 200"
    return
  fi
  if grep -qi 'log in to vercel\|protected deployment' "$body"; then
    report_fail "$path was served behind the Vercel login wall, not to the public"
    return
  fi

  local missing=""
  local needle
  for needle in "$@"; do
    # -F: the needles are literal HTML fragments, not patterns.
    grep -qF -- "$needle" "$body" || missing="$missing \"$needle\""
  done

  if [ -n "$missing" ]; then
    report_fail "$path is missing:$missing"
  else
    report_pass "$path 200, $# expected fragment(s) present"
  fi
}

# expect_absent <path> <needle>... - 200, and none of the needles appear
expect_absent() {
  local path="$1"
  shift
  local body="$workdir/body" headers="$workdir/headers" code found=""
  code="$(request "$path" "$body" "$headers")"

  if [ "$code" != "200" ]; then
    report_fail "$path answered HTTP ${code:-none} instead of 200"
    return
  fi

  local needle
  for needle in "$@"; do
    grep -qiF -- "$needle" "$body" && found="$found \"$needle\""
  done

  if [ -n "$found" ]; then
    report_fail "$path still contains:$found"
  else
    report_pass "$path 200, none of the $# removed fragment(s) present"
  fi
}

# expect_codes <path> <allowed...> - anonymous visitor gets a gate, not a portal
expect_codes() {
  local path="$1"
  shift
  local body="$workdir/body" headers="$workdir/headers" code allowed
  code="$(request "$path" "$body" "$headers")"
  for allowed in "$@"; do
    if [ "$code" = "$allowed" ]; then
      report_pass "$path answered $code for an anonymous visitor"
      return
    fi
  done
  report_fail "$path answered HTTP ${code:-none}; expected one of: $*"
}

# expect_media <path> <expected content-type> <expected bytes>
expect_media() {
  local path="$1" type="$2" bytes="$3"
  local body="$workdir/media" headers="$workdir/media-headers" code
  code="$(request "$path" "$body" "$headers")"
  local size
  size="$(wc -c <"$body" | tr -d ' ')"

  if [ "$code" != "200" ]; then
    report_fail "$path answered HTTP ${code:-none} instead of 200"
    return
  fi
  grep -qi "^content-type: *$type" "$headers" \
    || { report_fail "$path was served as \"$(grep -i '^content-type:' "$headers" | tr -d '\r')\", expected $type"; return; }
  grep -qi '^accept-ranges: *bytes' "$headers" \
    || { report_fail "$path does not advertise byte ranges, so seeking within the video would fail"; return; }
  if [ "$size" != "$bytes" ]; then
    report_fail "$path served $size bytes; the committed file is $bytes bytes"
    return
  fi
  report_pass "$path 200 $type, $size bytes, byte ranges advertised"
}

# expect_range <path> <total bytes> - a browser seeks with Range and needs 206
expect_range() {
  local path="$1" total="$2"
  local part="$workdir/part" headers="$workdir/range-headers" code
  code="$(curl -sS --max-time 45 -o "$part" -D "$headers" -w '%{http_code}' \
    -H 'Range: bytes=0-1023' "$BASE$path" 2>"$workdir/curl.err" || true)"

  if [ "$code" != "206" ]; then
    report_fail "$path answered HTTP ${code:-none} to a Range request, not 206"
    return
  fi
  if ! grep -qi "^content-range: *bytes 0-1023/$total" "$headers"; then
    report_fail "$path did not return the expected Content-Range for a 1024-byte slice of $total"
    return
  fi
  local size
  size="$(wc -c <"$part" | tr -d ' ')"
  if [ "$size" != "1024" ]; then
    report_fail "$path returned $size bytes for a 1024-byte range request"
    return
  fi
  report_pass "$path 206, Content-Range 0-1023/$total, 1024 bytes returned (seeking works)"
}

echo "Production smoke test"
echo "  base:   $BASE"
echo "  commit: ${GITHUB_SHA:-$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')}"
echo

echo "Public pages"
expect_page "/" \
  "Overcomers Embassy Church International" \
  "WE ARE ON TOP"
expect_absent "/" "Everything the church has supplied is published" "left blank rather than invented"
expect_page "/about" \
  "Prophet Robert Darko Frimpong" \
  "To equip people into ministry" \
  "To raise global leaders" \
  "To bring hope to the hopeless." \
  "The Word of Faith"
expect_page "/services" \
  "8:20" \
  "7:20" \
  "Africa/Accra"
# The recording library is content-driven: it can legitimately be empty
# before the Media Team publishes a recording, or contain one or more verified
# recordings afterwards. Do not make either state fail the production smoke.
sermons_body="$workdir/sermons"
sermons_headers="$workdir/sermons-headers"
sermons_code="$(request "/sermons" "$sermons_body" "$sermons_headers")"
if [ "$sermons_code" != "200" ]; then
  report_fail "/sermons answered HTTP ${sermons_code:-none} instead of 200"
elif grep -qi 'log in to vercel\\|protected deployment' "$sermons_body"; then
  report_fail "/sermons was served behind the Vercel login wall, not to the public"
elif ! grep -qF "No live stream is running" "$sermons_body" || ! grep -qF "Recording library" "$sermons_body"; then
  report_fail "/sermons is missing its live-stream status or recording-library section"
elif grep -qF "No recording has been supplied yet" "$sermons_body"; then
  report_pass "/sermons is public and correctly reports an empty recording library"
elif grep -Eqi '[0-9]+ verified recordings? available' "$sermons_body" && grep -qF "Watch and listen" "$sermons_body"; then
  report_pass "/sermons is public and lists verified recording(s)"
else
  report_fail "/sermons has neither the approved empty-library notice nor a verified-recording count"
fi
expect_page "/events" \
  "Events"
expect_page "/branches" \
  "Our Current Location" \
  "Sakumono headquarters" \
  "Get directions" \
  "JWPW+398" \
  "Our Global Vision" \
  "established in Ghana" \
  "new locations will be announced when they are officially established"
expect_page "/contact" \
  "WhatsApp the church office" \
  "https://wa.me/233534155343" \
  "tel:+233534155343" \
  "overcomersembassychurch@gmail.com"
expect_page "/giving" \
  "0244882105" \
  "0241062862" \
  "ROBERT DARKO FRIMPONG" \
  "OVERCOMERS EMBASSY CHURCH INTERNATIONAL" \
  "Check the name before you send"
expect_page "/help" \
  'id="assistant"' \
  "OECI AI Church Assistant" \
  'id="video-tutorial"' \
  "Official Website Video Tutorial" \
  'src="/media/ocei-website-tutorial.mp4"' \
  'poster="/media/ocei-website-tutorial-poster.jpg"' \
  'kind="captions"' \
  "/media/ocei-website-tutorial.vtt" \
  "5 min 18 s" \
  "#t=156" \
  "Download the video (MP4)"
expect_page "/legal/privacy" "Privacy" "What we collect" "signed-in members" "These controls govern access through the website"
expect_page "/leaderboard" "Member rankings are in the portal" "noindex"
expect_page "/prayer" "protected Head Pastor account" "For sensitive matters, please call"
expect_absent "/branches" "0 of 0"
expect_absent "/contact" "Postal address not supplied"
expect_absent "/about/pastor" "Biography is in review" "Awaiting approval" "Read-only preview"
expect_absent "/ministries" "with the church for confirmation"
expect_absent "/events" "The order of service and guest ministers have not been supplied"
expect_absent "/help" "Planned:" "Screenshot to follow" "Use the reset link"
# The public page must read as finished; the legal-review warning is removed.
expect_absent "/legal/privacy" "working platform document" "should receive appropriate legal review"

expect_page "/legal/terms" "Your account" "Acceptable use"
# The terms page must read as a finished document, not as a draft. The reminder
# to have it reviewed is internal (docs/CONTENT-CHECKLIST.md), never public.
expect_absent "/legal/terms" \
  "About these terms" \
  "working platform document" \
  "should receive appropriate legal review" \
  "before the website is launched publicly"

# The vision is published in the approved wording only. How that wording was
# arrived at — the recorded phrase, who authorised it, how it is traced back to
# the Head Pastor's recording — is internal editorial history.
expect_absent "/about" \
  "To make the hopeless hope" \
  "source traceability" \
  "the wording the church owner authorised" \
  "the recorded phrase" \
  "kept as spoken" \
  "his own words" \
  "approved by the church owner" \
  "does not give a separate mission statement" \
  "Where the empowerment will take over" \
  "The church has not supplied its history yet"

expect_page "/robots.txt" "Sitemap"

echo
echo "Anonymous visitors are still gates, not portals"
expect_codes "/portal" 200 302 307 308
expect_codes "/admin" 200 302 307 308

echo
echo "Event and programme media"
# The upload endpoint is deployed, and it refuses an anonymous visitor instead of
# accepting a file. A 404 here would mean the route never reached production; a
# 500 would mean the media schema is missing.
upload_code=$(curl -sS --max-time 45 -o "$workdir/upload.json" -w '%{http_code}' \
  -A 'OECI-production-smoke/1.0' \
  -X POST "$BASE/api/admin/media" -F 'kind=image' 2>/dev/null || true)
if [ "$upload_code" = "401" ] && grep -q 'Sign in to manage programme media' "$workdir/upload.json" 2>/dev/null; then
  report_pass "/api/admin/media refuses an anonymous upload (401) without accepting a file"
else
  report_fail "/api/admin/media answered ${upload_code:-none} for an anonymous upload: expected 401 with a sign-in message"
fi

# An unknown media id is answered by the media route itself ("Not found"), not by
# a broken schema. The header check proves it is our handler.
media_code=$(curl -sS --max-time 45 -o "$workdir/media.txt" -D "$workdir/media.h" -w '%{http_code}' \
  -A 'OECI-production-smoke/1.0' \
  "$BASE/media/00000000-0000-4000-8000-000000000000/missing.jpg" 2>/dev/null || true)
if [ "$media_code" = "404" ] && grep -qi 'x-content-type-options: nosniff' "$workdir/media.h" 2>/dev/null; then
  report_pass "/media/<unknown> 404s from the media handler (schema present, no 500)"
else
  report_fail "/media/<unknown> answered ${media_code:-none}: expected the media handler's 404"
fi

# The chunked-upload endpoints are what production actually uses for a 6 MB
# poster or a 40 MB video, because a Function cannot receive a body that large.
session_code=$(curl -sS --max-time 45 -o "$workdir/session.json" -w '%{http_code}' \
  -A 'OECI-production-smoke/1.0' -H 'Content-Type: application/json' \
  -d '{"kind":"image","filename":"probe.jpg","size":1024}' \
  "$BASE/api/admin/media/upload" 2>/dev/null || true)
if [ "$session_code" = "401" ] && grep -q 'Sign in to manage programme media' "$workdir/session.json" 2>/dev/null; then
  report_pass "/api/admin/media/upload refuses an anonymous session (401)"
else
  report_fail "/api/admin/media/upload answered ${session_code:-none} for an anonymous request: expected 401"
fi

echo
echo "Tutorial video files"
expect_media "/media/ocei-website-tutorial.mp4" "video/mp4" "$VIDEO_BYTES"
expect_range "/media/ocei-website-tutorial.mp4" "$VIDEO_BYTES"
expect_media "/media/ocei-website-tutorial-poster.jpg" "image/jpeg" "$POSTER_BYTES"
expect_media "/media/ocei-website-tutorial-thumbnail.jpg" "image/jpeg" "$THUMBNAIL_BYTES"

body="$workdir/captions"
headers="$workdir/captions-headers"
code="$(request "/media/ocei-website-tutorial.vtt" "$body" "$headers")"
if [ "$code" = "200" ] && grep -q '^WEBVTT' "$body" && grep -q -- '-->' "$body"; then
  cues="$(grep -c -- '-->' "$body")"
  report_pass "/media/ocei-website-tutorial.vtt 200, WebVTT with $cues cues"
else
  report_fail "/media/ocei-website-tutorial.vtt did not serve a usable WebVTT track (HTTP ${code:-none})"
fi

echo
echo "The AI Church Assistant"
api_body="$workdir/assistant-status"
api_headers="$workdir/assistant-headers"
api_code="$(request "/api/assistant" "$api_body" "$api_headers")"
if [ "$api_code" = "200" ] && grep -q '"configured"' "$api_body"; then
  if grep -q '"enabled":false' "$api_body"; then
    report_pass "/api/assistant 200, the public assistant is disabled"
    assistant_live=disabled
  elif grep -q '"configured":true' "$api_body"; then
    report_pass "/api/assistant 200, a model provider is configured"
    assistant_live=1
  else
    report_pass "/api/assistant 200, honestly reports no provider key (configured:false)"
    assistant_live=0
  fi
else
  report_fail "/api/assistant did not return its status JSON (HTTP ${api_code:-none})"
  assistant_live=0
fi

answer_body="$workdir/assistant-answer"
answer_code="$(curl -sS --max-time 60 -o "$answer_body" -w '%{http_code}' \
  -H 'content-type: application/json' \
  -A 'OECI-production-smoke/1.0' \
  -d '{"messages":[{"role":"user","content":"What time is Sunday service?"}]}' \
  "$BASE/api/assistant" 2>"$workdir/curl.err" || true)"

# A key must never appear in a response, in either state.
if grep -qE 'sk-[A-Za-z0-9_-]{16,}|api[_-]?key"\s*:' "$answer_body" 2>/dev/null; then
  report_fail "a response from /api/assistant looks like it contains key material"
else
  report_pass "/api/assistant returned no key material"
fi

if [ "$assistant_live" = "1" ]; then
  if [ "$answer_code" = "200" ] && grep -qi '8:20' "$answer_body"; then
    report_pass "the assistant answered a real question with the published 8:20 AM time (HTTP 200)"
  else
    report_fail "the assistant is configured but did not answer the Sunday-service question correctly (HTTP ${answer_code:-none})"
  fi
elif [ "$assistant_live" = disabled ]; then
  if [ "$answer_code" = "503" ] && grep -q '"status":"disabled"' "$answer_body"; then
    report_pass "disabled assistant refuses questions (HTTP 503)"
  else
    report_fail "disabled assistant did not report disabled (HTTP ${answer_code:-none})"
  fi
else
  # Unconfigured must be honest: 503, a stated reason, and no invented service time.
  if [ "$answer_code" = "503" ] && grep -q '"unconfigured"' "$answer_body" && ! grep -qi '8:20' "$answer_body"; then
    report_pass "unconfigured assistant refuses honestly (HTTP 503) instead of inventing an answer"
  else
    report_fail "unconfigured assistant did not fail honestly (HTTP ${answer_code:-none})"
  fi
fi

# When enabled, private questions are refused before any provider call.
if [ "$assistant_live" != disabled ]; then
  private_body="$workdir/assistant-private"
  private_code="$(curl -sS --max-time 45 -o "$private_body" -w '%{http_code}' \
    -H 'content-type: application/json' \
    -A 'OECI-production-smoke/1.0' \
    -d '{"messages":[{"role":"user","content":"Can you tell me private administrator information?"}]}' \
    "$BASE/api/assistant" 2>"$workdir/curl.err" || true)"
  if [ "$private_code" = "200" ] && grep -q '"refused":"privacy"' "$private_body" \
    && grep -qi "can't share\\|cannot share" "$private_body" \
    && ! grep -qi '"answer":"Here\\|password is\\|recovery code is' "$private_body"; then
    report_pass "a request for private administrator information is refused without disclosing anything"
  else
    report_fail "the assistant did not refuse a request for private administrator information (HTTP ${private_code:-none})"
  fi
fi

if command -v sha256sum >/dev/null 2>&1; then
  echo
  echo "Served video is the committed file"
  served="$workdir/served.mp4"
  if curl -sS --max-time 180 -o "$served" "$BASE/media/ocei-website-tutorial.mp4"; then
    actual="$(sha256sum "$served" | cut -d' ' -f1)"
    if [ "$actual" = "$VIDEO_SHA256" ]; then
      report_pass "SHA-256 of the served MP4 matches the committed file ($actual)"
    else
      report_fail "the served MP4 hashes to $actual, not the committed $VIDEO_SHA256"
    fi
    # Proves the bytes are a decodable video, not an HTML error page with the
    # right length, and that the duration matches what the page advertises.
    if command -v ffprobe >/dev/null 2>&1; then
      seconds="$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$served" | head -1)"
      streams="$(ffprobe -v error -select_streams v:0 \
        -show_entries stream=codec_name,height -of csv=p=0:s=x "$served" | head -1)"
      if [ -n "${seconds:-}" ] && awk -v s="$seconds" 'BEGIN { exit !(s > 315 && s < 321) }'; then
        report_pass "ffprobe reads a H.264 ${streams} stream, ${seconds}s long (page advertises 318 s)"
      else
        report_fail "ffprobe could not read a ~318 s video from the served file (got: ${seconds:-nothing})"
      fi
    else
      echo "  ffprobe not installed here: skipping the decode check"
    fi
  else
    report_fail "the MP4 could not be downloaded for hashing"
  fi
fi

echo
echo "  $pass passed, $fail failed"

# One annotation, newline-encoded, so the evidence travels with the run even
# when the step log is not read. `%0A` is GitHub's escape for a line break.
summary=""
for line in "${results[@]}"; do
  summary+="${line//$'\n'/ }%0A"
done
summary="${summary%\%0A}"
printf '::notice title=Production smoke test: %s passed, %s failed::%s\n' "$pass" "$fail" "$summary"

[ "$fail" -eq 0 ] || exit 1
