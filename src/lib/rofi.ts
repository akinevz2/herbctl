// src/lib/rofi.ts — the shared rofi dmenu layer (the palette
// machinery, made reusable for herbctl's interactive verbs: `find`
// and the argument prompts).
//
// The keymap is the palette convention (rofi 2.0 custom keys):
//   Return            rc 0   accept entry (or typed text)
//   Shift-Return      rc 10  kb-custom-1
//   Ctrl-Shift-Return rc 11  kb-custom-2  (the help terminal)
//   Tab               rc 12  kb-custom-3  (complete / descend)
//   Ctrl-Return       rc 13  kb-custom-4
//   Ctrl+BackSpace    rc 14  kb-custom-5  (the ascend — opt-in; plain
//                         BackSpace keeps the character delete)
//   Escape            rc 1   cancel (empty selection)
//
// The default keys occupying those slots (kb-accept-custom on
// Ctrl+Return, kb-element-next on Tab, …) are unbound first; arrows
// still move the selection. dmenu has NO inline completion: the
// "complete" action is the caller re-opening the menu with -filter.
//
// Theme: ~/.config/rofi/command.rasi (the historical palette look)
// when it exists, no theme otherwise — fail-soft, like everything
// here.

// ── the exit-code vocabulary (the state-flow directors) ─────────────
// The qualitative names for the raw codes every interactive verb
// branches on — name the state or the meaning, never the value.
export const SUBMITTED = 0; // Return: rofi replied with an entry or the typed line
export const CANCELLED = 1; // Escape — or rofi never spawned (the fail-soft catch)

// The two custom-key SLOTS. rofi takes the LAST registered binding per
// slot, so a slot's meaning is whichever mode registered it last:
export const CUSTOM_1 = 10;
export const CUSTOM_2 = 11;
// scroll mode (scroll: "exit") — the wheel EXITS the menu:
export const SCROLLED_UP = CUSTOM_1; // kb-custom-1 = ScrollUp
export const SCROLLED_DOWN = CUSTOM_2; // kb-custom-2 = ScrollDown
// palette mode (no scroll bindings) — the modifier keys:
export const HELP_REQUESTED = CUSTOM_1; // Shift+Return
export const HELP_TERMINAL = CUSTOM_2; // Ctrl+Shift+Return: the tiled help terminal
export const DESCEND = 12; // Tab (kb-custom-3)
export const DESCEND_ALT = 13; // Ctrl+Return (kb-custom-4)
export const CUSTOM_5 = 14;
// the BackSpace ASCEND (the palette's whole-subverb chomp — the less
// specific level reopens; plain BackSpace no longer deletes
// characters, the subverb editing doctrine):
export const ASCENDED = CUSTOM_5;
export const CUSTOM_6 = 15;
// the help terminal's slot in SCROLL mode (custom-1/2 are the wheel
// there) — the same meaning, another slot:
export const HELP_TERMINAL_SCROLL = CUSTOM_6;

// The empty reply: the cancel shape in production (CANCELLED); on
// SUBMITTED only the test mock produces it (real rofi replies with the
// typed line). The find selector's create rule reads BOTH shapes: the
// mock's blank carries the pre-filled filter as the intent, real
// rofi's typed line IS the intent.
export const BLANK = "";

/** Spawn env exactly like the dots scripts: DISPLAY defaults to
 *  localhost:0.0 (WSL2 + VcXsrv convention), WAYLAND_DISPLAY stripped
 *  (WSLg's socket makes dual-backend apps abort). */
export function spawnEnv(): Record<string, string> {
    const { WAYLAND_DISPLAY: _strip, ...rest } = process.env;
    return { ...rest, DISPLAY: process.env.DISPLAY || "localhost:0.0" };
}

import { existsSync, statSync } from "node:fs";

import { attrValue, listClients } from "./hc.js";
import { spawnDetached } from "./rule-spawn.js";

/** The palette theme path, when it is installed (null otherwise). */
export function rofiThemePath(): string | null {
    const path = `${process.env.HOME}/.config/rofi/command.rasi`;
    try {
        return existsSync(path) ? path : null;
    } catch {
        return null;
    }
}

/** The text-input capture theme (input.rasi — centered, inputbar only),
 *  when installed. Falls back to the palette theme. */
export function rofiInputThemePath(): string | null {
    const input = `${process.env.HOME}/.config/rofi/input.rasi`;
    if (existsSync(input)) return input;
    return rofiThemePath();
}

export interface RofiMenuOptions {
    prompt: string;
    entries: string[];
    /** Pre-filled filter text (the "completion" re-open). */
    filter?: string;
    /** Pre-selected row index (the scroll-preview re-open). */
    selectedRow?: number;
    /** Theme override (input.rasi for the single-argument query). */
    theme?: string;
    /** A BLANK first entry (the intuitive "accept as-is" row): the
     *  label is prepended to the list; the caller compares the
     *  selection against it and submits the line WITHOUT the token. */
    blankEntry?: string;
    /** Scroll handling: "exit" binds the wheel to the custom exits
     *  (kb-custom-1/2 = ScrollUp/ScrollDown, rc 10/11) and clears the
     *  default ml-* scroll navigation — the wheel leaves the menu with
     *  the HIGHLIGHTED row reported, and the caller owns the movement
     *  (the find switcher's focus-and-reopen loop). Default: the
     *  standard rofi scroll = move the selection. */
    scroll?: "exit";
    /** The ASCEND: kb-custom-5 = Ctrl+BackSpace exits the menu with
     *  rc 14 — the whole-subverb chomp (the palette reopens the less
     *  specific level). Plain BackSpace keeps its default character
     *  delete; the word-delete keeps Alt+BackSpace. Also arms the
     *  Ctrl+Tab blunder-row jump (kb-row-last — the selection jumps to
     *  the LAST row: the blunder row). */
    ascend?: boolean;
}

export interface RofiResult {
    /** rofi's exit code: 0 accept / 10-13 custom / 1 cancel. */
    rc: number;
    /** The accepted entry ("" on cancel). */
    selection: string;
}

/**
 * Open a rofi dmenu over `entries` and resolve with the result. Blocks
 * while the menu is open (rofi is a child process, exactly like
 * split-launch's launcher phase). Never throws: a missing rofi or a
 * spawn failure resolves { rc: 1, selection: "" } — the cancel shape.
 */
export async function rofiMenu(
    { prompt, entries, filter, selectedRow, scroll, ascend, theme: themeOverride, blankEntry }: RofiMenuOptions,
): Promise<RofiResult> {
    const theme = themeOverride ?? rofiThemePath();
    const menuRows = blankEntry ? [blankEntry, ...entries] : [...entries];
    const argv = [
        "rofi", "-dmenu", "-i", "-p", prompt,
        ...(theme ? ["-theme", theme] : []),
        "-no-show-icons",
        "-no-auto-select",
        "-matching", "regex",
        // A character that can never be typed: an empty string would
        // disable the option but make rofi log a parse error per start.
        "-matching-negate-char", "\u0001",
        ...(filter ? ["-filter", filter] : []),
        ...(selectedRow !== undefined
            ? ["-selected-row", String(selectedRow)]
            : []),
        ...(scroll === "exit"
            ? [
                // the WHEEL is the custom exit: rofi's nk_bindings
                // parses ScrollUp/ScrollDown as scroll-direction
                // events (type-agnostically — the kb- prefix is a
                // convention, not an enforcement). This is the
                // original stable pattern (rofi_tags 2026-09-04,
                // polyframes tags.ts): the wheel previews IMMEDIATELY.
                "-kb-custom-1", "ScrollUp",
                "-kb-custom-2", "ScrollDown",
                // The wheel must be the custom exit ONLY: the default
                // listview scroll would fire alongside it.
                "-ml-row-up", "",
                "-ml-row-down", "",
                // the help terminal keeps its key in scroll mode too:
                // Ctrl-Shift-Return lands on custom-6 (custom-1/2 are
                // the wheel here)
                "-kb-custom-6", "Control+Shift+Return",
            ]
            : []),
        "-kb-accept-alt", "",
        "-kb-accept-custom", "",
        "-kb-accept-custom-alt", "",
        "-kb-element-next", "",
        // Word-delete on the explicit bindings (default rofi only wires
        // Alt+BackSpace, which is easy to miss): Alt+BackSpace deletes
        // a whole word left of the caret — and when the palette's
        // ascend is on, Control+BackSpace belongs to the chomp, so the
        // word-delete keeps ONLY Alt+BackSpace there.
        ...(ascend
            ? ["-kb-remove-word-back", "Alt+BackSpace"]
            : ["-kb-remove-word-back", "Control+BackSpace,Alt+BackSpace"]),
        // the MOUSE: a single LEFT CLICK submits — the default select
        // on MousePrimary is cleared and the accept claims it, so a
        // click behaves exactly like Return (the select/accept
        // ambiguity made click sequences unpredictable: the default
        // accept was MouseDPrimary — the double click)
        "-me-select-entry", "",
        "-me-accept-entry", "MousePrimary",
        // the custom keys are PER-MODE and rofi takes the LAST
        // occurrence: in scroll mode custom-1/2 ARE the scroll exits
        // (Shift+Return would override them — the scroll-to-live-jump
        // was dead); otherwise they are the palette's help/accept keys
        ...(scroll === "exit"
            ? []
            : [
                "-kb-custom-1", "Shift+Return",
                "-kb-custom-2", "Control+Shift+Return",
            ]),
        "-kb-custom-3", "Tab",
        "-kb-custom-4", "Control+Return",
        ...(ascend
            ? [
                // the ASCEND — the whole-subverb chomp — lives on
                // Ctrl+BackSpace; plain BackSpace keeps its default
                // character delete (the revert). The word-delete
                // released Control+BackSpace above.
                "-kb-custom-5", "Control+BackSpace",
                // Ctrl+Tab = the blunder-row jump: the native
                // "last row" action (End keeps working — the comma
                // list); Control+Tab is released by kb-mode-next,
                // which default-holds it alongside Shift+Right
                "-kb-mode-next", "Shift+Right",
                "-kb-row-last", "End,Control+Tab",
            ]
            : []),
    ];
    try {
        const proc = Bun.spawn(argv, {
            stdin: "pipe",
            stdout: "pipe",
            stderr: "inherit",
            env: spawnEnv(),
        });
        proc.stdin.write(menuRows.length > 0 ? `${menuRows.join("\n")}\n` : "");
        proc.stdin.end();
        const stdout = await new Response(proc.stdout).text();
        const rc = await proc.exited;
        return { rc, selection: stdout.trim() };
    } catch {
        return { rc: 1, selection: "" };
    }
}

/**
 * Run a command line in the help-terminal shape: floating at FULL
 * focused-frame height (the pager surfaces read better tall), FOCUSED
 * — the shared shape behind the palette's Shift-Return and Tab help,
 * and the output surfaces (the output is the point, the tiling layout
 * is never disturbed). Resolves the terminal's pid (for the tracked
 * help-terminals) or null when the spawn failed.
 *
 * mode "prefill" (the palette's Shift-Return): the terminal launches a
 * BARE interactive login shell FULLSCREEN — the command never executes;
 * the line lands PRE-FILLED in the shell's input line, trailed by ONE
 * space (xdotool types it into the focused terminal once the client
 * attaches, focused, plus a settle). The checks run FIRST: $TERMINAL
 * resolves on PATH, the assumed login shell ($SHELL) exists and is
 * executable, xdotool is present, and NO other app holds fullscreen
 * (another fullscreen owner -> the whole request is a NOOP); any other
 * miss DEGRADES to the plain run shape (the command executes, the old
 * behavior), never a wedge.
 */
export async function runInTerminal(
    commandLine: string,
    mode: "run" | "prefill" = "run",
): Promise<number | null> {
    if (mode === "prefill") return prefillTerminal(commandLine);
    const { launchTerminal } = await import("./terminal.js");
    return await launchTerminal({ command: commandLine, floating: true, fullHeight: true });
}

/** the typed-seed settle: after the client is FOCUSED, the shell's
 *  prompt needs a beat before it will take the typed line. */
const TYPE_SETTLE_MS = 400;
/** the attach/focus poll: 200 ms ticks, capped (the fail-open 30 s). */
const TYPE_POLL_ROUNDS = 150;

function isExecutable(path: string): boolean {
    try {
        const s = statSync(path);
        return s.isFile() && (s.mode & 0o111) !== 0;
    } catch {
        return false;
    }
}

async function prefillTerminal(line: string): Promise<number | null> {
    const terminal = (process.env.TERMINAL || "alacritty").split(" ")[0]!;
    const shell = process.env.SHELL || "/bin/bash";
    // THE CHECKS, first: the launcher, the shell, the typing mechanism
    if (Bun.which(terminal) === null || !isExecutable(shell)
        || Bun.which("xdotool") === null) {
        return runInTerminal(line, "run"); // the degrade shape
    }
    // THE HOISTED SESSION host: a tmux session first (new-or-attach:
    // the session SURVIVES the terminal close and re-attaches), screen
    // second (`-D -RR`: detach other displays + reattach/resume), the
    // plain seeded login shell as the last shape.
    const muxer = Bun.which("tmux") !== null
        ? ["tmux", "new -A -s herbctl-seed"]
        : Bun.which("screen") !== null
        ? ["screen", "-D -RR herbctl-seed"]
        : null;
    // the FULLSCREEN monopoly check: another app already holds
    // fullscreen -> the whole Shift-Return is a NOOP (a seeded shell
    // stealing the fullscreen layer from an app that owns it is noise)
    for (const w of await listClients()) {
        if ((await attrValue<string>(`clients.${w}.fullscreen`)) === "true") {
            return null;
        }
    }
    const { launchTerminal } = await import("./terminal.js");
    const pid = await launchTerminal({
        command: muxer === null
            ? `exec '${shell.replaceAll("'", "'\\''")}' -il`
            : `exec ${muxer[0]} ${muxer[1]}`,
        fullscreen: true,
    });
    if (pid === null) return null;
    void typeOnAttach(pid, line, muxer !== null);
    return pid;
}

/** poll pid→wid (the same lookup the callers use over the attr tree);
 *  at the FIRST round where the new client is both attached and
 *  FOCUSED, seed the line into it (typed, trailed by one space). The
 *  muxed session needs a longer settle — the muxer boots its pane
 *  shell after the terminal is up. */
async function typeOnAttach(pid: number, line: string, muxed = false): Promise<void> {
    for (let i = 0; i < TYPE_POLL_ROUNDS; i++) {
        await new Promise((r) => setTimeout(r, 200));
        for (const w of await listClients()) {
            if ((await attrValue<number>(`clients.${w}.pid`)) !== pid) continue;
            const focus = (await attrValue<string>("clients.focus.winid")) ?? "";
            if (focus !== w) break; // attached but not focused (yet): poll on
            await new Promise((r) => setTimeout(r, muxed ? 900 : TYPE_SETTLE_MS));
            spawnDetached("xdotool", ["type", "--clearmodifiers", "--", `${line} `]);
            return;
        }
    }
}

