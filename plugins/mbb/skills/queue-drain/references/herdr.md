# herdr pause protocol for queue-drain

When `pauseOnHerdr` is true and `HERDR_SOCKET_PATH` is set, the skill queries the
herdr pane state to avoid dispatching work while you are active in another pane.

## Socket discovery

The herdr agent-state plugin (opencode only; installed in
`~/.config/opencode/plugins/herdr-agent-state.js`) sets these env vars. On Claude
Code no such plugin runs, so they are absent unless herdr exports them itself:

- `HERDR_SOCKET_PATH` is the path to the herdr unix socket.
- `HERDR_PANE_ID` is the current pane id.
- `HERDR_ENV` is set to `1` when the integration is live.

## Request protocol

The herdr protocol is JSON over a unix socket, one request per line. For
querying pane state:

```json
{
  "id": "<uuid>",
  "method": "pane.get_state",
  "params": { "pane_id": "<HERDR_PANE_ID>" }
}
```

Send via `socat` or `nc`:

```bash
echo '{"id":"q1","method":"pane.get_state","params":{"pane_id":"'"$HERDR_PANE_ID"'"}}' \
  | socat - UNIX-CONNECT:"$HERDR_SOCKET_PATH"
```

Response shape (expected):

```json
{ "id": "q1", "state": "idle" | "working" | "blocked" }
```

## Pause rule

- `working`: skip dispatch. Keep in-flight work alive.
- `blocked`: skip dispatch. Keep in-flight work alive.
- `idle`: proceed normally.
- `unknown`, no response, or timeout: proceed normally (fail-open).

## Notes

- The herdr protocol details may evolve. If `pane.get_state` is not supported,
  the skill degrades to a no-op (always proceeds).
- This protocol is observed, not contracted. Validate against your installed
  herdr version before relying on it.
