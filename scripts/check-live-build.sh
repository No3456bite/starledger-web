#!/usr/bin/env bash
# Compare actual static responses, not the hand-maintained ?v= query label.
set -euo pipefail
dist=${1:?Usage: check-live-build.sh DIST BASE_URL...}
shift
if (( $# == 0 )); then echo 'At least one base URL is required' >&2; exit 2; fi
attempts=${LIVE_CHECK_ATTEMPTS:-8}
delay=${LIVE_CHECK_DELAY_SECONDS:-10}
paths=(index.html sw.js manifest.webmanifest paper/app.js paper/domain/recognizer.js)
for path in "${paths[@]}"; do
  test -f "$dist/$path" || { echo "Missing build artifact: $path" >&2; exit 2; }
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failed=0
for base in "$@"; do
  base=${base%/}
  matched=0
  for ((attempt=1; attempt<=attempts; attempt++)); do
    ok=1
    for path in "${paths[@]}"; do
      endpoint=$path
      if [[ $path == index.html ]]; then endpoint=''; fi
      if curl --fail --silent --show-error --location --max-time 20 \
        -H 'Cache-Control: no-cache' -H 'Pragma: no-cache' \
        "$base/$endpoint?deploy_probe=${GITHUB_SHA:-local}-$attempt" -o "$tmp/response"; then
        if ! cmp -s "$dist/$path" "$tmp/response"; then
          echo "$base/$path differs (attempt $attempt/$attempts)"
          echo "Expected: $(sha256sum "$dist/$path" | cut -d ' ' -f1)"
          echo "Received: $(sha256sum "$tmp/response" | cut -d ' ' -f1)"
          ok=0
        fi
      else
        echo "$base/$path unavailable (attempt $attempt/$attempts)"
        ok=0
      fi
    done
    if (( ok )); then
      echo "$base matches this build's entry, cache worker, manifest, app and OCR"
      matched=1
      break
    fi
    if (( attempt < attempts )); then sleep "$delay"; fi
  done
  if (( ! matched )); then
    echo "::error::$base did not serve this build's artifacts"
    failed=1
  fi
done
exit "$failed"
