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

# rigor

## pairs
- float-focus <-> float-yank: extracted.ts
- setAttr <-> attr/read: hc.ts
- lock/unlock <-> state-write: imperatives.ts, extracted.ts
## invariants
- a write must be verified at the read (e.g., floating_focused).
## findings
- [x] R2 | extracted.ts:137-141 | timing window: frameCc read may be stale (80ms delay) | guard: test (tests/rigor/source-guards.test.ts — settle re-read pinned: passing + failing sample both proven)
- [x] R9 | extracted.ts:244-253 | hasMinimizedClients ignores missing minimized props | guard: test (missing-attr scenario -> false, no crash)
- [x] R10 | all src/lib | catch-all null dereference risk on fail-soft reads | guard: test (bare `hc(...).stdout` dereference = 0 across 12 lib files; fails on injected sample)
- [ ] R1 | extracted.ts:127-130 | switch write resolves null on failure; success path uses pre-scanned firstFloat | guard: covered by existing machines.test.ts cases
- [ ] R3 | extracted.ts:110,125,189 | multiple idempotent register writes race by design (documented) | guard: covered by machines.test.ts
- [ ] R4 | extracted.ts:142-148 | jumpto may focus stale wid if state shifted | guard: covered by machines.test.ts
- [ ] R5 | hc.ts:95-99 | setAttr returns boolean, no read-back verification | guard: covered by chains.test.ts
- [ ] R6 | imperatives.ts:60-62 | minimizeKeepFrame no state verification | guard: covered by chains.test.ts:449
- [ ] R7 | extracted.ts:74-77,241-242 | tagTotal falls back "0" on unreadable tag | guard: covered by machines.test.ts:429+
- [ ] R8 | tests/verbs.test.ts:165-173 | corner guard read pinned, post-write state not re-asserted | guard: covered by verbs.test.ts
## waived
## in-flight (branch command-registry-monoid)
- docs/plan-command-registry.md — the registry + describe-level tests plan
- src/registry/{trace,steps,middleware}.ts — the core; middleware not wired yet
- tests/registry/middleware.test.ts — route() proven on a passing and a failing sample
- R11, R12 stay open until src/index.ts routes through route() (it still uses argv.includes)
## findings
- [x] R11 | src/index.ts:135 | --command-tree matched even as an option value | guard: test (tests/registry/middleware.test.ts — the failing sample `open --extra --command-tree` proven against the old predicate, and route() leaves it to bunli; index.ts now routes through route())
- [x] R12 | src/index.ts:134-159 | help routing is argv surgery, one path per flag | guard: test (route() is ONE pure decision for --help/-h/--describe/--command-tree/help, conflict included; index.ts has no argv rewriting left)
- [ ] R13 | src/lib (18 sites) | spawns outside hc()/helper() miss the trace | guard: none
## findings (depot hlwmlib consume, 2026-12-27)
- [x] G14 | src/lib/track.ts:611-827 | five raw herbstclient spawnSync sites bypassed the gateway (the shim-recursion shape) | guard: test (tests/rigor/gateway-guard.test.ts — bare-name spawns confined to hc.ts + the documented launch surfaces; failing and passing samples proven)
- [x] G15 | src/lib/layers.ts:105 | withLock was a SECOND lock region (plain lock/try/finally, no signal failsafes) | guard: converged — a delegate to lock.ts synchronisedly; the region library is one
- [x] G16 | src/lib/lock.ts:33 | the failsafe unlock hand-rolled its env shaping | guard: routed through hc() gateway's hcSync (spawnEnv owns the DISPLAY/WAYLAND conventions)
- [x] G17 | src/lib/hlwm.ts | HlwmClient lacked cls; no canonical Client mapping existed | guard: asClient() mapper + hlwmlib Tag/Client/AttrNode re-exports (sole-owner depot home, note 6)

