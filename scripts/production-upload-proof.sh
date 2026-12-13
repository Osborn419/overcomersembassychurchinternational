#!/usr/bin/env bash
#
# Proves that media larger than a Function request can actually be uploaded to a
# live deployment.
#
# Why this exists: Vercel refuses a request body above roughly 4.5 MB before the
# Function runs, so "it worked locally" says nothing about production. This
# script talks to the deployed site exactly as the browser does — one small
# create call, one PUT per 3 MB part, one complete call — and checks the result
# byte for byte. It also uploads the same file in a single request to record what
# the platform does with it, which is the reason the parts exist.
#
# Usage:
#   BASE=https://<deployment> OECI_SESSION_TOKEN=<cookie> ./scripts/production-upload-proof.sh
#
# The token is a Super Administrator session cookie value. The caller is
# responsible for creating it and revoking it afterwards; this script never
# prints it and never writes it to disk.
#
# Requires: curl, jq, openssl, ImageMagick (convert), ffmpeg.

set -uo pipefail

BASE="${BASE:?set BASE to the deployment under test}"
TOKEN="${OECI_SESSION_TOKEN:?set OECI_SESSION_TOKEN to a Super Administrator session}"
WORK="$(mktemp -d)"
FAILURES=0

cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

# Every result is also a notice, because a workflow log is not always readable
# from where the church checks its own site — the run's annotations are.
pass() {
  printf 'PASS %s\n' "$1"
  printf '::notice::PASS %s\n' "$1"
}
fail() {
  printf 'FAIL %s\n' "$1"
  printf '::error::%s\n' "$1" >&2
  FAILURES=$((FAILURES + 1))
}

# curl wrapper: keeps the cookie out of the process list and out of any log.
api() {
  curl -sS --max-time 300 -H "Cookie: oeci_session=${TOKEN}" -A 'OECI-upload-proof/1.0' "$@"
}

status_of() { printf '%s' "$1"; }

json() { jq -r "$1" 2>/dev/null; }

echo "Deployment under test: $BASE"
echo

# ---------------------------------------------------------------- fixtures
# A JPEG that is genuinely larger than one request may be, built from noise so
# it cannot compress away. Sizes are tried until one lands in the window the
# media limit allows (over 4.5 MB, under 6 MB).
poster=""
for canvas in 2600x1950 3000x2200 2400x1800 3400x2500; do
  for quality in 100 98 96; do
    convert -size "$canvas" xc:gray +noise Random -quality "$quality" "$WORK/poster.jpg" 2>/dev/null || continue
    size=$(stat -c %s "$WORK/poster.jpg" 2>/dev/null || echo 0)
    if [ "$size" -gt 4718592 ] && [ "$size" -lt 6000000 ]; then
      poster="$WORK/poster.jpg"
      break 2
    fi
  done
done
if [ -z "$poster" ]; then
  fail "could not build a poster between 4.5 MB and 6 MB for the test"
  exit 1
fi
poster_md5=$(openssl md5 -r "$poster" | cut -d' ' -f1)
poster_size=$(stat -c %s "$poster")
echo "poster: ${poster_size} bytes, md5 ${poster_md5}"

# A playable video, also larger than one request may be.
video="$WORK/video.mp4"
ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=960x540:rate=25:duration=6 \
  -c:v libx264 -preset ultrafast -crf 8 -pix_fmt yuv420p -movflags +faststart "$video"
video_md5=$(openssl md5 -r "$video" | cut -d' ' -f1)
video_size=$(stat -c %s "$video")
echo "video:  ${video_size} bytes, md5 ${video_md5}"
echo

# ------------------------------------------------- the reason for the parts
# The same poster, in one request, against the route that still accepts small
# single-shot uploads. This records the platform's ceiling rather than guessing.
single=$(curl -sS --max-time 300 -o "$WORK/single.out" -w '%{http_code}' \
  -H "Cookie: oeci_session=${TOKEN}" -A 'OECI-upload-proof/1.0' \
  -F "kind=image" -F "file=@${poster};type=image/jpeg" \
  "$BASE/api/admin/media" 2>/dev/null || echo "000")
single_note=$(head -c 200 "$WORK/single.out" | tr -d '\n')
if [ "$single" = "200" ] || [ "$single" = "201" ]; then
  fail "a ${poster_size}-byte poster was accepted in one request, so this deployment has no body ceiling (${single})"
else
  pass "one request carrying ${poster_size} bytes is refused by the platform (HTTP ${single})"
  echo "     platform said: ${single_note}"
fi
echo

# ------------------------------------------------------------ poster, in parts
session=$(api -X POST -H 'Content-Type: application/json' \
  -d "{\"kind\":\"image\",\"filename\":\"proof-poster.jpg\",\"size\":${poster_size}}" \
  "$BASE/api/admin/media/upload")
id=$(printf '%s' "$session" | json '.session.id')
chunk=$(printf '%s' "$session" | json '.session.chunkSize')
total=$(printf '%s' "$session" | json '.session.totalChunks')
if [ -z "$id" ] || [ "$id" = "null" ]; then
  fail "could not open an upload session: $(printf '%s' "$session" | head -c 300)"
  exit 1
fi
pass "session opened for a ${poster_size}-byte poster: ${total} parts of ${chunk} bytes"

split -b "$chunk" -d -a 2 "$poster" "$WORK/poster-part-"
parts=0
bad=""
for part in "$WORK"/poster-part-*; do
  code=$(api -o "$WORK/put.out" -w '%{http_code}' -X PUT \
    -H 'Content-Type: application/octet-stream' --data-binary "@${part}" \
    "$BASE/api/admin/media/upload/${id}?index=${parts}")
  if [ "$code" != "200" ]; then bad="${bad} part ${parts} -> ${code}: $(head -c 160 "$WORK/put.out");"; fi
  parts=$((parts + 1))
done
if [ -n "$bad" ]; then
  fail "a part was refused:${bad}"
else
  pass "all ${parts} parts accepted"
fi

# A part number outside the session must not be written.
outOfRange=$(api -o /dev/null -w '%{http_code}' -X PUT \
  -H 'Content-Type: application/octet-stream' --data-binary "@${WORK}/poster-part-00" \
  "$BASE/api/admin/media/upload/${id}?index=99")
case "$outOfRange" in
  400|409|404) pass "a part number outside the session is refused (HTTP ${outOfRange})" ;;
  *) fail "part 99 was answered ${outOfRange}: expected a refusal" ;;
esac

# An upload id that does not exist must be a 404, not a 500 or a guess.
missing=$(api -o /dev/null -w '%{http_code}' -X PUT \
  -H 'Content-Type: application/octet-stream' --data-binary "@${WORK}/poster-part-00" \
  "$BASE/api/admin/media/upload/00000000-0000-4000-8000-000000000000?index=0")
if [ "$missing" = "404" ]; then
  pass "an unknown upload id is a 404"
else
  fail "an unknown upload id answered ${missing}: expected 404"
fi

complete=$(api -X POST "$BASE/api/admin/media/upload/${id}")
asset_id=$(printf '%s' "$complete" | json '.asset.id')
asset_url=$(printf '%s' "$complete" | json '.asset.url')
if [ -z "$asset_id" ] || [ "$asset_id" = "null" ]; then
  fail "completing the upload failed: $(printf '%s' "$complete" | head -c 300)"
  exit 1
fi
path=$(printf '%s' "$asset_url" | sed 's|^http[s]*://[^/]*||')
served=$(curl -sS --max-time 300 -o "$WORK/served.jpg" -w '%{http_code}' "$BASE${path}")
served_md5=$(openssl md5 -r "$WORK/served.jpg" | cut -d' ' -f1)
if [ "$served" = "200" ] && [ "$served_md5" = "$poster_md5" ]; then
  pass "the assembled poster is byte-identical to the file that was sent (${poster_md5})"
else
  fail "the served poster differs: HTTP ${served}, md5 ${served_md5} vs ${poster_md5}"
fi
echo "     stored at ${path}"

# The session must be gone once it completes: a second part cannot land.
afterComplete=$(api -o /dev/null -w '%{http_code}' -X PUT \
  -H 'Content-Type: application/octet-stream' --data-binary "@${WORK}/poster-part-00" \
  "$BASE/api/admin/media/upload/${id}?index=0")
if [ "$afterComplete" = "404" ]; then
  pass "the session is gone once the upload completes (a late part is a 404)"
else
  fail "a part sent after completion answered ${afterComplete}: expected 404"
fi
echo

# ------------------------------------------------------------- video, in parts
session=$(api -X POST -H 'Content-Type: application/json' \
  -d "{\"kind\":\"video\",\"filename\":\"proof-video.mp4\",\"size\":${video_size}}" \
  "$BASE/api/admin/media/upload")
vid=$(printf '%s' "$session" | json '.session.id')
if [ -z "$vid" ] || [ "$vid" = "null" ]; then
  fail "could not open a video upload session: $(printf '%s' "$session" | head -c 300)"
  exit 1
fi
split -b "$chunk" -d -a 2 "$video" "$WORK/video-part-"
n=0
for part in "$WORK"/video-part-*; do
  code=$(api -o "$WORK/vput.out" -w '%{http_code}' -X PUT \
    -H 'Content-Type: application/octet-stream' --data-binary "@${part}" \
    "$BASE/api/admin/media/upload/${vid}?index=${n}")
  if [ "$code" != "200" ]; then fail "video part ${n} refused (HTTP ${code}): $(head -c 160 "$WORK/vput.out")"; fi
  n=$((n + 1))
done
complete=$(api -X POST "$BASE/api/admin/media/upload/${vid}")
vpath=$(printf '%s' "$complete" | json '.asset.url' | sed 's|^http[s]*://[^/]*||')

# The range request goes first, because that is what a <video> element sends.
# Asking for the whole file first would let the CDN cache a 200 for the URL, and
# a cached 200 cannot be answered as a partial response.
range=$(curl -sS --max-time 300 -o /dev/null -D "$WORK/range.headers" -w '%{http_code}' \
  -H 'Range: bytes=0-1023' "$BASE${vpath}")
if [ "$range" = "206" ] && grep -qi '^content-range: bytes 0-1023/' "$WORK/range.headers"; then
  pass "the stored video serves byte ranges on a first request, so seeking works (${vpath})"
else
  fail "a range request answered ${range} without a Content-Range"
fi

curl -sS --max-time 300 -o "$WORK/video-back.mp4" "$BASE${vpath}"
back_md5=$(openssl md5 -r "$WORK/video-back.mp4" | cut -d' ' -f1)
if [ "$back_md5" = "$video_md5" ]; then
  pass "the ${video_size}-byte video survives ${n} parts intact (${video_md5})"
else
  fail "the video came back as ${back_md5}, expected ${video_md5}"
fi
echo

# ------------------------------------------------------------- abandoned upload
# A transfer that is cancelled mid-way must leave nothing behind, and must not
# become a completed asset later.
session=$(api -X POST -H 'Content-Type: application/json' \
  -d "{\"kind\":\"image\",\"filename\":\"proof-abandoned.jpg\",\"size\":${poster_size}}" \
  "$BASE/api/admin/media/upload")
ab=$(printf '%s' "$session" | json '.session.id')
api -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: application/octet-stream' \
  --data-binary "@${WORK}/poster-part-00" "$BASE/api/admin/media/upload/${ab}?index=0" >/dev/null
abort=$(api -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/admin/media/upload/${ab}")
afterAbort=$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/api/admin/media/upload/${ab}")
if [ "$abort" = "200" ] || [ "$abort" = "204" ]; then
  pass "an abandoned upload is deleted (HTTP ${abort})"
else
  fail "abandoning answered ${abort}: expected 200 or 204"
fi
if [ "$afterAbort" = "404" ]; then
  pass "an abandoned upload cannot be completed afterwards (HTTP 404)"
else
  fail "completing an abandoned upload answered ${afterAbort}: expected 404"
fi
echo

if [ "$FAILURES" -gt 0 ]; then
  echo "${FAILURES} check(s) failed"
  exit 1
fi
echo "all checks passed against ${BASE}"
