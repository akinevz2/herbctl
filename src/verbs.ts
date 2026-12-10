// src/verbs.ts — the verb surface registry: the command modules in the
// CONVENIENCE ORDER plus the tail/mode-flag tables. Extracted from
// index.ts so the generator can harvest in-process (the CLI binary
// itself keeps importing from here — one source, no subprocess).

import { registerCompletions, type TailSpec, type ModeFlag } from "./lib/completions.js";

import jump from "./commands/jump.js";
import shift from "./commands/shift.js";
import frame from "./commands/frame.js";
import split from "./commands/split.js";
import removeCmd from "./commands/remove.js";
import xkill from "./commands/xkill.js";
import dismiss from "./commands/dismiss.js";
import fullscreen from "./commands/fullscreen.js";
import minimize from "./commands/minimize.js";
import hiddenCmd from "./commands/hidden.js";
// the fullscreen/minimize pair — TOP-LEVEL (reparented from
// `toggle <fullscreen|minimize>`; the toggle dispatch surface retired)
// the float family — TOP-LEVEL (reparented from `float <mode>`; the
// geometry verbs' implementations are the lib command modules
// themselves, the machines are thin wrappers)
import yankCmd from "./commands/yank.js";
import focusCmd from "./commands/focus.js";
import unfocusCmd from "./commands/unfocus.js";
import floatCmd from "./commands/float.js";
import windowsCmd from "./commands/windows.js";
import centerCmd from "./lib/center.js";
import fitCmd from "./lib/fit.js";
import cornerCmd from "./lib/corner.js";
import resizeCmd from "./lib/verb-resize.js";
import rotateTree from "./commands/rotate.js";
import zoomToggle from "./commands/zoom.js";
import reload from "./commands/reload.js";
import tile from "./commands/tile.js";
import once from "./commands/once.js";
import move from "./commands/move.js";
import expand from "./commands/expand.js";
import openCmd from "./commands/open.js";
import terminalCmd from "./commands/terminal.js";
import trackCmd from "./commands/track.js";
import newCmd from "./commands/new.js";
import addCmd from "./commands/add.js";
import launchCmd from "./commands/launch.js";
import tagCmd from "./commands/tag.js";
import findCmd from "./commands/find.js";
import verifyCmd from "./commands/verify.js";
import completionsCmd from "./commands/completions.js";

// convenience order (NOT alphabetical — see the sort removal below):
// the completions and --command-tree derive their order from this
// array. Groups, in order:
//   find / mutate / focus verbs, print-enumerate, add, remove,
//   uncategorised (nouns) last.
export const COMMANDS = [
  // find + mutate/focus — the daily drivers
  findCmd,
  jump, shift, move,
  frame, zoomToggle,
  rotateTree, expand, tile,
  fullscreen, minimize, hiddenCmd, tagCmd,
  // the float family, top-level (the $Mod-x/-f machines and the
  // geometry verbs; the geometry verbs auto-float a tiled focused
  // window unless --floating-only)
  yankCmd, focusCmd, unfocusCmd, floatCmd, windowsCmd,
  centerCmd, fitCmd, cornerCmd, resizeCmd,
  reload,
  // the selector — the rofi WM command palette (`open`), and the
  // $Mod-Enter terminal launcher (`terminal`)
  openCmd, terminalCmd, completionsCmd,
  // add / once — once and launch are the WM/agent automation
  // surfaces; track is the orchestrator-observation surface
  // (the --sentry mode owns the notification surface)
  newCmd, addCmd, once, split, launchCmd,
  trackCmd,
  // remove — remove (the layer machines via flags), xkill, dismiss
  removeCmd, xkill, dismiss,
  // verify — the release gate (the minor-since-major behavior walk);
  // source-aware, not a WM verb — nouns-last keeps it out of the
  // daily-driver group
  verifyCmd,
];

// The routing layer (src/registry/middleware.ts): ONE pure decision
// per argv — help, describe, the command tree, or a run. bunli has no
// hook that runs before every command, so the decision is made here,
// before cli.run.

export const VERB_TAILS: Record<string, TailSpec> = {
    tag: { name: "name", required: true, description: "the tag name" },
};

export const MODE_FLAGS: Record<string, Record<string, ModeFlag[]>> = {
    tag: {
        free: [{ flag: "--empty", description: "free EVERY empty tag at once" }],
    },
    new: {
        terminal: [
            { flag: "--on", description: "attach on a remote tag (focus-stealing prevented)" },
            { flag: "--directory", description: "cd into <dir> first" },
        ],
    },
    add: {
        terminal: [
            { flag: "--on", description: "attach on a remote tag (focus-stealing prevented)" },
            { flag: "--directory", description: "cd into <dir> first" },
        ],
    },
};

// The COMMANDS array above is hand-ordered for convenience (find /
// mutate-focus → print-enumerate → add → remove → nouns last) — no
// sort here, every surface (palette, completions, help, --command-tree)
// renders in that order.

/** WHERE the completion surfaces expect a live OBJECT: the position's
 *  candidates collect tags/windows via herbstutil (the palette-only
 *  surface — the shell completions stay static JSON).
 *
 *   tail    the verb's tail parameter (the tag verbs)
 *   verb    the verb-level needle position (find: a tag OR a window)
 *   flags   a value-taking flag (--wid → clients, --tag → tags) */
export type ObjectKind = "tags" | "clients" | "find";
export const VERB_OBJECTS: Record<string, {
    tail?: ObjectKind;
    verb?: ObjectKind;
    flags?: Record<string, ObjectKind>;
}> = {
    find: { verb: "find" },
    tag: { tail: "tags" },
    remove: { flags: { "--tag": "tags" } },
    once: { flags: { "--tag": "tags" } },
    minimize: { flags: { "--wid": "clients" } },
    center: { flags: { "--wid": "clients" } },
    fit: { flags: { "--wid": "clients" } },
    corner: { flags: { "--wid": "clients" } },
    resize: { flags: { "--wid": "clients" } },
    move: { flags: { "--wid": "clients" } },
};

// the completions registry fills ONCE at boot (index.ts and the
// generator both call this — the in-process harvest reads getTree())
export function registerVerbSurface(): void {
    registerCompletions(COMMANDS, VERB_TAILS, MODE_FLAGS);
}

