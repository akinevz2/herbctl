// src/args/grammar.ts — THE grammar: the migrated verbs declared as
// VerbDecls — the single source of truth the surfaces derive from
// (verbs.ts's tables are compat views of this; a structure test pins
// each command file's literal bunli schema against bunliOptions(decl)).
//
// The machines here are the POST-RESOLUTION dispatch: the command
// handler owns resolve + prompt (its own wording per verb) + the
// exit-code propagation; the decl owns the grammar and which lib
// machine runs. The remaining verbs (jump, shift, the geometry
// family, …) declare here as their migrations land — their bunli
// literals and lib machines are untouched until then.

import {
    type Machine,
    Optional,
    Subject,
    Switch,
    Verb,
    VerbDecl,
} from "./model.js";

import { closeEmptyTags, freeTag, tagWindow } from "../lib/allocate.js";
import { findMachine } from "../lib/find.js";
import { tile } from "../lib/tile.js";
import { focusCycle } from "../lib/focus-cycle.js";
import { dismissWindow, focusFrameStep } from "../lib/imperatives.js";
import { targetedMinimize } from "../lib/minimize.js";
import { foregroundChain } from "../lib/layers.js";
import { removeLayered } from "../lib/removal.js";
import { minimizeOrPicker } from "../lib/chains.js";
import { isOrchestrator } from "../lib/track.js";
import { attr } from "../lib/hc.js";

// ── the shared subject (value semantics — frozen, reusable) ─────────

/** the --wid switch the WINID subject rides — declared IN FULL in
 *  every verb that uses WINID (the declaration-time assert enforces
 *  it: a via-subject's switch must be among the verb's switches). */
const WID_SWITCH = Switch.of("--wid", "w", "target THIS window");

/** winid: positional 0x… or --wid; default the focused one. The
 *  clients source keeps the old --wid picker behavior (the palette
 *  lists windows at the position). */
const WINID = Subject.of(
    "winid",
    "the window to act on (positional 0x… or --wid; default: the focused one)",
    {
        accepts: (t) => /^0x[0-9a-fA-F]+$/.test(t),
        source: "clients",
        via: WID_SWITCH,
    },
);

// ── the machines (the post-resolution dispatch) ─────────────────────

const findMachineDecl: Machine = async (line) => {
    await findMachine(line.subjects.needle ?? "");
    return 0;
};

const tagMachine: Machine = async (line) => {
    const label = line.subjects.label;
    if (label === undefined) return 2; // the handler prompts; refusal exits 2 there
    return tagWindow(line.subjects.winid, label);
};

const vanishMachine: Machine = async (line) => {
    if (line.switches.force) {
        // THE ORCHESTRATOR GUARD (rode in from remove --frame): the
        // focused window being the orchestrator refuses the layered
        // close — it CLOSES windows.
        const focused = (await attr("clients.focus.winid")) ?? "";
        if (await isOrchestrator(focused)) {
            throw new Error(
                "vanish --force: the ORCHESTRATOR holds focus — refusing "
                + "(focus the target first)",
            );
        }
        await removeLayered();
        return 0;
    }
    if (line.switches.dismiss) {
        if (line.switches["frame-selected"] || line.switches.float || line.switches.focused) {
            throw new Error("vanish: --dismiss combines with --wid only");
        }
        const wid = line.subjects.winid ?? (await attr("clients.focus.winid")) ?? "";
        if (wid === "") throw new Error("vanish: no focused client");
        await dismissWindow(wid);
        return 0;
    }
    const targeted = line.subjects.winid !== undefined
        || line.switches["frame-selected"]
        || line.switches.float
        || line.switches.focused;
    if (targeted) {
        await targetedMinimize({
            wid: line.subjects.winid,
            frameSelected: line.switches["frame-selected"],
            float: line.switches.float,
        });
        return 0;
    }
    await minimizeOrPicker();
    return 0;
};

const removeMachine: Machine = async (line) => {
    if (line.switches.unused || line.switches.cleanup) {
        const closed = await closeEmptyTags();
        console.log(closed.length > 0
            ? `removed the empty tags: ${closed.join(" ")}`
            : "no empty tags to remove");
        return 0;
    }
    const tag = line.subjects.tag;
    if (tag === undefined) return 2; // the handler prompts; refusal exits 2 there
    await freeTag(tag);
    return 0;
};

const tileMachine: Machine = async (line) => {
    await tile(line.subjects.winid);
    return 0;
};

const focusMachine: Machine = async (line) => {
    const wid = line.subjects.winid;
    if (line.switches.foreground) {
        const target = wid ?? (await attr("clients.focus.winid")) ?? "";
        if (target === "") throw new Error("focus: no focused client");
        await foregroundChain(target);
        return 0;
    }
    const dir = line.subjects.direction;
    if (dir !== undefined) {
        const target = (await attr("clients.focus.winid")) ?? "";
        if (target === "") throw new Error("focus: no focused client");
        await focusFrameStep(target, dir as "left" | "right");
        return 0;
    }
    await focusCycle(wid);
    return 0;
};

// ── the declarations ────────────────────────────────────────────────

/** find — the locator; tags resolve first. The sole tag-entry surface;
 *  the palette prefill retargets here. */
export const findDecl = VerbDecl.of(
    Verb.of("find",
        "find [needle] — bare: the global window selector; a tag resolves first"),
    [Subject.of("needle", "the filter — a tag resolves first, else the rofi needle",
        { source: "find" })],
    [],
    findMachineDecl,
);

/** tag — the LABEL verb (the rewire): "tag window with <unique-label>"
 * is causal — hlwm's tag is both the workspace concept and the client
 * property, so labeling moves the window. The destination is REQUIRED
 * (omitted → the tags picker; refused → exit 2) — the noun's
 * unenforced tail became the verb's enforced subject. */
export const tagDecl = VerbDecl.of(
    Verb.of("tag",
        "tag [winid] <label|index> — label the window; it moves to that workspace"),
    [
        WINID,
        Subject.of("label",
            "the workspace label (a tag name) or its list_tags position index",
            { source: "tags", required: true }),
    ],
    [WID_SWITCH],
    tagMachine,
);

/** vanish — the renamed minimize (the rewire ruling): bare = the
 * minimize machine; --force = remove --frame whole, "to close instead
 * of minimizing" — the layered close with the anti-pollution tag
 * tail; --dismiss = the targeted toggle (the polyframes middle
 * click). */
export const vanishDecl = VerbDecl.of(
    Verb.of("vanish",
        "vanish — minimize the focused client (empty frame: the hidden picker); --force: the layered close"),
    [WINID],
    [
        WID_SWITCH,
        Optional.of("--force", undefined,
            "close instead of minimizing: the layered close (a floating window"
            + " closes, the emptied frame is removed, an emptied tag hands to"
            + " use_previous + remove)"),
        Optional.of("--focused", "F",
            "the targeted machine bare — minimize the focused client, or"
            + " close_or_remove the empty focused frame (the hc_minimize idiom)"),
        Optional.of("--frame-selected", "c",
            "target the selected client of the current tiling frame"),
        Optional.of("--float", "f",
            "target the focused floating window"),
        Optional.of("--dismiss", "d",
            "the targeted TOGGLE — minimized: unminimize + float + center; tiling"
            + " unfocused: minimize + remove the emptied frame (focus handed"
            + " back); needs --wid or targets the focused window"),
    ],
    vanishMachine,
);

/** remove — devolved to TAGS ONLY (the rewire ruling): close a tag
 * (its clients move to the first other tag), --unused all empty tags.
 * The or-remove machine stays in lib/chains.ts for vanish --focused;
 * --tiling pruned as bogus. */
export const removeDecl = VerbDecl.of(
    Verb.of("remove",
        "remove [tag] — close the tag (its clients move to the first other tag)"),
    [Subject.of("tag",
        "the tag to close (the prompt's blank: the focused one)",
        { source: "tags", required: true })],
    [
        Optional.of("--unused", "u", "remove ALL empty tags"),
        Optional.of("--cleanup", "c", "remove ALL empty tags (the retired name; use --unused)"),
    ],
    removeMachine,
);

/** tile — the pure landing machine with the FOLDED un-float
 * (fullscreen , pseudotile , floating off — the move --to-tiling
 * fold). --foreground STRIPPED (the rewire ruling): the chain lives
 * on focus, where the register write is coherent. */
export const tileDecl = VerbDecl.of(
    Verb.of("tile",
        "tile [winid] — place the window into its tag's tiling tree (the anti-float landing)"),
    [WINID],
    [WID_SWITCH],
    tileMachine,
);

const FRAME = Switch.of("--frame", "m",
    "step focus to the previous/next member of the window's (frame, class) group");
const DIRECTION = Subject.of("direction", "left | right — the group-cycle step", {
    via: FRAME,
    accepts: (t) => t === "left" || t === "right",
});

/** focus — the $Mod-f machine (the user's ruling after the merge
 * proved greedy: the BARE register machine restored to its pre-merge
 * semantics — the layer switch, the max-GATED lift, the un-float
 * restore; the iconify/restore legs survive on --wid);
 * --foreground hosts the float-session foreground chain (the coherent
 * home the register write has); --frame the group-cycle step. */
export const focusDecl = VerbDecl.of(
    Verb.of("focus",
        "focus — the $Mod-f machine (the float layer switch, the max-gated lift, the un-float restore; --wid: the targeted cycle)"),
    [WINID, DIRECTION],
    [
        WID_SWITCH,
        FRAME,
        Optional.of("--foreground", undefined,
            "the float-session foreground chain: try floating_focused on"
            + " + jumpto + bring"),
    ],
    focusMachine,
);

/** the grammar, in the COMMANDS convenience order (the derived
 *  surfaces render in this order among the declared verbs). */
export const GRAMMAR: readonly VerbDecl[] = Object.freeze([
    findDecl, tagDecl, vanishDecl, removeDecl, tileDecl, focusDecl,
]);
