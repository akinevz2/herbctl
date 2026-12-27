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

