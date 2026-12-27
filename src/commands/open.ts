// src/commands/open.ts — THE palette verb: bare `herbctl open` is the
// command palette over the hlwm/shell helper scripts (the migrated
// hc_command); with a command argument it is the generic completion
// palette over that command's help.
//
//   herbctl open                       the command palette
//   herbctl open <command> [args...]   the hoisted string session:
//                                      a new FULLSCREEN (hoisted)
//                                      terminal hosting a RESUMABLE
//                                      tmux/screen session (the bare
//                                      seeded login shell when no
//                                      muxer exists), the provided
//                                      strings TYPED into its input
//                                      line (never executed)
//   herbctl open -w <words...>         the WORD machine: the whole
//                                      positional argument pre-fills
//                                      the rofi entry — the final word
//                                      the editable tail, NO trailing
//                                      space; ctrl-backspace pops a
//                                      WORD word-by-word (the
//                                      completions returning at the
//                                      trimmed line); the ROOT cut
//                                      lands on the bare command
//                                      palette
//
// The COMMAND palette: the WM-command REGISTRY
// (~/.config/herbstluftwm/aliases.list) IS the source of truth —
// herbctl PINNED at the top, the hc_* utilities (shipped or
// registry-included), the rofi_* group, the user inclusions at the
// tail; a registry file ABSENT initialises to just `herbctl`.

//   Return              FINISH OR DESCEND: commands whose help has
//                       completions (herbctl, the WM verbs) drop into
//                       the completion palette; plain scripts run
//                       silently, as always
//   Shift-Return        the PREFILLED terminal: a fullscreen,
//                       seeded login shell — the line lands in the
//                       input, trailed by one space (checks first:
//                       $TERMINAL, $SHELL, xdotool; no other app in
//                       fullscreen -> full noop; check misses ->
//                       the plain run shape)
//   Ctrl-Shift-Return   same, with --help appended
//   Tab / Ctrl-Return   Tab-completing a SINGLE command: the selection
//                       is handed to the completion palette (runPalette)
//   Escape              cancelled, nothing runs
//
// The COMPLETION palette: `herbctl open <command> [typed-args...]` —
// for herbctl the levels come from the in-process completion registry
// (lib/completions — the SAME data `herbctl completions --internal`
// reports as JSON), no help-text scraping: the level's tokens and
// --flags open as a rofi menu, with the level's surface as a PERMANENT
// dunst notification at every level (top level included, replace-id'd:
// one notification at a time, no timeout — it stays until dismissed).
// The notification carries a help ACTION (dunstify button): pressing
// it spawns a floated terminal showing the FULL `<command> --help`
// through a pager. From there:
//
//   Return            SUBMIT: the line with the typed/selected token,
//                     or the assembled line when the menu was empty —
//                     runs SILENTLY (detached, output discarded; a WM
//                     verb submitted this way leaves no parked
//                     terminal behind). No probing — drilling is
//                     Tab's job.
//   Shift-Return      the full help of the highlighted entry in a
//                     floated pager terminal — NON-consuming: the
//                     menu re-opens only AFTER the terminal closes
//                     (never on top of the help)
//   Ctrl-Shift-Return accept with output: the line runs in a floated
//                     temporary terminal (the output is the point)
//   Tab / Ctrl-Return descend: the selection is appended to the args
//                     and (for herbctl) the deeper level's surface
//                     replaces — single-level completions
//                     at a time, the replacing notification tracks the
//                     level
//   Escape            cancel
import { closeSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { ensureLocked } from "../lib/lock.js";
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import {
    ASCENDED,
    CUSTOM_1,
    DESCEND,
    DESCEND_ALT,
    HELP_TERMINAL,
    HELP_TERMINAL_SCROLL,
    SUBMITTED,
    rofiMenu,
    runInTerminal,
    spawnEnv,
} from "../lib/rofi.js";
import { launchTerminal } from "../lib/terminal.js";
import { tile } from "../lib/tile.js";
import { widCapable } from "../verbs.js";
import { pagerCmd } from "../lib/pager.js";
import { type VerbCompletions } from "../lib/completions.js";
import { spawnDetached } from "../lib/rule-spawn.js";
import { getCandidates, getTree, getVerb } from "../lib/completions.js";
import { listTags } from "../lib/allocate.js";
import { attrValue, listClients } from "../lib/hc.js";
import { allEntries, entryText } from "../lib/find.js";
import { hc } from "../lib/hc.js";
import { execute } from "../runner/runner.js";
import { VERB_OBJECTS, type ObjectKind } from "../verbs.js";

/** Which executable name prefixes the registry seeds and the --extra
 *  add accept: the shipped script families (rofi_, hc_). Registry
 *  inclusions beyond these land in the user-inclusions group. */
const PREFIXES = ["rofi_", "hc_"];

/** The dunstify replace id: every level REPLACES the help notification
 *  instead of stacking a pile of them. */
const NOTIFY_ID = "47110";

/** shell-quote for the waiter script (single-quote wrapping). */
function shQuote(s: string): string {
    return `'${s.replaceAll("'", "'\\''")}'`;
}

/** The herbctl binary as callable from the detached waiter script. */
function selfCmd(): string {
    return Bun.which("herbctl") ?? process.execPath;
}

/** markup-escape for dunst bodies (the shared convention). */
function escapeMarkup(s: string): string {
    return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
}

/** The HELP-TERMINAL notification (the Ctrl-Shift-Return spawn): the
 *  level's FULL help surface — the only notification the traversal
 *  spawns — with the default action MAXIMIZING the help window: the
 *  pid→wid lookup over the attr tree, then jumpto (focus + bring) and
 *  the fullscreen toggle. Detached: the waiter outlives the palette.
 *  Fail-soft: no dunstify/sh — the menu is the interface anyway. */
function notifyHelpTerminal(line: string, helpSummary: string, pid: number): void {
    const script = [
        `act=$(dunstify -a herbctl -r ${NOTIFY_ID} -u low -t 0`
        + ` -A 'default,Maximize' ${shQuote(line)} ${shQuote(escapeMarkup(helpSummary))})`,
        `[ "$act" = default ] || exit 0`,
        // the pid→wid lookup (the attr-tree children), then the
        // maximize: jumpto focuses and brings the window, the
        // fullscreen toggle fills the monitor
        `for w in $(herbstclient attr clients. 2>/dev/null`
        + ` | grep -oE '^  0x[0-9a-f]+' | tr -d ' .'); do`,
        `    [ "$(herbstclient attr clients.$w.pid 2>/dev/null)" = "${pid}" ] || continue`,
        `    herbstclient jumpto "$w" && herbstclient fullscreen toggle`,
        `    break`,
        `done`,
    ].join("\n");
    try {
        spawnDetached("sh", ["-c", script]);
    } catch {
        // no dunstify/sh — the menu is the interface anyway
    }
}

/** The BACKSPACE-CHOMP surface: instead of the command's help text, a
 *  short concrete summary — the current command as the title, the
 *  completion count (with the --switch count when nonzero) as the
 *  body, and the ctrlshift-return hint. Fail-soft like every
 *  notification. */
function notifyChomp(line: string, completions: string[]): void {
    if (completions.length === 0) return;
    const switches = completions.filter((c) => c.startsWith("--")).length;
    const ofWhich = switches > 0 ? ` of which ${switches} --switch` : "";
    const body = escapeMarkup(
        `${completions.length} completions${ofWhich}`
        + `; press ctrlshift-return to view the help terminal`,
    );
    try {
        spawnDetached("dunstify", [
            "-a", "herbctl", "-r", NOTIFY_ID, "-u", "low", "-t", "0",
            line, body,
        ]);
    } catch {
        // no dunstify — the menu is the interface anyway
    }
}

/** The tile REPOSITION: the tiled help terminal is repositioned by
 *  the tile machine once its client attaches (the pid→wid poll — the
 *  bindOnAttach shape). Fire-and-forget; fail-soft on a miss. */
function tileOnAttach(alive: () => boolean, pid: number): void {
    void (async () => {
        for (let i = 0; i < 30; i += 1) {
            if (!alive()) return;
            await new Promise((r) => setTimeout(r, 150));
            if (!alive()) return;
            for (const w of await listClients()) {
                if ((await attrValue<number>(`clients.${w}.pid`)) === pid) {
                    await tile(w);
                    return;
                }
            }
        }
    })();
}

/** SUBMIT a completed palette line, detached — but not blindly: the
 *  waiter captures the exit status, and a FAILURE (rc != 0 — a bare
 *  verbs-chain missing its required mode, an unknown flag…) raises a
 *  CRITICAL dunst notification carrying the command's help surface
 *  (the registry summary) with the same help ACTION. The line runs
 *  unquoted shell text by design (it may embed shell words). */
function submitLine(line: string, helpSummary: string): void {
    const view = `${line} --help --format toon 2>&1 | ${pagerCmd()}`;
    // The failure surface: the failing line, the error excerpt
    // (capped), then the help summary — all assembled shell-side
    // (the exit status exists only there).
    const script = [
        `err=$(${line} 2>&1); rc=$?`,
        `[ $rc -eq 0 ] && exit 0`,
        // the excerpt goes into a MARKUP-parsed dunst body — escape it
        // shell-side (a raw stderr excerpt with <angle|brackets> used
        // to make dunst drop the whole body with a parse warning)
        `excerpt=$(printf '%s' "$err" | head -c 500 | sed -e 's/&/\\&amp;/g' -e 's/</\\&lt;/g' -e 's/>/\\&gt;/g')`,
        `body=$(printf 'exit %s — %s\\n\\n%s' "$rc" "$excerpt" ${
            shQuote(escapeMarkup(helpSummary))
        })`,
        `act=$(dunstify -a herbctl -r ${NOTIFY_ID} -u critical -t 0`
        + ` -A 'help,help' ${shQuote(line)} "$body")`,
        `[ "$act" = help ] && exec ${selfCmd()} terminal --floating`
        + ` --full-height ${shQuote(view)}`,
    ].join("\n");
    try {
        spawnDetached("sh", ["-c", script]);
    } catch {
        // no dunstify/sh — the menu is the interface anyway
    }
}

/** The Tab resolution rule: Tab on a completion RESOLVES TO RUNNING
 *  (submit) rather than looping the token into the rofi filter, when
 *  the command is already complete:
 *   - a NON-FLAG token at the VERB level (args.length > 0) is a mode
 *     token — the deeper level only offers flags, so submitting is
 *     the only meaningful resolution;
 *   - otherwise the old tail rule: the token already appears among
 *     the next level's completions (a re-offered flag).
 *  At the ROOT level (args.length === 0) Tab on a verb DESCENDS —
 *  that is the completion palette's drill, never a submit. Pure, so
 *  the palette loop stays thin and the rule is testable. */
export function tabShouldSubmit(
    selection: string,
    argsLen: number,
    current: string[],
    next: string[],
): boolean {
    if (selection === "") return false;
    if (argsLen > 0 && !selection.startsWith("--")
        && current.includes(selection)) {
        return true;
    }
    return tabTailComplete(selection, next);
}

/** PURE: the Tab decision on a level with NO completions — a REQUIRED
 *  tail means the verb needs an argument (open the help); no tail
 *  declared means the verb takes nothing (execute). String-level,
 *  tested. */
export function tabOnEmptyDecision(
    tail?: { required?: boolean },
): "help" | "execute" {
    return tail?.required ? "help" : "execute";
}

/** The Tab tail short-circuit: when the token just Tab-completed
 *  ALREADY appears among the NEXT level's completions, the command is
 *  tail-complete — descending would re-offer the same verb (the
 *  collapsed verbs' usage enum re-appears at every level) and allow
 *  doubled tails like `float focus focus`. Tab resolves to RUNNING
 *  the line instead. Pure, so the palette loop stays thin and the
 *  rule is testable. */
export function tabTailComplete(tail: string, nextCompletions: string[]): boolean {
    return tail !== "" && nextCompletions.includes(tail);
}

/** The WM-command REGISTRY: ~/.config/herbstluftwm/aliases.list — the
 *  ONE source of truth for the `herbctl open` palette. Rows:
 *
 *    name command args...     an ALIAS — listed, launched as the map
 *    name                     an EXECUTABLE inclusion — the deployed
 *                             script/binary lists under its own name
 *    !name                    an EXCLUSION — the deployed executable is
 *                             hidden from the listing (the file stays)
 *    (# lines, blanks)        skipped
 *
 *  The naming rule: lowercase identifiers, snake-or-kebab (`_` included
 *  — the hc_* rows would never survive a kebab-only test), never a
 *  trailing dash. An hc_* prefixed inclusion
 *  lands IN the utilities group (shipped by the project or not); any
 *  other identifier lands in the user-inclusions group at the tail —
 *  the PREFIX CHOICE is where the registration lives in the list.
 *
 *  No registry file: the palette initialises to just `herbctl`.
 *  Launching resolves by head: an alias maps to its command line
 *  (never a PATH lookup), an included executable launches as named.
 *  Fail-soft: a missing file is an empty registry. */
const REGISTRY_NAME = /^[a-z][a-z0-9_-]*$/;

export interface RegistryInclusion {
    readonly name: string;
    /** the mapped command line (undefined: launch the executable) */
    readonly command?: string;
}

export function loadRegistry(): {
    inclusions: readonly RegistryInclusion[];
    excluded: ReadonlySet<string>;
} {
    const path = `${process.env.HOME ?? ""}/.config/herbstluftwm/aliases.list`;
    const inclusions: RegistryInclusion[] = [];
    const excluded = new Set<string>();
    try {
        for (const raw of readFileSync(path, "utf8").split("\n")) {
            const line = raw.trim().replace(/^alias\s+/, "");
            if (line === "" || line.startsWith("#")) continue;
            const excl = line.startsWith("!");
            const body = excl ? line.slice(1).trim() : line;
            const cut = body.indexOf("=");
            const sep = cut > 0
                ? [body.slice(0, cut), body.slice(cut + 1).trim()]
                : body.split(/\s+/);
            const name = sep[0]!;
            const cmd = sep.slice(1).join(" ").trim();
            if (!REGISTRY_NAME.test(name)) {
                continue; // not a registry line (fail-soft skip)
            }
            if (excl) {
                excluded.add(name);
            } else {
                inclusions.push(cmd === "" ? { name } : { name, command: cmd });
            }
        }
    } catch {
        // no registry: the palette initialises to just `herbctl`
    }
    return { inclusions, excluded };
}

/** the ALIAS map (the launch layer's view: name → command line). */
export function loadAliases(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const { name, command } of loadRegistry().inclusions) {
        if (command !== undefined) out[name] = command;
    }
    return out;
}

/** One registry pass (the command palette's enumeration — the registry
 *  is the ONE source of truth): herbctl pinned; the hc_* utilities
 *  group (shipped by the project or registry-included — one category);
 *  the rofi_* group; the user inclusions at the tail. Excluded names
 *  never list; a bare executable inclusion that no longer resolves is
 *  skipped (fail-soft honest list). The --extra prefixes (-p) JOIN the
 *  hc_ family: a registry inclusion carrying one of them lands in the
 *  utilities group too (the flag was dead — accepted, never consulted
 *  — until the palette listing consumed it). */
function listCommands(extraPrefixes: string[] = []): string[] {
    const { inclusions, excluded } = loadRegistry();
    const families = [...PREFIXES, ...extraPrefixes.map((p) => p.trim()).filter(Boolean)];
    const matched = (name: string): boolean =>
        families.some((f) => name.startsWith(f));
    const utilities: string[] = [];
    const rofi: string[] = [];
    const user: string[] = [];
    for (const { name, command } of inclusions) {
        if (excluded.has(name)) continue;
        if (command === undefined && Bun.which(name) === null) continue;
        if (name.startsWith("hc_")) utilities.push(name);
        else if (matched(name)) utilities.push(name);
        else if (name.startsWith("rofi_")) rofi.push(name);
        else user.push(name);
    }
    const pinned = Bun.which("herbctl") ? ["herbctl"] : [];
    return [
        ...pinned,
        ...utilities.sort(),
        ...rofi.sort(),
        ...user.sort(),
    ];
}

/** Expand an alias-headed palette line to its command: the head token
 *  that names a registry alias is swapped for the alias's command, the
 *  rest of the line rides along. Unknown heads come back unchanged. */
function expandAliases(line: string): string {
    const m = line.match(/^(\S+)\s*([\s\S]*)$/);
    if (!m) return line;
    const cmd = loadAliases()[m[1]!];
    if (cmd === undefined) return line;
    return m[2] === "" ? cmd : `${cmd} ${m[2]}`;
}

// acquireLock PURGED (the ensureLocked migration): the palette guard
// lives in lib/lock.ts — ensureLocked is the only lock entry.

/** The command-palette loop (bare `herbctl open`). The --extra
 *  prefixes (-p) ride into the listing (the utilities family). */
async function commandPalette(extraPrefixes: string[] = []): Promise<void> {
    const { rc, selection } = await rofiMenu({
        prompt: "command",
        entries: listCommands(extraPrefixes),
    });
    if (selection === "") return; // Escape: nothing runs
    // an alias-headed selection expands to its command FIRST (the
    // branches below then treat it like any shell line)
    const line = expandAliases(selection);
    switch (rc) {
        case 12:
        case 13: // Tab / Ctrl-Return: herbctl drops into the completion
            // palette (its verbs/directions are completable); any OTHER
            // entry opens its --help in a FOCUSED floating window — the
            // user reads the parameters and dismisses (the previous
            // behavior descended into an empty completion menu: lost).
            if (line === "herbctl") {
                await runPalette([line]);
                return;
            }
            await runInTerminal(`${line} --help --format toon 2>&1 | ${
                pagerCmd()
            }`);
            return;
        case 10: // Shift-Return: run in the floated terminal — PREFILLED:
            // the terminal runs the login shell and the line lands in
            // its INPUT (trailed by one space — edited, never
            // executed); the checks degrade to the plain run shape
            // when the prefill is impossible (see runInTerminal)
            await runInTerminal(line, { preset: "prefill" });
            return;
        case 11: // Ctrl-Shift-Return: same, with --help appended
            await runInTerminal(`${line} --help`);
            return;
        case 0: { // Return: LAUNCH — silently, detached, immediately.
            // The ONLY drill-down is the pinned herbctl head (whose
            // verbs/directions are completable): the first Return
            // drops into the verb list. Everything else — plain
            // scripts like hc_config-save, ALIASES — launches right
            // here: probing a script's "help" would EXECUTE it, and
            // the drill-down never converges on execution output.
            if (line === "herbctl") {
                await runPalette([line]);
                return;
            }
            if (line !== selection) {
                // an ALIAS: the mapped command line runs as-is — never
                // a PATH lookup (an alias may target off-PATH text)
                spawnDetached("sh", ["-c", line]);
                return;
            }
            // a selection that is not on PATH cannot run — the dunst
            // callout says so (a detached `sh -c` failure is silent
            // and the user would never know)
            if (Bun.which(selection) === null) {
                spawnDetached("dunstify", ["-a", "opencode-orchestrator", "orchestrator",
                    `herbctl open --wid: unsupported usage (stage 2: recorded step)`]);
                return;
            }
            spawnDetached("sh", ["-c", selection]);
            return;
        }
        default: // other customs: run silently, detached
            if (line !== selection || Bun.which(selection) !== null) {
                spawnDetached("sh", ["-c", line]);
            } else {
                spawnDetached("dunstify", ["-a", "opencode-orchestrator", "orchestrator",
                    `herbctl open --wid: unsupported usage (stage 2: recorded step)`]);
            }
            return;
    }
}

export default defineCommand({
    name: "open" as never,
    description: "the rofi WM command selector (the dynamic palette)",
    options: {
        extra: option(z.array(z.string()).default([]), {
            description: "command palette: extra name prefixes (repeatable)",
            short: "p",
            repeatable: true,
        }),
        with: option(z.boolean().default(false), {
            description:
                "the WORD machine: the whole positional argument pre-fills the"
                + " rofi entry (the last word the editable tail, no trailing"
                + " space); ctrl-backspace pops a word word-by-word — the"
                + " root cut lands on the bare command palette",
            short: "W",
            argumentKind: "flag",
        }),
        wid: option(z.string().optional(), {
            description:
                "the WID FILTER (open --wid 0x…): the palette lists only the"
                + " verbs that accept --wid (the unsupported-flag exclusion);"
                + " the wid embeds into the composed lines",
            short: "w",
        }),
        terminal: option(z.boolean().default(false), {
            description:
                "the HOISTED string session: a new floating, urgent,"
                + " auto-focused terminal at DEFAULT size (never resized to"
                + " frame/root), hosting a resumable tmux/screen session with"
                + " the strings TYPED into its input line (through the"
                + " multiplexer — no key-event simulation); the WM locked"
                + " before the spawn and a second lock before the text",
            short: "t",
            argumentKind: "flag",
        }),
    },
    // the executor tensor — the whole flow after the binding (the bare
    // command palette, the completion-palette loop) is the machine,
    // verbatim; the runner only runs it
    handler: async ({ positional, flags }) => {
        await execute({
            verb: "open",
            subject: positional[0],
            subjects: {
                command: positional[0],
                extra: flags.extra?.join(" "),
            },
            switches: {
                with: flags.with === true,
                terminal: flags.terminal === true,
            },
            flags: {
                wid: flags.wid,
                with: flags.with,
                terminal: flags.terminal,
            },
            positional,
            machine: async (ctx) => {
                // THE UNWRAPS (the only access route): the flags and the
                // positionals come from the RUNNER's tensor — no raw
                // bunli parses, no .length checks in the branches.
                const wid = typeof ctx.flag!("wid") === "string"
                    ? (ctx.flag!("wid") as string)
                    : undefined;
                const withWord = ctx.flag!("with") === true;
                const terminal = ctx.flag!("terminal") === true;
                const head = ctx.positional!(0);
                const refused = (): number => 0; // the branch's refusal arm

                // THE WID FILTER (open --wid 0x…): the palette
                // pre-emplaced at the herbctl root, the verb list
                // narrowed to the wid-capable verbs, the wid embedded
                // into the composed lines (the --wid flag's exclusion
                // rules live in runPalette's descend).
                if (wid !== undefined && wid !== "") {
                    if (!/^0x[0-9a-f]+$/i.test(wid)) {
                        console.error(JSON.stringify({
                            ok: false,
                            error: {
                                kind: "validation",
                                tag: "BunliValidationError",
                                message: `open --wid expects a 0x… winid, received '${wid}'`,
                                command: "open",
                                option: "wid",
                            },
                        }));
                        process.exitCode = 2;
                        return 2;
                    }
                    await ensureLocked(
                        () => runPalette(["herbctl"], { widFilter: wid }),
                        refused,
                    );
                    return 0;
                }
                // THE PRE-EMPLACED PALETTE (open herbctl): the bare
                // palette drill-down with the COMPOSED LINE already at
                // the herbctl root (the Control intent: the palette's
                // verbs list ready to act on the caller's context).
                if (head === "herbctl" && !withWord && !terminal) {
                    await ensureLocked(() => runPalette(["herbctl"]), refused);
                    return 0;
                }
                // Bare: the command palette (the DEFAULT — the rofi
                // WM-command selector; single-instance guarded). -t with
                // no strings still takes the seeded-session branch
                // below (the never-palette rule).
                if (head === undefined && !terminal) {
                    await ensureLocked(
                        () => commandPalette(typeof ctx.flag!("extra") === "string"
                            ? [ctx.flag!("extra") as string]
                            : []),
                        refused,
                    );
                    return 0;
                }
                // The WORD machine (-W / --with): the whole positional
                // argument — ALL parameters joined — is the rofi entry
                // (the final word the editable tail, NO trailing
                // space); ctrl-backspace pops a word word-by-word, the
                // completions returning at the trimmed line, until the
                // root cut opens the bare command palette. (The
                // 4b11bf9 handler reroute dropped this branch — every
                // Mod-index press degraded to the bare palette.)
                if (withWord) {
                    // The WORD machine: every parameter splits into
                    // words; a parameter ENDING in whitespace adds the
                    // EMPTY tail marker — the prefill reads the space
                    // (the next word types fresh on it, "find ").
                    const words = positional.flatMap((p) =>
                        p.split(/\s+/).filter(Boolean)
                            .concat(/\s$/.test(p) ? [""] : [])
                    );
                    await runPalette(words, {
                        noTrailingSpace: true,
                        bareOnRootChomp: true,
                    });
                    return 0;
                }
                // The HOISTED string session (--terminal/-t): a new
                // floating, urgent, auto-focused terminal at the DEFAULT
                // size (never resized to frame/root), running a resumable
                // tmux/screen session with the strings TYPED into its
                // input line through the MULTIPLEXER (no key-event
                // simulation) — the WM locked before the spawn, a second
                // lock before the text lands, unlocked twice after.
                if (head !== undefined) {
                    const text = positional.slice(1).length > 0
                        ? positional.join(" ")
                        : (head ?? "");
                    await runInTerminal(text, { preset: "prefill" });
                    return 0;
                }
                // -t with no strings: a bare seeded session (nothing typed)
                await runInTerminal("", { preset: "prefill" });
                return 0;
            },
        });
    },
});

/**
 * The palette loop behind `herbctl open`, shared with `herbctl
 * command` (its Tab delegates single-command completion here). The
 * initial args are the command and whatever was typed ahead of the
 * first menu.
 */
/** Descend hard cap: each level appends one token, so a stuck
 *  selection loop can never grow args without bound (and re-enter a
 *  side-effectful command) — the menu just stops descending. */
const MAX_DESCEND = 8;

/** Resolve when the process exits (poll the pid liveness — the
 *  detached terminal is reaped by the runtime's SIGCHLD handler).
 *  Capped: a stuck terminal releases the menu after an hour. */
function waitForExit(pid: number): Promise<void> {
    return new Promise((resolve) => {
        let waited = 0;
        const timer = setInterval(() => {
            try {
                process.kill(pid, 0);
            } catch {
                clearInterval(timer);
                resolve();
                return;
            }
            waited += 200;
            if (waited >= 3_600_000) { // the fail-open cap
                clearInterval(timer);
                resolve();
            }
        }, 200);
    });
}


/** the verb-level completion surface WITH the live objects: wherever
 *  a tag or a window is expected (VERB_OBJECTS), the position collects
 *  them via herbstutil and lists them alongside the static tokens and
 *  flags. A value-flag's position offers ONLY its objects (the flag
 *  consumed the level). */
async function verbCompletions(verbName: string, args: string[]): Promise<{ list: string[]; objects: ObjectCandidate[] }> {
    const v = getVerb(verbName);
    if (v === null) return { list: [], objects: [] };
    const facts = VERB_OBJECTS[verbName];
    if (args.length === 0) {
        const statics = [...v.tokens, ...v.flags];
        const kind = facts?.verb ?? facts?.tail;
        if (kind === undefined) return { list: statics, objects: [] };
        const objects = await collectObjects(kind);
        return { list: [...statics, ...objects.map((o) => o.text)], objects };
    }
    // deeper: the LAST arg being a value-flag puts the palette at its
    // value position — the objects only (the flags are not the value)
    const last = args[args.length - 1] ?? "";
    const flagKind = last.startsWith("--") ? facts?.flags?.[last] : undefined;
    if (flagKind !== undefined) {
        const objects = await collectObjects(flagKind);
        return { list: objects.map((o) => o.text), objects };
    }
    if (args.length > 0 && args.length - 1 === 0 && facts?.tail !== undefined) {
        // the tail's value position (verb + the tail token consumed)
        const objects = await collectObjects(facts.tail);
        return { list: objects.map((o) => o.text), objects };
    }
    return { list: v.flags, objects: [] };
}

export interface ObjectCandidate {
    /** the display line (and the submitted token when there is no
     *  direct action) */
    text: string;
    /** a window: the palette jumps to it DIRECTLY on selection and on
     *  the scroll-preview (no selector round-trip) */
    wid?: string;
}

async function collectObjects(kind: ObjectKind): Promise<ObjectCandidate[]> {
    if (kind === "tags") return (await listTags()).map((t) => ({ text: t }));
    if (kind === "clients") return (await listClients()).map((w) => ({ text: w }));
    // the find needle: the CLIENTS first (the allEntries order —
    // tag-sorted, the minimized ones marked in their entry text), then
    // the TAGS. The full entry line needles rofi's own matching back
    // to that window.
    const entries = await allEntries();
    const tags = await listTags();
    // the texts are UNIQUE (the dedup convention: duplicate rendered
    // strings get the disambiguating suffix — the window's wid, the
    // tag's "(tag)"): two windows with the same title got the same
    // rendered string and stuck the scroll/selection on the first match
    const seen = new Map<string, number>();
    const uniq = (t: string, suffix?: string): string => {
        const n = seen.get(t) ?? 0;
        seen.set(t, n + 1);
        return n === 0 ? t : `${t} (${suffix ?? "tag"})`;
    };
    return [
        ...entries.map((e) => ({ text: uniq(entryText(e), e.wid), wid: e.wid })),
        ...tags.map((t) => ({ text: uniq(t) })),
    ];
}

export async function runPalette(
    initial: string[],
    opts: {
        /** the prefill filter WITHOUT the trailing space: the last
         *  word stays the editable tail (the -W word machine) */
        noTrailingSpace?: boolean;
        /** the chomp cutting through the ROOT word re-opens the bare
         *  command palette (the -W word machine ends at `herbctl
         *  open`) — instead of the plain palette exit */
        bareOnRootChomp?: boolean;
        /** the WID FILTER (open --wid 0x…): the verb list narrows to
         *  the wid-capable verbs, the wid embeds after the verb, and
         *  a non-capable verb selection is an ERROR (the unsupported
         *  flag exclusion). */
        widFilter?: string;
    } = {},
): Promise<void> {
    const [head, ...rest] = initial;
    if (!head) return; // nothing to complete
    // EVERY entry in this palette is the herbctl surface: the root
    // (head === "herbctl") completes the verb list; a verb head
    // completes that verb's tokens + flags.
    // isRoot is MUTABLE: the BackSpace ascend promotes a verb-head
    // level to the root (the head token chomped off)
    let isRoot = head === "herbctl";    let args = isRoot ? rest : rest;
    const linePrefix = (): string[] =>
        isRoot ? ["herbctl", ...args] : ["herbctl", head, ...args];
    const verbFor = (): VerbCompletions | null =>
        isRoot ? getVerb(args[0] ?? "") : getVerb(head);
    // The Shift-Return pager help-terminals, tracked by pid: when the
    // rofi session ends they are closed and the help notification
    // dismissed — nothing outlives the palette.
    const pagerPids: number[] = [];
    let showChompSummary = false;
    // the FREE-FORM state: the blunder row reopens the level with NO
    // completions — nothing can intercept the typed line, Return
    // delivers it verbatim; Ctrl+BackSpace backs out
    let freeForm = false;
    // the WORD machine's prefill: the INITIAL entry carries NO trailing
    // space (the final word the editable tail); once a chomp unwraps a
    // tail argument the line re-prefills WITH it — the next argument
    // can simply be re-typed on the trailing space
    let trimmedPrefill = opts.noTrailingSpace === true;
    // the fire-and-forget helpers (the tile reposition) poll the WM —
    // they stop the moment the palette ends (a straggler poll must
    // never fire herbstclient calls into another session)
    let paletteAlive = true;
    const summaryFor = (a: string[]): string => {
        const v = isRoot ? getVerb(a[0] ?? "") : getVerb(head);
        if (v === null) return "";
        const modes = v.tokens.length > 0 ? `\nmodes: ${v.tokens.join(" ")}` : "";
        const flags = v.flags.length > 0 ? `\nflags: ${v.flags.join(" ")}` : "";
        return `${v.description}${modes}${flags}`;
    };
    try {
        while (args.length <= MAX_DESCEND) {
            // EVERY level shows the level's completion surface as a
            // dunst notification (replace-id'd) — from the in-process
            // registry (lib/completions), no subprocess, no scraping.
            // the completions: the ROOT level lists the verbs; a
            // DESCENDED verb level (root + the verb token consumed)
            // uses the verb's OWN surface — tokens, flags AND the
            // object candidates (the Tab descend used to fall back to
            // the static list, losing the objects)
            let completions: string[];
            let objects: ObjectCandidate[];
            // the WID FILTER: at the root the verb list narrows to the
            // wid-capable verbs only (the --wid flag's exclusion rule)
            const widFiltered = isRoot && args.length === 0 && opts.widFilter !== undefined;
            if (isRoot && args.length === 0) {
                const verbList = getCandidates(args, "");
                completions = widFiltered ? verbList.filter((v) => widCapable(v)) : verbList;
                objects = [];
            } else {
                const verbName = isRoot ? args[0] ?? "" : head;
                const verbArgs = isRoot ? args.slice(1) : args;
                if (isRoot && getVerb(verbName) === null) {
                    completions = getCandidates(args, "");
                    objects = [];
                } else {
                    const r = await verbCompletions(verbName, verbArgs);
                    completions = r.list;
                    objects = r.objects;
                }
            }
            // the verb declares a tail parameter → the BLANK first
            // entry is offered: Tab/Enter on it accepts the line
            // AS-IS (the verb's blank semantics resolve it — e.g.
            // `remove` closes the focused tag)
            const verbSurface = getVerb(isRoot ? args[0] ?? "" : head);
            const blankEntry = verbSurface?.tail !== undefined
                ? "(leave empty)"
                : undefined;
            // the PREFIX-EMBEDDED rendering: every selectable row
            // carries the ENTIRE typed command prefix, and the menu
            // opens pre-filled with that prefix — the prefix can never
            // hide an option (a row survives a filter it contains);
            // only the typed continuation refines. The accept-side
            // strip recovers the token from a row the palette itself
            // built — the display text is never an operand (the
            // index-guided tuple's metadata is).
            const prefix = linePrefix().join(" ");
            // the EMBED: with the trailing-space marker the prefix
            // ALREADY ends in a space — the token joins directly (no
            // doubled space in the rows)
            const embed = (tokenText: string): string =>
                prefix.endsWith(" ") ? `${prefix}${tokenText}` : `${prefix} ${tokenText}`;
            // the accept-side strip: a TYPED line is the prefix plus
            // (optionally separated) continuation — strip the prefix
            // and ANY leading separator whitespace, so a trailing-
            // space marker prefix (its last word already ends the
            // prefix) yields its token, never the whole typed line.
            // The EDITABLE TAIL: the -w prefill's last word is meant to
            // be REPLACED (the Mod-index digit -> the typed title); a
            // typed line that diverges from the LAST prefix word strips
            // back to the head — the remainder is the replacement, and
            // the TAIL ARG it replaces is dropped (never the whole line
            // as the quoted operand, never the stale word riding on:
            // `find 3 'herbctl find config'` -> the malformed tag).
            const strip = (row: string): { token: string; tailEdited: boolean } => {
                if (row === prefix) return { token: "", tailEdited: false };
                if (row.startsWith(prefix)) {
                    return {
                        token: row.slice(prefix.length).replace(/^\s+/, ""),
                        tailEdited: false,
                    };
                }
                // the tail fallback: the prefix's final WORD is replaced
                const head = prefix.endsWith(" ")
                    ? prefix
                    : prefix.slice(0, prefix.lastIndexOf(" ") + 1);
                if (head && row.startsWith(head)) {
                    return {
                        token: row.slice(head.length).replace(/^\s+/, ""),
                        tailEdited: true,
                    };
                }
                return { token: row, tailEdited: false };
            };
            // the rows: the blank entry (when declared) then the
            // level's tokens + object texts — EMBEDDED. rofiMenu is
            // fed the finished rows (no blankEntry prepend: the blank
            // is embedded like the rest). The BLUNDER row is LAST:
            // `> <command prefix>` — it carries the prefix tokens, so
            // the pre-filled filter matches it by construction, and it
            // stays reachable from the bottom of the list. In the
            // FREE-FORM state the menu carries NO rows at all.
            const blunderRow = `> ${prefix}`;
            const rowTokens: string[] = [];
            if (blankEntry !== undefined) rowTokens.push(blankEntry);
            rowTokens.push(...completions);
            const menuRows = freeForm ? [] : [...rowTokens.map(embed), blunderRow];
            // An EMPTY level never opens a menu: submitting the line
            // lets the verb's own declarative layer prompt for the
            // missing required tail (the resilient userQuery) or run
            // the parameterless verb — the lost state is impossible.
            if (!freeForm && !isRoot && completions.length === 0 && args.length > 0) {
                submitLine(linePrefix().join(" "), summaryFor(args));
                break;
            }
            // the traversal is SILENT: the per-level help-surface
            // notifications are gone — the only notifications are the
            // Ctrl-Shift-Return help-terminal spawn (the full surface
            // with the maximize action) and the BackSpace chomp's
            // short summary
            if (showChompSummary) {
                notifyChomp(prefix, completions);
                showChompSummary = false;
            }
            // the object level OPENS on the focused subject: the
            // focused client's candidate, else the focused TAG's —
            // the row index accounts for the blank offset and the
            // static tokens preceding the objects in the list
            let selectedRow: number | undefined;
            if (objects.length > 0) {
                const objectRowStart = (blankEntry !== undefined ? 1 : 0)
                    + (completions.length - objects.length);
                const focusedWid = await attrValue<string>("clients.focus.winid");
                const wi = focusedWid !== null
                    ? objects.findIndex((o) => o.wid === focusedWid) : -1;
                if (wi !== -1) selectedRow = objectRowStart + wi;
                else {
                    const focusedTag = await attrValue<string>("tags.focus.name");
                    const ti = focusedTag !== null
                        ? objects.findIndex((o) => o.wid === undefined && o.text === focusedTag)
                        : -1;
                    if (ti !== -1) selectedRow = objectRowStart + ti;
                }
            }
            // the scroll mode (Control+Up/Down preview-exits) engages
            // when the level holds direct-jump windows: the scroll
            // action registers at the FIRST menu, not after a Tab
            const hasJumpables = objects.some((o) => o.wid !== undefined);
            const { rc, selection } = await rofiMenu({
                prompt: ">",
                entries: menuRows,
                // the TRAILING SPACE: after emplacing a non-final
                // sub-argument the input line reads `herbctl find ` —
                // the user's continuation types directly after it (the
                // Ctrl/Alt+BackSpace word-chomp behaves correctly on it)
                filter: `${prefix}${trimmedPrefill ? "" : " "}`,
                selectedRow: freeForm ? undefined : selectedRow,
                scroll: !freeForm && hasJumpables ? "exit" : undefined,
                ascend: true,
            });
            if ((rc === 10 || rc === 11) && hasJumpables) {                // SCROLL: preview the neighbouring WINDOW (wraparound,
                // relative to the currently focused one) and reopen —
                // the reopened menu preselects the previewed window
                const focusedWid2 = await attrValue<string>("clients.focus.winid");
                let pidx = focusedWid2 !== null
                    ? objects.findIndex((o) => o.wid === focusedWid2) : -1;
                if (pidx === -1) pidx = selectedRow ?? 0;
                pidx = (pidx + (rc === 10 ? -1 : 1) + objects.length) % objects.length;
                const neighbour = objects[pidx];
                if (neighbour?.wid !== undefined) await hc("jumpto", neighbour.wid);
                continue;
            }
            if (rc === ASCENDED) {
                // in the FREE-FORM state the chomp BACKS OUT: the
                // completions return at the same level (no word is
                // removed — the field keeps what the user typed)
                if (freeForm) {
                    freeForm = false;
                    continue;
                }
                if (args.length > 0) args.pop();
                else if (!isRoot) isRoot = true;
                else if (opts.bareOnRootChomp) {
                    // the WORD machine cut through the root: the bare
                    // command palette is the next step down
                    await commandPalette();
                    return;
                } else break; // the root: nothing less specific inside the palette
                // EVERY cut re-prefills WITH the trailing space — the
                // next argument re-types on it (word or empty tail
                // marker alike; the initial -w no-space shape belongs
                // to the untouched entry only)
                trimmedPrefill = false;
                showChompSummary = true;
                continue;
            }
            // Escape (rc 1) and spawn failures leave; Return and the
            // Tab family on the pre-filled line RUN it (a verb level
            // with an empty selection used to break BEFORE the rc
            // checks — the pre-filled palette silently did nothing)
            // the accept-side strip: the palette built every row, so
            // the selection (an embedded row, or the pre-filled typed
            // filter on a no-match accept) yields its TOKEN — the
            // display text is never an operand; a typed continuation
            // arrives carrying the prefix and strips back to what the
            // user typed beyond it.
            const { token, tailEdited } = strip(selection);
            // the replacement: an edited tail REPLACES the last arg —
            // the stale prefill word (the index digit) must not ride on
            if (tailEdited && args.length > 0) args.pop();
            if (token === "" && rc !== SUBMITTED && rc !== CUSTOM_1
                && rc !== DESCEND && rc !== DESCEND_ALT
                && rc !== HELP_TERMINAL && rc !== HELP_TERMINAL_SCROLL) break;
            const blankPicked = blankEntry !== undefined && token === blankEntry;
            const line = linePrefix().join(" ");
            // the text map is THIS reopen's rendering (the TUIs mutate
            // their titles with the focus state) — rebuilt per iteration
            const byText = new Map(objects.map((o) => [o.text, o]));
            const picked = token === "" ? undefined : byText.get(token);
            // the BLUNDER row: Return or Tab on it REOPENS this command
            // prefix with NO completions piped in — the free-form entry
            // state: nothing can intercept the typed line, Return
            // delivers it verbatim (the strip turns it into the
            // operand). Ctrl+BackSpace backs out (the completions
            // return); Ctrl-Shift-Return keeps the uniform help-terminal
            // rule (it falls through below).
            if (token === blunderRow) {
                if (rc === SUBMITTED || rc === DESCEND || rc === DESCEND_ALT) {
                    freeForm = true;
                    continue;
                }
            }
            const resolveObject = async (): Promise<void> => {
                // the RESOLUTION ELEMENT: a target-subject object value
                // (a tag or a window entry — not a flag, not a partial
                // match) RESOLVES directly. A WINDOW candidate jumps to
                // the window (no selector round-trip); a tag submits
                // the line (the verb's own semantics focus it). The
                // selection is shell-quoted (an entry line's `|` used
                // to pipe the command through the shell).
                if (picked?.wid !== undefined) {
                    await hc("jumpto", picked.wid);
                    return;
                }
                submitLine(`${line} ${shQuote(token)}`, summaryFor(args));
            };
            if (rc === 10) {
                // Shift-Return: the full help of the highlighted entry
                // in the help-terminal — NON-consuming, FOCUSED, the
                // same shape as Tab's help (runInTerminal: floating,
                // full frame height). The menu re-opens only AFTER the
                // terminal closes — rofi respawning immediately would
                // land on top of the pager and obscure it.
                const pid = await runInTerminal(
                    `${line} --help --format toon 2>&1 | ${pagerCmd()}`,
                );
                if (pid !== null) {
                    pagerPids.push(pid);
                    await waitForExit(pid);
                }
                continue;
            }
            if (rc === HELP_TERMINAL || rc === HELP_TERMINAL_SCROLL) {
                // Ctrl-Shift-Return: the HELP TERMINAL — spawned in
                // TILING mode, then repositioned by the tile machine
                // once the client attaches. The level's help
                // notification spawns ONLY here (the traversal itself
                // is silent), and its default action maximizes the
                // help window. Non-consuming: the menu reopens at
                // once — the notification's action raises the
                // terminal later. Tracked: nothing outlives the palette.
                const pid = await launchTerminal({
                    command: `${line} --help --format toon 2>&1 | ${pagerCmd()}`,
                    floating: false,
                });
                if (pid !== null) {
                    pagerPids.push(pid);
                    tileOnAttach(() => paletteAlive, pid);
                    notifyHelpTerminal(line, summaryFor(args), pid);
                }
                continue;
            }
            if (rc === 12 || rc === 13) {
                // Tab / Ctrl-Return: descend — UNLESS the level is
                // EMPTY (handled above at the next iteration's gate) or
                // the command is already complete (the tabShouldSubmit
                // rules): then the line RUNS.
                if (blankPicked) {
                    submitLine(linePrefix().join(" "), summaryFor(args));
                    break;
                }
                // the RESOLUTION ELEMENT: a target-subject object
                // value (a tag or a window entry — not a flag, not a
                // partial match) resolves directly: a window jumps, a
                // tag submits the line
                if (picked !== undefined) {
                    await resolveObject();
                    break;
                }
                const next = [...args, token].filter(Boolean);
                const nextVerb = isRoot ? next[0] ?? "" : head;
                const nextArgs = isRoot ? next.slice(1) : next;
                // the WID FILTER exclusion: a verb that cannot take
                // --wid is an ERROR (the flag's unsupported-verb rule)
                if (isRoot && opts.widFilter !== undefined && getVerb(nextVerb) !== null && !widCapable(nextVerb)) {
                spawnDetached("dunstify", ["-a", "opencode-orchestrator", "orchestrator",
                    `herbctl open --wid: unsupported usage (stage 2: recorded step)`]);
                    continue; // the palette reopens at the same level
                }
                // the wid embeds right after the verb (the scoped line)
                if (isRoot && opts.widFilter !== undefined && getVerb(nextVerb) !== null
                    && nextVerb === token && widCapable(nextVerb) && next[1] !== "--wid") {
                    next.splice(1, 0, "--wid", opts.widFilter);
                }
                const nextCompletions = isRoot && getVerb(nextVerb) === null
                    ? getCandidates(next, "")
                    : (await verbCompletions(nextVerb, nextArgs)).list;
                if (token === "" && completions.length === 0
                    || tabShouldSubmit(token, args.length, completions, nextCompletions)) {
                    submitLine(linePrefix().join(" ") + (token ? ` ${token}` : ""),
                        summaryFor(next));
                    break;
                }
                args = next;
                freeForm = false; // the level changed — completions return
                continue;
            }
            // Return (rc 0): an OBJECT selection resolves directly
            // (window: jump; tag: the line); otherwise the line goes
            // out with the typed/selected token — or assembled when
            // the menu was empty.
            if (picked !== undefined) {
                await resolveObject();
                break;
            }
            const final = token === "" || blankPicked
                ? linePrefix()
                : [...linePrefix(), shQuote(token)];
            submitLine(final.join(" "), summaryFor(args));
            break;
        }
    } finally {
        paletteAlive = false;
        for (const pid of pagerPids) {
            try {
                process.kill(pid, "SIGTERM");
            } catch {
                // already gone
            }
        }
        spawnDetached("dunstctl", ["close", NOTIFY_ID]);
    }
}
