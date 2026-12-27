// src/verbs.ts — the verb surface registry: the command modules in the
// CONVENIENCE ORDER plus the tail/mode-flag/object tables. Extracted
// from index.ts so the generator can harvest in-process (the CLI
// binary itself keeps importing from here — one source, no
// subprocess).
//
// THE REWIRE: the tables are now DERIVED VIEWS of the grammar
// (src/args/grammar.ts — the VerbDecl declarations). The hand rows
// that remain are the NOT-YET-DECLARED verbs' facts; they migrate as
// each verb's declaration lands.

import { registerCompletions, type TailSpec, type ModeFlag } from "./lib/completions.js";
import { GRAMMAR } from "./args/grammar.js";
import type { ObjectKind } from "./args/model.js";

// the object-kind vocabulary moved to the model with the rewire;
// re-exported for the consumers that imported it from here
export type { ObjectKind };

import jump from "./commands/jump.js";
import shift from "./commands/shift.js";
import frame from "./commands/frame.js";
import split from "./commands/split.js";
import removeCmd from "./commands/remove.js";
import xkill from "./commands/xkill.js";
import dismiss from "./commands/dismiss.js";
import fullscreen from "./commands/fullscreen.js";
import vanishCmd from "./commands/vanish.js";
import hiddenCmd from "./commands/hidden.js";
// the fullscreen/vanish pair — TOP-LEVEL (reparented from
// `toggle <fullscreen|minimize>`; the toggle dispatch surface retired;
// minimize renamed vanish — the rewire ruling)
// the float family — TOP-LEVEL (reparented from `float <mode>`; the
// geometry verbs' implementations are the lib command modules
// themselves, the machines are thin wrappers; the float cycle verb
// retired — its legs folded into focus, the rewire ruling)
import yankCmd from "./commands/yank.js";
import liftCmd from "./commands/lift.js";
import deckCmd from "./commands/deck.js";
import unfocusCmd from "./commands/unfocus.js";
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
import expand from "./commands/expand.js";
import openCmd from "./commands/open.js";
import terminalCmd from "./commands/terminal.js";
import trackCmd from "./commands/track.js";
import newCmd from "./commands/new.js";
import addCmd from "./commands/add.js";
import synchronisedCmd from "./commands/synchronised.js";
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
// (move retired — the label verb tag owns the retag semantics; float
// retired — the cycle folded into focus.)
/** the COMMAND RECORD — the concrete projection every consumer
 *  (completions, palette, surface, dispatcher) receives: the name, the
 *  description, the option record. bunli's Command is the
 *  implementation type; its variance has no consumer here, so the
 *  registry hands out this record and index.ts casts ONE boundary on
 *  the way into cli.command. */
export interface CommandRecord {
    readonly name: string;
    readonly description: string;
    readonly options?: Record<string, unknown>;
}

export const COMMANDS: readonly CommandRecord[] = [
  // find + mutate/focus — the daily drivers
  findCmd,
  jump, shift,
  frame, zoomToggle,
  rotateTree, expand, tile,
  fullscreen, vanishCmd, hiddenCmd, tagCmd,
  // the float family, top-level (the $Mod-t/-f machines and the
  // geometry verbs; the geometry verbs auto-float a tiled focused
  // window unless --floating-only)
  yankCmd, liftCmd, unfocusCmd, windowsCmd, deckCmd,
  centerCmd, fitCmd, cornerCmd, resizeCmd,
  reload,
  // the selector — the rofi WM command palette (`open`), and the
  // $Mod-Enter terminal launcher (`terminal`)
  openCmd, terminalCmd, completionsCmd,
  // add / once — once and launch are the WM/agent automation
  // surfaces; track is the orchestrator-observation surface (ONE verb:
  // the notification-owning mode is the coverage, --quiet the plugin
  // pipe; the kill-signal fifo is the reactive exit surface)
  newCmd, addCmd, once, split, launchCmd,
  // synchronised — the screen-locked command batch (the automation
  // surface every lock/unlock pair routes through)
  synchronisedCmd,
  trackCmd,
  // remove — remove (the tag machines; the window machines live on
  // vanish), xkill, dismiss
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

/** the tail table, DERIVED from the grammar (the compat view: the
 *  last positional, non-via subject is the tail the old surfaces
 *  knew — the Tag rule and the describe/tree render from it). */
export const VERB_TAILS: Record<string, TailSpec> = Object.fromEntries(
    GRAMMAR.flatMap((d) => {
        const positionals = d.subjects.filter((s) => s.via === undefined);
        const tail = positionals[positionals.length - 1];
        return tail
            ? [[d.verb.name, {
                name: tail.name,
                required: tail.required,
                description: tail.description,
            } as TailSpec]]
            : [];
    }),
);

/** the mode-scoped flags, per mode token — the hand rows that remain
 *  are the NOT-YET-DECLARED verbs' facts (new/add's terminal modes);
 *  tag's --free row died with the noun (the rewire). */
export const MODE_FLAGS: Record<string, Record<string, ModeFlag[]>> = {
    new: {
        terminal: [
            { flag: "--on", description: "attach on a remote tag (focus-stealing prevented)" },
            { flag: "--urgent", description: "raise the urgent hint post-attach (no focus steal)" },
            { flag: "--tiling", description: "tiling on urgent — the window lands tiled, not floating" },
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

/** WHERE the completion surfaces expect a live OBJECT: the position's
 *  candidates collect tags/windows via herbstutil (the palette-only
 *  surface — the shell completions stay static JSON).
 *
 *   tail    the verb's tail parameter (the tag verbs)
 *   verb    the verb-level needle position (find: a tag OR a window)
 *   flags   a value-taking flag (--wid → clients, --tag → tags)
 *
 * DERIVED from the grammar for the declared verbs; the hand rows that
 * remain are the not-yet-declared verbs' facts. */
export const VERB_OBJECTS: Record<string, {
    tail?: ObjectKind;
    verb?: ObjectKind;
    flags?: Record<string, ObjectKind>;
}> = {
    ...Object.fromEntries(
        GRAMMAR.map((d) => {
            const positionals = d.subjects.filter((s) => s.via === undefined);
            // a SINGLE positional needle with the find source is the
            // verb-level needle (find: a tag OR a window), not a tail
            const needle = positionals.length === 1 && positionals[0]!.source === "find"
                ? positionals[0]!
                : undefined;
            const tail = needle ? undefined : positionals[positionals.length - 1];
            const flags: Record<string, ObjectKind> = {};
            for (const s of d.subjects) {
                if (s.via && s.source) flags[s.via.flag] = s.source;
            }
            const row: {
                tail?: ObjectKind;
                verb?: ObjectKind;
                flags?: Record<string, ObjectKind>;
            } = {};
            if (needle) row.verb = needle.source;
            if (tail?.source) row.tail = tail.source;
            if (Object.keys(flags).length > 0) row.flags = flags;
            return [d.verb.name, row];
        }),
    ),
    once: { flags: { "--tag": "tags" } },
    center: { flags: { "--wid": "clients" } },
    fit: { flags: { "--wid": "clients" } },
    corner: { flags: { "--wid": "clients" } },
    resize: { flags: { "--wid": "clients" } },
    // move retired — its row died with the verb (the rewire)
};

/** Does the verb accept a `--wid <winid>` flag (the open palette's
 *  WID FILTER: verbs without the row are EXCLUDED from the wid-scoped
 *  verb list). */
export function widCapable(verbName: string): boolean {
    return VERB_OBJECTS[verbName]?.flags?.["--wid"] === "clients";
}

// the completions registry fills ONCE at boot (index.ts and the
// generator both call this — the in-process harvest reads getTree())
export function registerVerbSurface(): void {
    registerCompletions(COMMANDS, VERB_TAILS, MODE_FLAGS);
}
