#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(realpath "$0")")"
export PATH="$PATH:$HOME/.npm-global/bin:$HOME/.local/bin"
if [[ -z "${DECK_BROWSER+x}" ]] && command -v google-chrome >/dev/null; then
  export DECK_BROWSER="$(command -v google-chrome)"
fi
exec node server/main.mjs --open "$@"
