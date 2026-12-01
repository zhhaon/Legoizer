#!/usr/bin/env bash
# Standalone launcher: fetched from GitHub by the generated installation command.
set -euo pipefail
ACTION="${1:-help}"; [[ $# == 0 ]] || shift
PROJECT="$HOME/Legoizer"
BUNDLE=''
PROFILE=training
TORCH=auto
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project) PROJECT="${2:?}"; shift 2 ;;
    --bundle) BUNDLE="${2:?}"; shift 2 ;;
    --profile) PROFILE="${2:?}"; shift 2 ;;
    --torch) TORCH="${2:?}"; shift 2 ;;
    *) break ;;
  esac
done
fail() { echo "Legoizer: $*" >&2; exit 1; }
if [[ "$ACTION" == help || "$ACTION" == --help ]]; then
  echo 'Usage: bash legoizer-launch.sh install|train|run|status|logs|cancel|result --project /path [--bundle /path/job.zip] [--profile training|studio] [--torch auto|cpu|cu128] [run-id]'
  echo 'install: install/update latest main and isolated environment; train: detached task; run: install/update then train.'
  exit 0
fi
[[ "$(uname -s)" == Linux ]] || fail 'Use Linux or WSL2.'
[[ "$PROJECT" == /* && "$PROJECT" != / ]] || fail '--project must be an absolute non-root path.'
case "$PROFILE" in training|studio) ;; *) fail 'Invalid profile' ;; esac
case "$TORCH" in auto|cpu|cu128) ;; *) fail 'Invalid torch flavor' ;; esac
if [[ "$ACTION" == install || "$ACTION" == run ]]; then
  [[ $# == 0 ]] || fail "Unknown installation option: $1"
  for tool in curl tar git; do command -v "$tool" >/dev/null || fail "Missing $tool; ask your administrator to install it."; done
  if [[ -e "$PROJECT" ]]; then
    [[ -e "$PROJECT/.git" ]] || fail 'Existing directory is not a Git checkout. Choose a new directory for automatic updates; existing files were left untouched.'
    [[ "$(git -C "$PROJECT" branch --show-current)" == main ]] || fail 'Automatic updates require the main branch. Commit/stash your work and switch to main yourself.'
    [[ -z "$(git -C "$PROJECT" status --porcelain --untracked-files=no)" ]] || fail 'Local tracked files have changes. Commit or stash them before updating; no files were replaced.'
    if [[ -x "$PROJECT/.venv/bin/python" && -d "$PROJECT/studio/backend/workspace/runs" ]]; then
      "$PROJECT/.venv/bin/python" - "$PROJECT" <<'CHECK_JOBS'
import json, sys
from pathlib import Path
for path in (Path(sys.argv[1]) / 'studio/backend/workspace/runs').glob('*.json'):
    try:
        record = json.loads(path.read_text())
    except (OSError, ValueError):
        continue
    if record.get('status') not in ('pending', 'running'):
        continue
    pid = record.get('config', {}).get('worker_pid')
    if pid:
        try:
            process = Path(f'/proc/{pid}/stat').read_text().split()
        except OSError:
            continue
        if process[2] == 'Z' or process[21] != record.get('config', {}).get('worker_start'):
            continue
    raise SystemExit(f"Active task {record.get('run_id', path.stem)}: finish or cancel it before updating.")
CHECK_JOBS
    fi
    git -C "$PROJECT" fetch origin main
    git -C "$PROJECT" merge --ff-only --no-overwrite-ignore FETCH_HEAD
  else
    mkdir -p "$(dirname "$PROJECT")"
    git clone --branch main --single-branch https://github.com/zhhaon/Legoizer.git "$PROJECT"
  fi
  SOURCE_REVISION="$(git -C "$PROJECT" rev-parse HEAD)"
  [[ -f "$PROJECT/studio/setup.sh" && -f "$PROJECT/studio/backend/executor/job.py" ]] || fail 'The main branch does not contain the launcher runtime yet. Publish the implementation first.'
  # uv and its managed Python live inside the chosen checkout, without sudo or shell-profile edits.
  if [[ ! -x "$PROJECT/.venv/bin/python" ]]; then
    PYTHON_BIN="${STUDIO_BOOTSTRAP_PYTHON:-}"
    if [[ -z "$PYTHON_BIN" ]] && command -v python3.11 >/dev/null; then PYTHON_BIN="$(command -v python3.11)"; fi
    if [[ -z "$PYTHON_BIN" ]]; then
      UV_BIN="$PROJECT/.tools/uv/uv"
      if [[ ! -x "$UV_BIN" ]]; then
        mkdir -p "$PROJECT/.tools/uv"
        curl --fail --location --retry 2 --output "$PROJECT/.tools/uv-install.sh" https://astral.sh/uv/install.sh
        UV_INSTALL_DIR="$PROJECT/.tools/uv" UV_NO_MODIFY_PATH=1 sh "$PROJECT/.tools/uv-install.sh"
      fi
      export UV_PYTHON_INSTALL_DIR="$PROJECT/.tools/python"
      "$UV_BIN" python install 3.11
      PYTHON_BIN="$("$UV_BIN" python find --managed-python 3.11)"
    fi
  else
    PYTHON_BIN="$PROJECT/.venv/bin/python"
  fi
  if [[ -x "$PROJECT/.tools/node/bin/node" ]]; then export PATH="$PROJECT/.tools/node/bin:$PATH"; fi
  if [[ "$PROFILE" == studio ]] && ! command -v node >/dev/null; then
    # Build-only Node is installed in the checkout. Existing Node is checked by setup.
    ARCH="$(uname -m)"; case "$ARCH" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) fail 'Unsupported Node architecture' ;; esac
    NODE_VERSION=v22.16.0
    NODE_DIR="$PROJECT/.tools/node"
    mkdir -p "$NODE_DIR"
    NODE_FILE="node-$NODE_VERSION-linux-$ARCH.tar.gz"
    curl -fL --retry 2 -o "$NODE_DIR/$NODE_FILE" "https://nodejs.org/dist/$NODE_VERSION/$NODE_FILE"
    curl -fL --retry 2 -o "$NODE_DIR/SHASUMS256.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
    (cd "$NODE_DIR" && awk -v name="$NODE_FILE" '$2 == name' SHASUMS256.txt | sha256sum --check --status)
    tar -xzf "$NODE_DIR/$NODE_FILE" --strip-components=1 -C "$NODE_DIR"
    export PATH="$NODE_DIR/bin:$PATH"
  fi
  if [[ "$TORCH" == auto ]]; then
    TORCH=cpu
    if command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null 2>&1; then TORCH=cu128; fi
  fi
  # Reuse only an environment whose dependency inputs and torch flavor still match.
  FINGERPRINT="$(cd "$PROJECT" && { cat requirements.txt constraints-python311.txt studio/backend/requirements.txt; printf '%s' "$TORCH"; } | sha256sum | cut -d' ' -f1)"
  if [[ -x "$PROJECT/.venv/bin/python" && -f "$PROJECT/.legoizer-env" && "$(cat "$PROJECT/.legoizer-env")" == "$FINGERPRINT" ]] && "$PROJECT/.venv/bin/python" -m pip check; then
    echo 'Reusing matching Python environment.'
    if [[ "$PROFILE" == studio ]] && { [[ ! -f "$PROJECT/studio/frontend/dist/index.html" || ! -f "$PROJECT/.legoizer-frontend-revision" ]] || [[ "$(cat "$PROJECT/.legoizer-frontend-revision")" != "$SOURCE_REVISION" ]]; }; then
      (cd "$PROJECT/studio/frontend" && npm ci && npm run build)
    fi
  else
    bash "$PROJECT/studio/setup.sh" --python "$PYTHON_BIN" --torch "$TORCH" --profile "$PROFILE"
    printf '%s\n' "$FINGERPRINT" > "$PROJECT/.legoizer-env"
  fi
  REQUIRE_CUDA=(); [[ "$TORCH" != cu128 ]] || REQUIRE_CUDA=(--require-cuda)
  "$PROJECT/.venv/bin/python" "$PROJECT/studio/scripts/doctor.py" --profile "$PROFILE" "${REQUIRE_CUDA[@]}"
  if [[ "$PROFILE" == studio ]]; then
    printf '%s\n' "$SOURCE_REVISION" > "$PROJECT/.legoizer-frontend-revision"
    echo 'Restart any running Studio service to load the updated backend.'
  fi
  [[ "$ACTION" == run ]] || exit 0
  ACTION=train
fi
[[ -x "$PROJECT/.venv/bin/python" ]] || fail 'Run the installation command first.'
cd "$PROJECT"
case "$ACTION" in
  train) [[ "$BUNDLE" == /* && -f "$BUNDLE" ]] || fail 'Pass --bundle /absolute/path/job.zip'; exec .venv/bin/python -m studio.backend.executor.job train --bundle "$BUNDLE" "$@" ;;
  status|logs|cancel|result) exec .venv/bin/python -m studio.backend.executor.job "$ACTION" "$@" ;;
  *) fail "Unknown action: $ACTION" ;;
esac
