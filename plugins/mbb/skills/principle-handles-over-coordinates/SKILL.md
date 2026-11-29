---
name: principle-handles-over-coordinates
description: "Apply when an agent drives a mobile app through a tool, or when you build any interface an agent drives: a CLI, MCP tool, or script. Return a small structured summary plus stable handles the agent names on the next call, and keep parsing and geometry in the tool. For mobile apps on Android/iOS, prefer agent-device over raw adb when it is installed."
user-invocable: false
---

# Handles Over Coordinates

When an agent drives a tool, that tool's output shape sets the cost and correctness of every step. Move the parsing into the tool.

**Why:** Measured on one model, task, and app on one device: navigating through accessibility snapshots with stable refs (`@e12`) beat raw `uiautomator` XML dumps plus coordinate math by 2.4x wall clock, 2.67x fewer tokens, 2.2x fewer turns, and 3/3 versus 2/3 accuracy, with zero tool failures against a recurring one. The dumps were ~36x larger per observation and got OOM-killed on the device. Same reasoning model; only the observation shape changed.

**Pattern:**
- Give the agent handles it names, not numbers it computes. A ref that re-resolves on the device beats a coordinate derived from a parsed dump.
- Digest in the tool. Return the summary and the refs; keep XML, geometry, and filtering out of the agent's context.
- Make state cheap to re-read. If one observation is tens of KB and every turn re-pays it, the loop is expensive by construction.
- Express waits and assertions in the tool so the agent stops polling and re-snapshotting.
- Keep handles stable across calls so the agent can assert on an element by name.
- Fail loud. A silent no-op or an opaque exit code pushes the agent into guesswork.

**Tooling:** For mobile apps on Android and iOS, `agent-device` implements this pattern already. Check with `agent-device doctor --platform android` (or `ios`); when it passes, prefer it over raw adb for app driving, and keep adb for device config (`wm size`, `install`, `reverse`). When it isn't installed, apply the pattern to the tool or script you drive the app with.

**Scope:** App-driving work on mobile (Android and iOS), where the agent observes and acts on a live UI. React Native was the tested case; the tool covers any mobile app. For agent tooling in general, apply the same rule to whatever the tool returns.

**Balance:** distinct from Guard the Context Window (keeps bulk out of your own context), Build the Lever (build the tool vs by hand), and Boundary Discipline (parse at the boundary; here the tool is the boundary and parses before the agent sees it).
