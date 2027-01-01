# herbctl

kine's herbstluftwm controller: window-manager-optimised commands.
The hlwm keybind imperative layer — the dots keybind chains and the
float keybind state machines — as `herbctl <verb>` CLI subcommands
and importable functions.

[![CI](https://img.shields.io/github/actions/workflow/status/akinevz2/herbctl/ci.yml?branch=main)](https://github.com/akinevz2/herbctl/actions)
[![License](https://img.shields.io/badge/license-GPL--2.0--or--later-blue.svg)](LICENSE)

Project page: [akinevz.com/herbctl](https://akinevz.com/herbctl)

## Install

The package's `bin` entry is a TypeScript source (`src/index.ts`).
Install and run it with bun:

```sh
bun install          # or: bun add herbctl
bunx herbctl         # runs src/index.ts through bun's runtime
```

> **Note:** use bun or bunx, not npx — npx does not handle the
> TypeScript `bin` sources correctly.

For a standalone binary (the form the dots keybinds use), build it
with bunli:

```sh
git clone https://github.com/akinevz2/herbctl ./herbctl
cd ./herbctl
bun install
bun x bunli build    # -> dist/herbctl
```

## What it does

- **Imperative compositions** — every verb issues the same hlwm chains
  the source keybinding expresses (frame splitting, focus cycling,
  float state machines, zoom, yank/put).
- **Fail-soft throughout** — a failed herbstclient call resolves to a
  no-op with a stderr note, never a crashed keybind (the dots wrapper
  convention).

See `herbctl --help` for the full verb list.

## The synchronised verb — screen-locked command batches

`herbctl synchronised <command> [command...]` runs herbstclient
command strings under the screen lock (the hlwm `monitors_locked`
guard, the same shape the dots rofi scripts express as
lock/unlock pairs). Each string is ONE region: a `herbstclient lock`
prior, the command, a `herbstclient unlock` postfactum.

```sh
herbctl synchronised "add mytag" "move mytag" "use mytag"
herbctl synchronised -c "close" "close"     # continue past failures
herbctl synchronised -q "move default"      # suppress the ok/fail report
```

**Failsafes** — a locked screen may never outlive its region:

- a region command erroring releases the lock, reports `fail:` and
  (by default) stops the batch; `--continue-on-error` / `-c` keeps
  running the remaining strings
- SIGINT/SIGTERM/SIGHUP release the lock, then exit `128+n`
- the process-exit hook releases synchronously (async never survives
  `exit`)
- a failed `lock` (unreachable WM) runs the region without emitting
  an unlock — the release paths gate on the real guard state

Strings split on whitespace into herbstclient tokens, passed verbatim
(no shell interpolation — quoting is the caller's argument shape).
The exit code is `0` when every region ran, `1` when any failed.

**The library level** — importable as the machine the verb runs:

```ts
import { synchronisedly } from "herbctl/src/lib/lock.js";

await synchronisedly(async (guard) => {
    await hc("move", "default");
    // guard.unlock() — optional early, idempotent release
});
```

Nested regions compose (the hlwm lock is a counter): each
`synchronisedly` pairs exactly one lock with one unlock.

## The typed hlwm domain model — clients, tags, frames

`herbctl/src/lib/hlwm.ts` is the reference for hlwm's windows, tags
and frames:

```ts
import { clients, client, focusedClient, tags, focusedTag,
         frameTree, parseDump, findFramePath,
         type HlwmClient, type HlwmTag, type FrameNode } from "herbctl/src/lib/hlwm.js";
```

`HlwmClient` (wid/title/tag/pid/minimized/floating, native booleans),
`HlwmTag` (index/name/focused), `FrameNode` (the tiling tree, parsed
from `dump` once per tag). The engage plugin's registry/placement
`FrameNode` is the runtime twin of this reference shape. (The
orchestrator identity acquisition lives in the ENGAGE plugin — it
binds the plugin's tool boundary and reads the OPENCODE session
title; it is not a herbctl surface.)



## Dependencies

- [herbstutil](https://github.com/akinevz2/herbstutil) — the
  herbstclient attr compatibility layer this builds on.
- [hlwmlib](https://github.com/look-at-os/hlwmlib) — the sole-owner
  depot home for the hlwm Kinds (Tag / Client / AttrNode) that
  `src/lib/hlwm.ts` re-exports.

## Test

Every command is verified against the recorded argv of a mocked
`herbstclient` binary (plus mocked helper binaries) — `bun test`
covers the full verb set; nothing here needs a live WM to test.
