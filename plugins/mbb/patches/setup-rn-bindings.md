### 12. Wire the create-rn-worktree bindings (optional, mbb)

When the mbb plugin is installed, the **mbb:create-rn-worktree** skill ships harness bindings under its `bindings/` directory. If the project is React Native or Expo, offer once to wire them: `bash <mbb:create-rn-worktree base dir>/bindings/install.sh --harness auto`. Claude Code hooks merge into a repo's `.claude/settings.json` only with `--claude-project <repo> --write`. On no, move on. On the qualifying rerun, mention this offer in one line instead of asking.
