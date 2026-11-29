# Handles Over Coordinates

This principle came from comparing agent-device with plain adb terminal commands. Same model, same task, same device. Three trials per arm, with the device reset before each one.

## The task

The agent had to open the foldable-test app, find and open the world `slayTheUdon`, report its author and platforms, widen the emulator window and confirm the app showed the list and detail side by side with the world still selected, shrink it back and confirm the detail was still on screen, then save a screenshot of each layout.

The runs were graded against the real values. The author is `-帕休-`, and the platforms are Desktop, Android, and iOS.

## Results

| Metric | adb (A) | agent-device (B) | B advantage |
| :--- | ---: | ---: | :--- |
| Wall clock | 147.8s (72 to 232) | 61.7s (55 to 70) | 2.4x faster, far tighter |
| Input tokens | 48,768 | 35,659 | 1.37x fewer |
| Output tokens | 3,033 | 1,033 | 2.9x fewer |
| Reasoning tokens | 6,060 | 793 | 7.6x fewer |
| Cache-read tokens | 1,065,771 | 382,933 | 2.78x fewer |
| Total tokens incl cache | 1,123,632 | 420,419 | 2.67x fewer |
| Assistant turns | 28.3 | 12.7 | 2.2x fewer |
| Tool calls | 30.7 | 12.7 | 2.4x fewer |
| Correct author | 2 of 3 | 3 of 3 | |
| Tool failures | recurring | none | |

Both arms saved the screenshots and reset the window on every run. The gap is in the observation channel. A raw `uiautomator` dump is about 21 KB of XML that the agent has to turn into tap coordinates, and on this device the dump was OOM-killed on two of the three adb runs. With no usable dump, the adb agent fell back to reading screenshots and tapping estimated pixels. That is where its one wrong answer came from, the author name reported with a wrong character. agent-device hands back a roughly 589 byte snapshot with stable refs, so every run reduced to `open`, `snapshot`, `press <ref> --settle`, and none of them failed. Same model on both sides. The only thing that changed was the shape of what the tool returned.

## Trade-offs

| Dimension | agent-device | plain adb |
| :--- | :--- | :--- |
| What it is | CLI and MCP server with accessibility-aware snapshots, selectors, and assertions | Raw device primitives (`uiautomator dump`, `input tap`, `screencap`, `wm size`) |
| Observation output | ~589 B structured snapshot with stable refs (`@eN`) | ~21 KB XML tree the agent must parse |
| Element targeting | Named refs and selectors resolved by the tool | Pixel coordinates the agent computes itself |
| Accuracy aids | `wait` / `is` assertions, `--settle` diffs, `interactionBlocked` | None |
| Failure mode | Loud errors, non-zero exit | Silent no-op taps on wrong coordinates; dump can be OOM-killed |
| Setup | `npm i -g agent-device` plus `doctor`; two helper APKs pushed to the device; per-worktree session | None, ships with platform-tools |
| Overhead | Session start, ~337 to 465 ms warm snapshot, ~4.7 s cold first snapshot | Near-zero per call, but far more calls to do the same job |
| Trivial one-liner | Higher cost (session plus digest) | Lower |
| Multi-step app driving | Much lower, per the results above | Much higher |
| Device and window config | Not supported (no resize command) | Native (`wm size`, `install`, `reverse`, `logcat`) |
| Parallel agents | Device-claim coordination built in | None, agents race for the device |
| Extra footprint | One binary plus two APKs on the device | The platform tool only |
| Requires | Node 22.12+ | `adb` on PATH |

## When to use which

- **agent-device** for app driving. Reach for it whenever the agent has to look at the screen more than once, when token cost or latency is tight, or when several agents share a device.
- **adb** for device setup and lifecycle, things like `wm size`, `install`, `reverse`, `logcat`, `force-stop`, and `reboot`. Also for a one-shot action, or when agent-device is not installed or the app exposes nothing useful in its accessibility tree.
- **Both.** The agent-device runs still called adb for the window resize, because agent-device has no resize command. In practice the split is agent-device for the app and adb for the device.

## Caveats

- Three trials per arm, one app, one device, and one task shape, which happens to be the shape agent-device is built for. A trivial one-liner would probably favor adb.
- No independent cross-family judge was available at run time. I scored the rubric from the transcripts instead of trusting the arms' own summaries.
- The window resize is adb-only in both arms, so that step was shared rather than compared.
