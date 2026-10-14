#!/usr/bin/env bash
# Pull container images for CI with retries, so a registry rate limit or a network blip
# ("toomanyrequests: Rate exceeded", docker exit 125) does not fail a whole job.
#
#   scripts/ci/docker-pull-retry.sh IMAGE...
#
# For each image, in order:
#   1. already present locally            -> nothing to do;
#   2. tarball in $DOCKER_IMAGE_CACHE_DIR -> docker load (a restored actions/cache entry);
#   3. docker pull, retried with exponential backoff, then saved to the cache dir.
# Callers then start the image with `docker run --pull never`, so no hidden second pull
# happens (and gets rate-limited) at first use.
#
# Only rate-limit and network failures are retried. Anything else (manifest unknown, not
# found, unauthorized, denied, bad reference, ...) fails at once: retrying cannot fix it.
# Every failed attempt prints docker's own message, so the reason is in the job log.
#
#   DOCKER_PULL_ATTEMPTS      total attempts per image (default 5)
#   DOCKER_PULL_DELAYS        seconds to wait after attempt 1, 2, ... (default "5 15 45 90";
#                             the last value repeats if there are more attempts than values)
#   DOCKER_IMAGE_CACHE_DIR    optional directory of `docker save` tarballs, one per image
set -uo pipefail

ATTEMPTS="${DOCKER_PULL_ATTEMPTS:-5}"
read -r -a DELAYS <<< "${DOCKER_PULL_DELAYS:-5 15 45 90}"
CACHE_DIR="${DOCKER_IMAGE_CACHE_DIR:-}"

# Transient: worth another try. Checked before the fatal list because registries mix
# the words ("denied: ... rate limit").
RETRYABLE='toomanyrequests|rate exceeded|rate limit|too many requests|status:? ?429|timeout|timed out|deadline exceeded|connection reset|connection refused|unexpected eof|eof$|tls handshake|temporary failure|try again|no such host|network is unreachable|service unavailable|bad gateway|gateway time-?out|internal server error|http status:? ?50[0-9]'
FATAL='manifest unknown|not found|unauthorized|authentication required|denied|invalid reference|no matching manifest|repository does not exist|name unknown'

log() { printf 'docker-pull-retry: %s\n' "$*" >&2; }

cache_file() { # <image> -> tarball path
  printf '%s/%s.tar' "$CACHE_DIR" "$(printf '%s' "$1" | tr -c 'A-Za-z0-9._-' '_')"
}

pull_one() { # <image>
  local image="$1" attempt=1 out file="" delay lower
  if docker image inspect "$image" >/dev/null 2>&1; then
    log "$image already present"
    return 0
  fi
  if [ -n "$CACHE_DIR" ]; then
    file="$(cache_file "$image")"
    if [ -f "$file" ]; then
      if docker load -i "$file" >/dev/null 2>&1 && docker image inspect "$image" >/dev/null 2>&1; then
        log "$image loaded from cache"
        return 0
      fi
      log "$image: cached tarball unusable, pulling instead"
      rm -f "$file"
    fi
  fi
  while :; do
    if out="$(docker pull "$image" 2>&1)"; then
      log "$image pulled (attempt $attempt)"
      if [ -n "$CACHE_DIR" ]; then
        { mkdir -p "$CACHE_DIR" && docker save -o "$file" "$image" >/dev/null 2>&1; } \
          || { log "$image: could not write the cache tarball (ignored)"; rm -f "$file"; }
      fi
      return 0
    fi
    log "$image: attempt $attempt/$ATTEMPTS failed: $(printf '%s' "$out" | tail -n 3 | tr '\n' ' ')"
    lower="$(printf '%s' "$out" | tr '[:upper:]' '[:lower:]')"
    if ! printf '%s' "$lower" | grep -Eq "$RETRYABLE"; then
      if printf '%s' "$lower" | grep -Eq "$FATAL"; then
        log "$image: not retryable (manifest, auth or not found), giving up"
      else
        log "$image: not a rate-limit or network error, giving up"
      fi
      return 1
    fi
    if [ "$attempt" -ge "$ATTEMPTS" ]; then
      log "$image: still failing after $ATTEMPTS attempts, giving up"
      return 1
    fi
    delay="${DELAYS[$((attempt - 1))]:-${DELAYS[${#DELAYS[@]} - 1]}}"
    log "$image: retrying in ${delay}s"
    sleep "$delay"
    attempt=$((attempt + 1))
  done
}

[ "$#" -gt 0 ] || { echo "usage: $0 IMAGE..." >&2; exit 2; }
rc=0
for image in "$@"; do
  pull_one "$image" || rc=1
done
exit "$rc"
