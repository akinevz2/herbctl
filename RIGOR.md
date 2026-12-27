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
## parser pass (2026-12-26)
## pairs
- declared option <-> handler consumption: commands/*.ts (declare in `options:`, read via flags.<name> or the resolveLine VerbDecl binding)
- boolean short flag <-> next word: option(z.boolean()) must declare argumentKind "flag" (bunli value-consumption crash class, bd94cbb precedent)
## invariants
- every z.boolean() option declares argumentKind "flag" — no crash on `verb --flag word`.
- every declared option is read by its handler (flags.<name> literal or the VerbDecl binding) — never declared-but-unread.
## findings
- [x] R14 | src/commands/open.ts (handler) | 4b11bf9 deleted the -w/--with WORD-machine branch: `Mod-<index>` degraded to the bare palette ("just herbctl") | guard: test (tests/open-palette.test.ts) — restored dispatch
- [x] R15 | src/commands/add.ts:55 | `active` boolean missing argumentKind "flag": `herbctl add --active frame` crashed BunliValidationError before the verb (the usage line itself broken) | guard: script+test (scripts/rigor-args-guards.ts, tests/rigor/args-guards.test.ts — failing + passing samples proven)
- [ ] R16 | src/commands/open.ts | the R14 restore initially dropped the `-t` no-strings seeded-session branch (fixed the same day) | guard: script (the rigor-args-guards read check + the open-palette tests)
- [x] R17 | src/commands/open.ts (strip + accept) | the -w EDITABLE TAIL: the prefill's last word is meant to be REPLACED (the Mod-index digit -> the typed title, b8d53a7d); a typed line diverging from the literal prefix failed the strip -> the WHOLE typed line became the quoted operand (`herbctl find 3 'herbctl find config'` -> find's needle `3 herbctl find config` -> the malformed tag create) | guard: test (tests/open-palette.test.ts — the Mod-3 drift case, failing + passing proven)
## runner pass (2026-12-27; single ledger: herbctl + hlwmlib + the pins — the Runner contract crosses the three)
## pairs
- constructed HcOutcome <-> the performed outcome: runner/consumer.ts (consume RETURNS the performed outcome; a failure is always a value someone reads)
- raw lock/unlock <-> ensureLocked/synchronisedly: lib/lock.ts (the only lock entry; the failsafes protect every stage from a mid-lock termination)
- fire-and-forget <-> the record seam: scripts/rigor-no-fire-and-forget.ts (the gate)
## invariants
- not a single await invoked without being assigned into a consumed value.
- `void hc(` zero-tolerance in every mode (the discarded-HcCall antipattern).
- every spawn through the monadic surface (herbstclient spawn) — the whitelist is the audit.
- the machine's code returns as a value; no mid-chain process.exit.
## findings
- [x] R18 | src/runner (the dispatch + consumer) | a machine may return HcOutcome: ctx.runner CONSUMES it (the performed ok = the exit code; the failures recorded, never dropped) | guard: script+test (the outcome exemplars green, 207/0)
- [x] R19 | hlwmlib (region.ts + hc-lock.ts) | HcLock FIRST-CLASS (the machinery's only constructor); locking(future, closure) composes failures-carrying outcomes; the monoid over HcOutcome; consume returns the PERFORMED outcome | guard: test (depot tests/locking.test.ts, 13/13 — commit 9cedf7a)
- [x] R20 | commands/open.ts | acquireLock PURGED; ensureLocked the only entry; the argv via ctx.flag/ctx.positional; the exit code RETURNS (no mid-chain process.exit) | guard: typecheck + suite (207/0)
- [ ] R21 | lib/chains.ts (39 sites) | the chains convert to the record seam (the exemplar: minimizeOrPicker done) | guard: script (the gate counts)
- [ ] R22 | lib/imperatives.ts + lift-cycle.ts + extracted.ts (91 sites) | the float/lift interleaves: the reads stay awaits, the writes record | guard: script
- [ ] R23 | lib/rofi.ts + terminal.ts (17 sites) | the seed flow's spawnSyncs -> hc("spawn","tmux",...); the attach detection by WM pids | guard: script
- [ ] R24 | lib/probe.ts + track.ts (41 sites) | the reaper harness: the herbstclient sync reads -> hc async; the notifications -> recorded hcs("spawn") | guard: script
- [x] R-guard | scripts/rigor-no-fire-and-forget.ts | void-hc ALWAYS enforced (zero tolerance); the bare-await inventory (327 after the void-contract class exemption); --enforce at zero | guard: proven failing (the rigorprobe void-hc + argumentKind samples) + passing (the clean tree)
## waived
- the spawnDetached notification INTERIM: stage-2 recorded steps (the gate classifies; the interim documented in the depot's design-hc-consumer.md)
