#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_START_PORT=8081
DEFAULT_DASHBOARD_PORT=4000
REPO_OVERRIDE="${WT_REPO:-}"
DASHBOARD_STATE=""

show_usage() {
  cat <<EOF
Usage: wt.sh [--repo <path>] <command> [args]

Manages Git worktrees for an Expo / React Native project. The target repo is
resolved from --repo (or \$WT_REPO), otherwise from the current directory. The
current directory may be a linked worktree; the main checkout is always used.

Commands:
  create <branch-name> [--port N] [--share <path>]...
                                       Create a worktree in a sister folder
  start <branch-or-path> [--port N]    Start Metro for a worktree in the background
  stop <branch-or-path>                Stop Metro for a worktree
  list                                 List all tracked worktrees
  status [--running]                   Compact one-line-per-worktree status (silent when none)
  remove <branch-or-path> [--force] [--delete-branch]
                                       Remove a worktree
  prune                                Drop registry entries whose worktree dir no longer exists
  dashboard [status|start|stop|port] [--port N]
                                       Show or manage the worktree dashboard (default: status)

The worktree shares the main checkout's node_modules (and any --share paths) by
symlink, so dependency changes stay on the main checkout.

Examples:
  wt.sh create feat/add-menu
  wt.sh create fix/login-crash --port 8090
  wt.sh create feat/add-menu --share .env.local
  wt.sh --repo ~/code/my-app list
  wt.sh start feat/add-menu
  wt.sh stop feat/add-menu
  wt.sh remove feat-add-menu --delete-branch
  wt.sh dashboard start
  wt.sh dashboard stop
EOF
}

error() {
  echo "[wt.sh] Error: $*" >&2
  exit 1
}

info() {
  echo "[wt.sh] $*"
}

require_python() {
  if [[ ! -x /usr/bin/python3 ]]; then
    error "python3 not found at /usr/bin/python3 (required for registry operations)"
  fi
}

# Resolve the MAIN repo root for a directory. Uses the common git dir so that a
# linked worktree resolves to the checkout that owns it, never to itself.
repo_root_for() {
  local dir="$1"
  local common
  common="$(git -C "${dir}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || return 1
  [[ -n "${common}" ]] || return 1
  printf '%s\n' "$(dirname "${common}")"
}

apply_repo_root() {
  REPO_ROOT="$1"
  REPO_NAME="$(basename "${REPO_ROOT}")"
  WT_ROOT="$(cd "${REPO_ROOT}/.." && pwd)/${REPO_NAME}_worktrees"
  REGISTRY="${WT_ROOT}/.create-worktree.json"
  DASHBOARD_STATE="${WT_ROOT}/.dashboard.json"
}

resolve_repo() {
  local root
  if [[ -n "${REPO_OVERRIDE}" ]]; then
    root="$(repo_root_for "${REPO_OVERRIDE}")" || return 1
  else
    root="$(repo_root_for "$PWD")" || return 1
  fi
  apply_repo_root "${root}"
  return 0
}

require_rn_repo() {
  local pkg="${REPO_ROOT}/package.json"
  if [[ -f "${pkg}" ]] && /usr/bin/python3 -c '
import json, sys
try:
    with open(sys.argv[1]) as f:
        data = json.load(f)
except Exception:
    sys.exit(1)
deps = {}
for key in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"):
    deps.update(data.get(key) or {})
sys.exit(0 if ("expo" in deps or "react-native" in deps) else 1)
' "${pkg}"; then
    return 0
  fi
  if [[ -f "${REPO_ROOT}/app.json" && -f "${REPO_ROOT}/metro.config.js" ]]; then
    return 0
  fi
  return 1
}

# Re-point the repo when a target path belongs to a different checkout.
maybe_retarget_for_path() {
  local target="$1"
  [[ -d "${target}" ]] || return 0
  local other
  other="$(repo_root_for "${target}")" || return 0
  if [[ "${other}" != "${REPO_ROOT}" ]]; then
    apply_repo_root "${other}"
  fi
}

branch_to_dir() {
  local branch="$1"
  echo "${branch//\//-}"
}

port_in_use() {
  local port="$1"
  if lsof -Pi ":${port}" -sTCP:LISTEN -t >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

port_listener_pid() {
  local port="$1"
  lsof -Pi ":${port}" -sTCP:LISTEN -t 2>/dev/null | head -n1 || true
}

find_free_port_from() {
  local start="$1"
  local port="${start}"
  while true; do
    if ! port_in_use "${port}"; then
      echo "${port}"
      return 0
    fi
    port=$((port + 1))
    if [[ ${port} -gt 65535 ]]; then
      error "no free port found at or above ${start}"
    fi
  done
}

find_free_port() {
  find_free_port_from "${DEFAULT_START_PORT}"
}

resolve_port() {
  local requested_port="$1"
  if [[ -n "${requested_port}" ]]; then
    if port_in_use "${requested_port}"; then
      error "port ${requested_port} is already in use"
    fi
    echo "${requested_port}"
    return 0
  fi
  find_free_port
}

# ---- registry ----------------------------------------------------------------

ensure_registry() {
  mkdir -p "${WT_ROOT}"
  if [[ ! -f "${REGISTRY}" ]]; then
    echo '{"version":1,"worktrees":[]}' > "${REGISTRY}"
  fi
}

LOCK_DIR=""
acquire_registry_lock() {
  ensure_registry
  LOCK_DIR="${WT_ROOT}/.create-worktree.lock"
  local owner waited=0
  until mkdir "${LOCK_DIR}" 2>/dev/null; do
    owner="$(cat "${LOCK_DIR}/pid" 2>/dev/null || true)"
    if [[ -n "${owner}" ]] && ! kill -0 "${owner}" 2>/dev/null; then
      rm -rf "${LOCK_DIR}"
      continue
    fi
    sleep 0.1
    waited=$((waited + 1))
    if [[ ${waited} -gt 600 ]]; then
      error "timed out waiting for registry lock: ${LOCK_DIR}"
    fi
  done
  echo "$$" > "${LOCK_DIR}/pid"
}

release_registry_lock() {
  if [[ -n "${LOCK_DIR}" ]]; then
    rm -rf "${LOCK_DIR}"
    LOCK_DIR=""
  fi
}

read_registry() {
  if [[ -f "${REGISTRY}" ]]; then
    cat "${REGISTRY}"
  else
    echo '{"version":1,"worktrees":[]}'
  fi
}

write_registry() {
  local data="$1"
  mkdir -p "${WT_ROOT}"
  printf '%s\n' "${data}" > "${REGISTRY}"
}

add_registry_entry() {
  local branch="$1"
  local path="$2"
  local port="$3"
  local shared_csv="$4"
  local now
  now="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  local data
  data="$(read_registry)"
  data="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
branch = sys.argv[1]
path = sys.argv[2]
port = int(sys.argv[3])
now = sys.argv[4]
shared = [s for s in sys.argv[5].split(",") if s]
data["worktrees"] = [w for w in data["worktrees"] if w["path"] != path]
data["worktrees"].append({
  "branch": branch,
  "path": path,
  "port": port,
  "pid": None,
  "shared": shared,
  "createdAt": now,
})
print(json.dumps(data, indent=2))
' "${branch}" "${path}" "${port}" "${now}" "${shared_csv}")"
  write_registry "${data}"
}

prune_stale_registry() {
  ensure_registry
  local data
  data="$(read_registry)"
  data="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys, os
data = json.load(sys.stdin)
kept = []
for wt in data.get("worktrees", []):
    p = wt.get("path", "")
    if os.path.isdir(p):
        kept.append(wt)
    else:
        print(f"[wt.sh] Pruning stale registry entry: {p}", file=sys.stderr)
data["worktrees"] = kept
print(json.dumps(data, indent=2))
')"
  write_registry "${data}"
}

update_registry_field() {
  local path="$1"
  local field="$2"
  local value="$3"
  local data
  data="$(read_registry)"
  data="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
path = sys.argv[1]
field = sys.argv[2]
value = sys.argv[3]
for w in data.get("worktrees", []):
    if w.get("path") == path:
        if value == "__NULL__":
            w[field] = None
        else:
            try:
                w[field] = int(value)
            except ValueError:
                w[field] = value
        break
print(json.dumps(data, indent=2))
' "${path}" "${field}" "${value}")"
  write_registry "${data}"
}

set_worktree_pid() {
  update_registry_field "$1" "pid" "$2"
}

clear_worktree_pid() {
  update_registry_field "$1" "pid" "__NULL__"
}

set_worktree_port() {
  update_registry_field "$1" "port" "$2"
}

clear_worktree_port_and_pid() {
  clear_worktree_port "$1"
  clear_worktree_pid "$1"
}

clear_worktree_port() {
  update_registry_field "$1" "port" "__NULL__"
}

registry_field() {
  local path="$1"
  local field="$2"
  read_registry | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
path = sys.argv[1]
field = sys.argv[2]
for wt in data.get("worktrees", []):
    if wt.get("path") == path:
        v = wt.get(field)
        print("" if v is None else v)
        break
' "${path}" "${field}"
}

registry_shared_paths() {
  local path="$1"
  read_registry | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
path = sys.argv[1]
for wt in data.get("worktrees", []):
    if wt.get("path") == path:
        for s in wt.get("shared") or []:
            print(s)
        break
' "${path}"
}

resolve_worktree_path() {
  local target="$1"
  local data
  data="$(read_registry)"
  local matched_path=""

  matched_path="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
target = sys.argv[1]
for wt in data.get("worktrees", []):
    if wt.get("branch") == target:
        print(wt.get("path", ""))
        break
' "${target}")"

  if [[ -z "${matched_path}" ]]; then
    local dir_name
    dir_name="$(branch_to_dir "${target}")"
    local candidate="${WT_ROOT}/${dir_name}"
    if [[ -d "${candidate}" ]]; then
      matched_path="${candidate}"
    fi
  fi

  if [[ -z "${matched_path}" && -d "${target}" ]]; then
    matched_path="${target}"
  fi

  echo "${matched_path}"
}

# ---- metro -------------------------------------------------------------------

start_metro_and_record_pid() {
  local wt_path="$1"
  local port="$2"
  local pid_file
  pid_file="$(mktemp)"

  /usr/bin/python3 -c '
import os, sys
port = sys.argv[1]
wt_path = sys.argv[2]
pid_file = sys.argv[3]

pid = os.fork()
if pid > 0:
    with open(pid_file, "w") as f:
        f.write(str(pid))
    sys.exit(0)

os.setsid()
os.chdir(wt_path)
os.close(0)
os.close(1)
os.close(2)
os.open("/dev/null", os.O_RDONLY)
os.open("/dev/null", os.O_WRONLY)
os.open("/dev/null", os.O_WRONLY)
os.execlp("pnpm", "pnpm", "exec", "expo", "start", "--port", str(port))
' "${port}" "${wt_path}" "${pid_file}"

  local pid
  pid="$(cat "${pid_file}" 2>/dev/null || true)"
  rm -f "${pid_file}"

  if [[ -n "${pid}" ]]; then
    set_worktree_pid "${wt_path}" "${pid}"
  fi
}

is_metro_running() {
  local pid="$1"
  if [[ -z "${pid}" || "${pid}" == "null" ]]; then
    return 1
  fi
  if kill -0 "${pid}" >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

kill_worktree_metro() {
  local wt_path="$1"
  local data
  data="$(read_registry)"
  local pid port
  pid="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
path = sys.argv[1]
for wt in data.get("worktrees", []):
    if wt.get("path") == path:
        print(wt.get("pid") or "")
        break
' "${wt_path}")"

  if [[ -n "${pid}" && "${pid}" != "null" && "${pid}" != "None" ]]; then
    if is_metro_running "${pid}"; then
      kill -- "-${pid}" >/dev/null 2>&1 || kill "${pid}" >/dev/null 2>&1 || true
    fi
    return 0
  fi

  port="$(echo "${data}" | /usr/bin/python3 -c '
import json, sys
data = json.load(sys.stdin)
path = sys.argv[1]
for wt in data.get("worktrees", []):
    if wt.get("path") == path:
        print(wt.get("port") or "")
        break
' "${wt_path}")"

  if [[ -n "${port}" && "${port}" != "null" && "${port}" != "None" ]]; then
    if port_in_use "${port}"; then
      local listener_pid
      listener_pid="$(lsof -Pi ":${port}" -sTCP:LISTEN -t 2>/dev/null | head -n1)"
      if [[ -n "${listener_pid}" ]]; then
        kill "${listener_pid}" >/dev/null 2>&1 || true
      fi
    fi
  fi
}

# ---- dashboard ---------------------------------------------------------------

# The per-repo dashboard is a convenience, never a requirement. Auto-start is
# best-effort: a missing node binary or a slow health check must not fail
# create/start.

dashboard_disabled() {
  case "${WT_NO_DASHBOARD:-}" in
    1|[Tt][Rr][Uu][Ee]) return 0 ;;
    *) return 1 ;;
  esac
}

# Print the repoRoot reported by a dashboard on <port> when it is healthy.
dashboard_health_repo_root() {
  local port="$1"
  /usr/bin/python3 - "${port}" <<'PY' 2>/dev/null
import json, sys, urllib.request
port = sys.argv[1]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    with opener.open(f"http://127.0.0.1:{port}/api/health", timeout=2) as response:
        data = json.load(response)
except Exception:
    sys.exit(1)
if not data.get("ok"):
    sys.exit(1)
print(data.get("repoRoot") or "")
PY
}

dashboard_state_field() {
  local field="$1"
  [[ -f "${DASHBOARD_STATE}" ]] || return 1
  /usr/bin/python3 - "${DASHBOARD_STATE}" "${field}" <<'PY' 2>/dev/null
import json, sys
try:
    with open(sys.argv[1]) as f:
        data = json.load(f)
except Exception:
    sys.exit(1)
value = data.get(sys.argv[2])
if value is None:
    sys.exit(1)
print(value)
PY
}

write_dashboard_state() {
  local port="$1"
  local pid="$2"
  mkdir -p "${WT_ROOT}"
  /usr/bin/python3 - "${DASHBOARD_STATE}" "${REPO_ROOT}" "${port}" "${pid}" <<'PY'
import json, sys
path, repo_root, port, pid = sys.argv[1:5]
with open(path, "w") as f:
    json.dump({"repoRoot": repo_root, "port": int(port), "pid": int(pid)}, f, indent=2)
    f.write("\n")
PY
}

# Print "<port> <pid>" for a live dashboard for this repo, else return 1.
# Read-only: it never writes state or starts a server.
dashboard_live() {
  local port pid healthy
  port="$(dashboard_state_field port || true)"
  pid="$(dashboard_state_field pid || true)"
  if [[ -n "${port}" && -n "${pid}" ]] && kill -0 "${pid}" >/dev/null 2>&1; then
    healthy="$(dashboard_health_repo_root "${port}" || true)"
    if [[ "${healthy}" == "${REPO_ROOT}" ]]; then
      printf '%s %s\n' "${port}" "${pid}"
      return 0
    fi
  fi
  healthy="$(dashboard_health_repo_root "${DEFAULT_DASHBOARD_PORT}" || true)"
  if [[ "${healthy}" == "${REPO_ROOT}" ]]; then
    pid="$(port_listener_pid "${DEFAULT_DASHBOARD_PORT}")"
    if [[ -n "${pid}" ]]; then
      printf '%s %s\n' "${DEFAULT_DASHBOARD_PORT}" "${pid}"
      return 0
    fi
  fi
  return 1
}

# Print the URL of the dashboard recorded for this repo, if any.
dashboard_url() {
  local port
  port="$(dashboard_state_field port || true)"
  if [[ -n "${port}" ]]; then
    printf 'http://localhost:%s\n' "${port}"
  fi
}

# Ensure exactly one dashboard for this repo is running. Repeated calls are
# no-ops once a healthy instance is recorded or can be adopted.
ensure_dashboard() {
  local requested_port="${1:-}"

  if dashboard_disabled; then
    return 0
  fi

  if ! command -v node >/dev/null 2>&1; then
    info "dashboard: node not found; continuing without it"
    return 0
  fi

  local state_port state_pid
  state_port="$(dashboard_state_field port || true)"
  state_pid="$(dashboard_state_field pid || true)"

  if [[ -n "${state_port}" && -n "${state_pid}" ]] && kill -0 "${state_pid}" >/dev/null 2>&1; then
    if [[ "$(dashboard_health_repo_root "${state_port}" || true)" == "${REPO_ROOT}" ]]; then
      info "dashboard: http://localhost:${state_port} (pid ${state_pid})"
      return 0
    fi
  fi

  # Adopt a healthy instance that is not recorded (or whose record went stale)
  # instead of spawning a duplicate. Check the default port, the stale record,
  # and any explicit request in that order.
  local adopt_ports=("${DEFAULT_DASHBOARD_PORT}")
  [[ -n "${state_port}" ]] && adopt_ports+=("${state_port}")
  [[ -n "${requested_port}" ]] && adopt_ports+=("${requested_port}")
  local port healthy adopt_pid
  for port in "${adopt_ports[@]}"; do
    healthy="$(dashboard_health_repo_root "${port}" || true)"
    if [[ "${healthy}" == "${REPO_ROOT}" ]]; then
      adopt_pid="$(port_listener_pid "${port}")"
      if [[ -n "${adopt_pid}" ]]; then
        write_dashboard_state "${port}" "${adopt_pid}"
        info "dashboard: adopted running instance at http://localhost:${port} (pid ${adopt_pid})"
        return 0
      fi
    fi
  done

  if [[ -n "${requested_port}" ]] && ! port_in_use "${requested_port}"; then
    port="${requested_port}"
  else
    port="$(find_free_port_from "${DEFAULT_DASHBOARD_PORT}")"
  fi

  mkdir -p "${WT_ROOT}"
  info "dashboard: starting at http://localhost:${port}"
  nohup node "${SKILL_DIR}/dashboard/server.mjs" --repo "${REPO_ROOT}" --port "${port}" \
    </dev/null >"${WT_ROOT}/dashboard.log" 2>&1 &
  local pid=$!
  disown "${pid}" 2>/dev/null || true

  local attempt
  for ((attempt = 0; attempt < 20; attempt++)); do
    sleep 0.1
    if [[ "$(dashboard_health_repo_root "${port}" || true)" == "${REPO_ROOT}" ]]; then
      write_dashboard_state "${port}" "${pid}"
      info "dashboard: http://localhost:${port} (pid ${pid})"
      return 0
    fi
  done

  if kill -0 "${pid}" >/dev/null 2>&1; then
    kill "${pid}" >/dev/null 2>&1 || true
  fi
  info "dashboard: failed to start on port ${port}; see ${WT_ROOT}/dashboard.log; continuing without it"
  return 0
}

cmd_dashboard_status() {
  local live
  if live="$(dashboard_live)"; then
    local port pid
    read -r port pid <<<"${live}"
    printf 'running\t%s\t%s\n' "${port}" "${pid}"
  else
    echo "stopped"
  fi
  return 0
}

cmd_dashboard_port() {
  local live
  if live="$(dashboard_live)"; then
    local port pid
    read -r port pid <<<"${live}"
    printf '%s\n' "${port}"
    return 0
  fi
  return 1
}

cmd_dashboard_stop() {
  local live killed=false port pid
  if live="$(dashboard_live)"; then
    read -r port pid <<<"${live}"
    kill "${pid}" >/dev/null 2>&1 || true
    killed=true
  fi

  local state_port state_pid
  state_port="$(dashboard_state_field port || true)"
  state_pid="$(dashboard_state_field pid || true)"
  if [[ -n "${state_pid}" ]] && kill -0 "${state_pid}" >/dev/null 2>&1; then
    kill "${state_pid}" >/dev/null 2>&1 || true
    killed=true
    port="${state_port:-${port:-}}"
    pid="${state_pid}"
  fi

  rm -f "${DASHBOARD_STATE}"

  if [[ "${killed}" == true ]]; then
    local attempt
    for ((attempt = 0; attempt < 20; attempt++)); do
      kill -0 "${pid}" >/dev/null 2>&1 || break
      sleep 0.1
    done
    info "dashboard stopped (port ${port:-?}, pid ${pid:-?})"
  else
    info "dashboard is not running"
  fi
  return 0
}

cmd_dashboard() {
  local action="status"
  local requested_port=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port)
        requested_port="${2:-}"
        shift 2
        ;;
      status|start|stop|port)
        action="$1"
        shift
        ;;
      -*)
        error "unknown option: $1"
        ;;
      *)
        error "unexpected argument: $1"
        ;;
    esac
  done

  case "${action}" in
    start) ensure_dashboard "${requested_port}" ;;
    status) cmd_dashboard_status ;;
    stop) cmd_dashboard_stop ;;
    port) cmd_dashboard_port ;;
  esac
}

# ---- shared paths ------------------------------------------------------------

# Symlink the main checkout's node_modules plus any extra requested paths into
# the worktree. node_modules is mandatory for Metro; extras cover gitignored
# runtime files (for example .env.local) that a repo needs.
link_shared_paths() {
  local wt_path="$1"
  shift
  local rel
  local linked=()
  local main_node_modules="${REPO_ROOT}/node_modules"
  if [[ -d "${main_node_modules}" && ! -e "${wt_path}/node_modules" ]]; then
    ln -s "${main_node_modules}" "${wt_path}/node_modules"
    linked+=("node_modules")
    info "linked node_modules from the main checkout" >&2
  fi
  for rel in "$@"; do
    local src="${REPO_ROOT}/${rel}"
    local dst="${wt_path}/${rel}"
    if [[ -e "${src}" && ! -e "${dst}" ]]; then
      mkdir -p "$(dirname "${dst}")"
      ln -s "${src}" "${dst}"
      linked+=("${rel}")
      info "linked ${rel} from the main checkout" >&2
    fi
  done
  local IFS=","
  echo "${linked[*]:-}"
}

unlink_shared_paths() {
  local wt_path="$1"
  local rel
  while IFS= read -r rel; do
    [[ -n "${rel}" ]] || continue
    local dst="${wt_path}/${rel}"
    if [[ -L "${dst}" ]]; then
      rm -f "${dst}"
    fi
  done < <(registry_shared_paths "${wt_path}")
}

# ---- commands ----------------------------------------------------------------

parse_common_create_args() {
  BRANCH=""
  REQUESTED_PORT=""
  SHARE_PATHS=()
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port)
        REQUESTED_PORT="${2:-}"
        shift 2
        ;;
      --share)
        SHARE_PATHS+=("${2:-}")
        shift 2
        ;;
      -*)
        error "unknown option: $1"
        ;;
      *)
        if [[ -z "${BRANCH}" ]]; then
          BRANCH="$1"
        else
          error "unexpected argument: $1"
        fi
        shift
        ;;
    esac
  done
}

cmd_create() {
  parse_common_create_args "$@"

  if [[ -z "${BRANCH}" ]]; then
    error "branch name is required"
  fi

  local dir_name
  dir_name="$(branch_to_dir "${BRANCH}")"
  local wt_path="${WT_ROOT}/${dir_name}"

  if [[ -d "${wt_path}" ]]; then
    error "worktree directory already exists: ${wt_path}"
  fi

  local port
  port="$(resolve_port "${REQUESTED_PORT}")"

  mkdir -p "${WT_ROOT}"

  if git -C "${REPO_ROOT}" show-ref --verify --quiet "refs/heads/${BRANCH}"; then
    info "branch '${BRANCH}' already exists; checking it out into worktree"
    git -C "${REPO_ROOT}" worktree add "${wt_path}" "${BRANCH}"
  else
    info "creating branch '${BRANCH}' and worktree at ${wt_path}"
    git -C "${REPO_ROOT}" worktree add -b "${BRANCH}" "${wt_path}"
  fi

  local shared_csv
  shared_csv="$(link_shared_paths "${wt_path}" ${SHARE_PATHS[@]+"${SHARE_PATHS[@]}"})"

  add_registry_entry "${BRANCH}" "${wt_path}" "${port}" "${shared_csv}"

  info "starting Metro in the background on port ${port}"
  start_metro_and_record_pid "${wt_path}" "${port}"
  local pid
  pid="$(registry_field "${wt_path}" "pid")"

  ensure_dashboard
  local dash_url
  dash_url="$(dashboard_url)"

  info "worktree created"
  echo ""
  echo "  Branch: ${BRANCH}"
  echo "  Path:   ${wt_path}"
  echo "  Port:   ${port}"
  echo "  PID:    ${pid}"
  echo "  Shared: ${shared_csv:-none}"
  echo "  Dashboard: ${dash_url:-not running}"
  echo ""
  echo "Metro is starting in the background. Switch the dev client to port ${port} to load this worktree."
  echo "To stop it later:"
  echo ""
  echo "  bash ${SKILL_DIR}/wt.sh stop ${BRANCH}"
}

cmd_list() {
  ensure_registry
  prune_stale_registry
  local data
  data="$(read_registry)"

  local count
  count="$(echo "${data}" | /usr/bin/python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("worktrees", [])))')"

  if [[ "${count}" == "0" ]]; then
    info "no worktrees tracked yet"
    return 0
  fi

  printf '%-6s %-10s %-30s %s\n' "Port" "Status" "Branch" "Path"
  printf '%-6s %-10s %-30s %s\n' "------" "------" "------------------------------" "----"

  echo "${data}" | /usr/bin/python3 -c '
import json, sys, subprocess, os
data = json.load(sys.stdin)

def is_running(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except Exception:
        return False

def port_active(port):
    try:
        subprocess.check_call(f"lsof -Pi :{port} -sTCP:LISTEN -t >/dev/null 2>&1", shell=True)
        return True
    except Exception:
        return False

for wt in data.get("worktrees", []):
    port = wt.get("port") or "?"
    pid = wt.get("pid")
    running = False
    if pid:
        running = is_running(pid)
    if not running and str(port).isdigit():
        running = port_active(port)
    status = "running" if running else "stopped"
    branch = wt.get("branch", "?")
    path = wt.get("path", "?")
    print(f"{str(port):<6} {status:<10} {branch:<30} {path}")
'

  echo ""
  info "to start a worktree, run:"
  echo "  bash ${SKILL_DIR}/wt.sh start <branch-or-path> [--port N]"
  echo ""
  info "to stop a worktree, run:"
  echo "  bash ${SKILL_DIR}/wt.sh stop <branch-or-path>"
}

cmd_status() {
  local filter="all"
  if [[ "${1:-}" == "--running" ]]; then
    filter="running"
  fi

  if [[ ! -f "${REGISTRY}" ]]; then
    return 0
  fi

  prune_stale_registry 2>/dev/null

  local registry_data
  registry_data="$(read_registry)"
  local count
  count="$(printf '%s' "${registry_data}" | /usr/bin/python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("worktrees", [])))')"
  if [[ "${count}" == "0" ]]; then
    return 0
  fi

  printf '%s' "${registry_data}" | /usr/bin/python3 -c '
import json, sys, os, subprocess
filter = sys.argv[1]

def is_running(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except Exception:
        return False

def port_active(port):
    try:
        subprocess.check_call(f"lsof -Pi :{port} -sTCP:LISTEN -t >/dev/null 2>&1", shell=True)
        return True
    except Exception:
        return False

data = json.load(sys.stdin)
for wt in data.get("worktrees", []):
    path = wt.get("path", "")
    if not os.path.isdir(path):
        continue
    port = wt.get("port")
    pid = wt.get("pid")
    running = False
    if pid:
        running = is_running(pid)
    if not running and port is not None:
        running = port_active(port)
    if filter == "running" and not running:
        continue
    status = "running" if running else "stopped"
    port_str = str(port) if port is not None else "-"
    branch = wt.get("branch", "?")
    print(f"{branch}\t{path}\t{port_str}\t{status}")
' "${filter}"
}

cmd_start() {
  local target=""
  local requested_port=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port)
        requested_port="${2:-}"
        shift 2
        ;;
      -*)
        error "unknown option: $1"
        ;;
      *)
        if [[ -z "${target}" ]]; then
          target="$1"
        else
          error "unexpected argument: $1"
        fi
        shift
        ;;
    esac
  done

  if [[ -z "${target}" ]]; then
    error "branch name or worktree path is required"
  fi

  maybe_retarget_for_path "${target}"

  local wt_path
  wt_path="$(resolve_worktree_path "${target}")"
  if [[ -z "${wt_path}" ]]; then
    error "could not resolve worktree for '${target}'"
  fi

  if [[ ! -e "${wt_path}/node_modules" ]]; then
    error "no node_modules in ${wt_path}; recreate the worktree so it links the main checkout's dependencies"
  fi

  local data
  data="$(read_registry)"

  local current_port
  current_port="$(registry_field "${wt_path}" "port")"

  local existing_pid
  existing_pid="$(registry_field "${wt_path}" "pid")"

  if [[ -n "${existing_pid}" && "${existing_pid}" != "null" && "${existing_pid}" != "None" ]]; then
    if is_metro_running "${existing_pid}"; then
      info "Metro is already running for this worktree on port ${current_port} (PID ${existing_pid})"
      ensure_dashboard
      return 0
    fi
    clear_worktree_pid "${wt_path}"
  fi

  local port
  if [[ -n "${requested_port}" ]]; then
    port="${requested_port}"
  elif [[ -n "${current_port}" && "${current_port}" != "null" && "${current_port}" != "None" ]]; then
    port="${current_port}"
  else
    port="${DEFAULT_START_PORT}"
  fi

  while port_in_use "${port}"; do
    info "port ${port} is in use; trying $((port + 1))"
    port=$((port + 1))
    if [[ ${port} -gt 65535 ]]; then
      error "no free port found"
    fi
  done

  set_worktree_port "${wt_path}" "${port}"

  info "starting Metro in the background on port ${port}"
  start_metro_and_record_pid "${wt_path}" "${port}"
  local pid
  pid="$(registry_field "${wt_path}" "pid")"

  info "Metro started on port ${port} (PID ${pid})"

  ensure_dashboard
}

cmd_stop() {
  local target=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      -*)
        error "unknown option: $1"
        ;;
      *)
        if [[ -z "${target}" ]]; then
          target="$1"
        else
          error "unexpected argument: $1"
        fi
        shift
        ;;
    esac
  done

  if [[ -z "${target}" ]]; then
    error "branch name or worktree path is required"
  fi

  maybe_retarget_for_path "${target}"

  local wt_path
  wt_path="$(resolve_worktree_path "${target}")"
  if [[ -z "${wt_path}" ]]; then
    error "could not resolve worktree for '${target}'"
  fi

  info "stopping Metro for worktree at ${wt_path}"
  kill_worktree_metro "${wt_path}"
  clear_worktree_port_and_pid "${wt_path}"
  info "Metro stopped"
}

cmd_remove() {
  local target=""
  local force=false
  local delete_branch=false

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --force)
        force=true
        shift
        ;;
      --delete-branch)
        delete_branch=true
        shift
        ;;
      -*)
        error "unknown option: $1"
        ;;
      *)
        if [[ -z "${target}" ]]; then
          target="$1"
        else
          error "unexpected argument: $1"
        fi
        shift
        ;;
    esac
  done

  if [[ -z "${target}" ]]; then
    error "branch name or worktree path is required"
  fi

  maybe_retarget_for_path "${target}"

  local matched_path
  matched_path="$(resolve_worktree_path "${target}")"
  if [[ -z "${matched_path}" ]]; then
    error "could not resolve worktree for '${target}'"
  fi

  local matched_branch
  matched_branch="$(git -C "${matched_path}" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  if [[ -z "${matched_branch}" ]]; then
    matched_branch="unknown"
  fi

  info "stopping Metro for worktree at ${matched_path}"
  kill_worktree_metro "${matched_path}"
  clear_worktree_port_and_pid "${matched_path}"

  unlink_shared_paths "${matched_path}"

  info "removing worktree at ${matched_path}"
  if [[ "${force}" == true ]]; then
    git -C "${REPO_ROOT}" worktree remove --force "${matched_path}"
  else
    git -C "${REPO_ROOT}" worktree remove "${matched_path}"
  fi

  prune_stale_registry 2>/dev/null

  if [[ "${delete_branch}" == true ]]; then
    if [[ "${matched_branch}" != "unknown" && "${matched_branch}" != "HEAD" ]]; then
      info "deleting local branch '${matched_branch}'"
      git -C "${REPO_ROOT}" branch -D "${matched_branch}" || true
    else
      info "skipping branch deletion (branch not determined)"
    fi
  fi

  info "worktree removed"
}

cmd_prune() {
  ensure_registry
  prune_stale_registry
  info "registry pruned"
}

needs_lock() {
  case "$1" in
    create|start|stop|list|remove|prune) return 0 ;;
    status) [[ -f "${REGISTRY}" ]] ;;
    *) return 1 ;;
  esac
}

main() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --repo)
        REPO_OVERRIDE="${2:-}"
        shift 2
        ;;
      --help|-h)
        show_usage
        return 0
        ;;
      *)
        break
        ;;
    esac
  done

  if [[ $# -lt 1 ]]; then
    show_usage
    exit 1
  fi

  local command="$1"
  if [[ "${command}" == "help" || "${command}" == "--help" || "${command}" == "-h" ]]; then
    show_usage
    return 0
  fi
  shift

  require_python

  if [[ "${command}" == "status" ]]; then
    resolve_repo 2>/dev/null || exit 0
    require_rn_repo >/dev/null 2>&1 || exit 0
  else
    resolve_repo || error "not a git repository (run from an Expo/React Native project, or pass --repo <path>)"
    require_rn_repo || error "not an Expo / React Native project: ${REPO_ROOT}"
  fi

  if needs_lock "${command}"; then
    acquire_registry_lock
    trap release_registry_lock EXIT
  fi

  case "${command}" in
    create)
      cmd_create "$@"
      ;;
    start)
      cmd_start "$@"
      ;;
    stop)
      cmd_stop "$@"
      ;;
    list)
      cmd_list "$@"
      ;;
    status)
      cmd_status "$@"
      ;;
    remove)
      cmd_remove "$@"
      ;;
    prune)
      cmd_prune "$@"
      ;;
    dashboard)
      cmd_dashboard "$@"
      ;;
    *)
      error "unknown command: ${command}"
      ;;
  esac
}

main "$@"
