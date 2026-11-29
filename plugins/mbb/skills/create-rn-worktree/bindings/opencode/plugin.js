import fs from "node:fs"

const PROTECTED_KEYS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "bundledDependencies",
  "overrides",
  "resolutions",
  "packageManager",
  "engines",
]

const LOCKFILES = ["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"]
const CONFIGS = ["metro.config.js", "app.json"]

const PM_MUTATION = /(?:^|[;&|(\s])(?:pnpm|npm|yarn|bun)\s+(?:install|add|remove|i|rm|uninstall|ci)(?:\s|$)/

function basename(filePath) {
  const parts = filePath.split("/")
  return parts[parts.length - 1]
}

function isWorktreePath(value) {
  return typeof value === "string" && value.includes("_worktrees/")
}

function pickProtected(data) {
  const picked = {}
  for (const key of PROTECTED_KEYS) picked[key] = data[key] ?? null
  const pnpm = data.pnpm
  picked["pnpm.overrides"] = pnpm && typeof pnpm === "object" ? pnpm.overrides ?? null : null
  return picked
}

function proposedContent(args, filePath) {
  if (args.content !== undefined && args.content !== null) return args.content
  if (args.oldString !== undefined && args.newString !== undefined) {
    let current
    try {
      current = fs.readFileSync(filePath, "utf8")
    } catch {
      return null
    }
    return args.replaceAll
      ? current.split(args.oldString).join(args.newString)
      : current.replace(args.oldString, args.newString)
  }
  return undefined
}

function guardEdit(args, directory, worktree) {
  const filePath = args.filePath || ""
  if (!isWorktreePath(filePath) && !isWorktreePath(directory) && !isWorktreePath(worktree)) return
  const base = basename(filePath)

  if (CONFIGS.includes(base)) {
    throw new Error(
      `[worktree-guard] Blocked: editing ${base} inside a worktree. Metro and Expo config must stay consistent across worktrees. Make this change in the main checkout instead.`,
    )
  }
  if (LOCKFILES.includes(base)) {
    throw new Error(
      `[worktree-guard] Blocked: editing ${base} inside a worktree. Dependencies are owned by the main checkout and shared by symlink. Change dependencies and the lockfile in the main checkout instead.`,
    )
  }
  if (base !== "package.json") return

  const next = proposedContent(args, filePath)
  if (next === undefined) return

  let current = null
  try {
    current = fs.readFileSync(filePath, "utf8")
  } catch {
    current = null
  }
  if (current === null) {
    throw new Error(
      `[worktree-guard] Blocked: cannot evaluate the package.json edit in ${filePath}. Make the change in the main checkout.`,
    )
  }

  let oldData
  let newData
  try {
    oldData = JSON.parse(current)
    newData = JSON.parse(next)
  } catch {
    throw new Error(
      `[worktree-guard] Blocked: package.json edit produces invalid JSON. Make the change in the main checkout.`,
    )
  }

  if (JSON.stringify(pickProtected(oldData)) !== JSON.stringify(pickProtected(newData))) {
    throw new Error(
      `[worktree-guard] Blocked: dependency, pin, or toolchain change in package.json inside a worktree. Worktrees share the main checkout node_modules by symlink. Add, remove, or re-pin packages in the main checkout instead. A version bump and other non-dependency fields are allowed.`,
    )
  }
}

function guardBash(args, directory, worktree) {
  const command = args.command || ""
  if (!command) return
  const inWorktree = isWorktreePath(directory) || isWorktreePath(worktree) || isWorktreePath(command)

  if (inWorktree && PM_MUTATION.test(command)) {
    throw new Error(
      `[worktree-guard] Blocked: package-manager mutation from a worktree. The worktree node_modules is a symlink to the main checkout, so this would change the main checkout dependencies. Run the install in the main checkout instead.`,
    )
  }
}

export const CreateRnWorktreePlugin = async ({ directory, worktree }) => {
  return {
    "tool.execute.before": async (input, output) => {
      const args = output?.args || {}
      const tool = input?.tool
      if (tool === "edit" || tool === "write") guardEdit(args, directory, worktree)
      else if (tool === "bash" || tool === "shell") guardBash(args, directory, worktree)
    },
  }
}

export default CreateRnWorktreePlugin
