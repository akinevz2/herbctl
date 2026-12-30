// src/lib/chains.ts — the pure keybind chains: single chained
// `herbstclient` spawns, the chains ARE the bindings, verbatim from
// the keys.d fragments (~/dots/herbstluftwm/.config/herbstluftwm/
// keys.d/{focus,nav}.sh + the autostart, and
// ~/dots/herbstluftwm/.config/herbstluftwm/keys.d/floating.sh).
//
// Fail-soft (the dots wrapper convention) via the spawn layer in
// src/lib/hc.ts — a failed call resolves null instead of throwing.
//
// The CLI verbs that expose these live in src/commands/*.ts (one bunli
// command module per verb), via the navCommand factory in
// src/lib/nav-command.ts.

import { attrTree, attrValue, hc } from "./hc.js";
import { outcome, hcs, concatOutcome } from "../runner/consumer.js";
import { hiddenMenu } from "./hidden.js";
import { spawnDetached } from "./rule-spawn.js";

/** $Mod-s (focus.sh) — the zoom/peek grid: urgent jumpto, frame-down
 *  focus, the floating-layer branch (attr floating_focused true both
 *  focuses the floating layer AND fails through when it is empty), the
 *  cycle fallbacks and the pseudotile toggle. One chained spawn, held
 *  under lock. */
export function getSouth(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain", ":", "lock",
        ":", "or",
        ",", "and", ".", "compare", "tags.focus.urgent_count", "gt", "0", ".", "jumpto", "urgent",
        ",", "focus", "--level=frame", "down",
        ",", "and",
        ".", "attr", "tags.focus.floating_focused", "true",
        ".", "attr", "tags.focus.focused_client.floating", "off",
        ".", "attr", "tags.focus.focused_client.pseudotile", "off",
        ",", "and",
        "!", "compare", "tags.focus.curframe_wcount", "gt", "1",
        "!", "cycle", "-1",
        "!", "attr", "clients.focus.pseudotile", "off",
        ",", "pseudotile", "toggle",
        ":", "unlock",
    )]);
}

/** $Mod-w (re-adopted 2026-11-28; the cycle directions patched
 *  2026-12-27 — the e/w pair cycled AWAY from each other: Mod-w now
 *  steps the tabs LEFT while Mod-e steps RIGHT): the PRIME
 *  implementation of jump forward, verbatim — the layered priority
 *  chain: leave the floating layer first, then intra-frame cycle -1
 *  (leftwards) when the frame holds >1 client, then inter-frame
 *  navigation (focus --level=frame up), and the bare cycle_frame
 *  fallback last. Focus-only — never modifies the layout (the
 *  layout-movers stay on $ModShift-*). */
export function getForward(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain", ":", "lock", ":",
        "or",
        ",", "and",
        "!", "compare", "tags.focus.floating_focused", "=", "1",
        "!", "attr", "tags.focus.floating_focused", "off",
        // THE TAB STEP: a max frame, >1 tab, NOT at the leftmost ->
        // cycle -1 (the tabs step leftwards).
        ",", "and",
        ".", "compare", "tags.focus.tiling.focused_frame.algorithm", "=", "max",
        ".", "and",
          ".", "compare", "tags.focus.curframe_wcount", "gt", "1",
          ".", "and",
            ".", "compare", "tags.focus.curframe_windex", "gt", "0",
            ".", "cycle", "-1",
        // THE TAB EDGE fallback: the max frame AT the leftmost tab,
        // more frames on the tag -> cycle_frame -1 (the frames cycle;
        // single-frame tags fail quietly).
        ",", "and",
        ".", "compare", "tags.focus.tiling.focused_frame.algorithm", "=", "max",
        ".", "and",
          ".", "compare", "tags.focus.curframe_windex", "=", "0",
          ".", "and",
            ".", "compare", "tags.focus.frame_count", "gt", "1",
            ".", "cycle_frame", "-1",
        ":",
"unlock",
    )]);
}

/** $Mod-e (2026-11-28, solo-max restore 2026-11-30): the OVERLOADED
 *  explode — explodeFrame's PRIME implementation runs on non-max
 *  frames AND on a SOLO frame regardless of layout (a solo max frame
 *  explodes: split explode spawns the second frame the binding owes);
 *  a max tag with MULTIPLE frames traverses (cycle_frame -1). The
 *  frame-count read failing falls through to explodeFrame, whose own
 *  `compare frame_count` branch self-corrects at the hlwm level. */
export async function jumpBackward(): Promise<import("../runner/consumer.js").HcOutcome> {
    const algorithm = await attrValue("tags.focus.tiling.focused_frame.algorithm");
    const frameCount = await attrValue<number>("tags.focus.frame_count");
    if (algorithm !== "max" || frameCount === null || Number(frameCount) <= 1) {
        return await explodeFrame();
    }
    return outcome([hcs("cycle_frame", "-1")]);
}

/** $Mod-d (nav.sh): the layout cycler — count-gated cycle_layout mixes
 *  (4+ windows, exactly 2) with a bare -1 rotation fallback. */
export function getDeck(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "and",
        ".", "compare", "tags.focus.curframe_wcount", "gt", "3",
        ".", "cycle_layout", "+1", "max", "vertical", "grid", "horizontal",
        ",", "and",
        ".", "compare", "tags.focus.curframe_wcount", "=", "2",
        ".", "cycle_layout", "+1", "vertical", "max", "horizontal",
        ",", "cycle_layout", "-1", "vertical", "horizontal", "max",
    )]);
}
/**
 * getDrop — the $ModShift-d PRUNED register (the mode name: drop — the deck pair sheds the empties) (the operator's spec:
 * only three rungs, in order):
 *   1. the focused frame's algorithm is NOT max → set_layout max.
 *   2. already max: an EMPTY focused frame (curframe_wcount = 0) →
 *      REMOVE it (the frame merge).
 *   3. neither possible → the layout cycle (as the old dedeck ran:
 *      cycle_layout +1 over max/grid/vertical).
 * The READS stay consumed awaits; the EFFECTS are CONSTRUCTED — the
 * returned HcOutcome is consumed by the caller's Runner.
 */
export async function getDrop(): Promise<import("../runner/consumer.js").HcOutcome> {
    const algo = (await attrValue("tags.focus.tiling.focused_frame.algorithm")) ?? "";
    if (algo !== "max") {
        return outcome([hcs("set_layout", "max")]);
    }
    const cwc = await attrValue("tags.focus.curframe_wcount");
    if (Number(cwc ?? "1") <= 1) {
        return outcome([hcs("remove")]);
    }
    return outcome([hcs("cycle_layout", "+1", "max", "grid", "vertical")]);
}

/** $Mod-e (focus.sh): with >1 frame cycle backwards, else explode the
 *  frame and cycle forward. */
export function explodeFrame(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or", ".",
        "and", ",", "compare", "tags.focus.frame_count", "gt", "1", ",", "cycle_frame", "-1",
        ".", "chain", "!", "split", "explode", "!", "cycle_frame",)]);
}

/** $Mod-s (2026-11-28): the corrected invariant of the jump BACKWARD
 *  machine with the inverted preference — it PREFERS cycle over
 *  cycle_frame when the layout root has a single child or the focused
 *  frame's algorithm is "max" (the backward layered machine runs:
 *  intra-frame cycle -1 first, cycle_frame +1 fallback); with multiple
 *  root children on a non-max frame it PREFERS cycle_frame over cycle
 *  (cycle_frame +1 traversal first, cycle -1 fallback). */
export async function southExplode(): Promise<import("../runner/consumer.js").HcOutcome> {
    let composed = [];
    const root = await attrTree("tags.focus.tiling.root");
    const children = root ? root.children.length : 1;
    const algorithm = await attrValue("tags.focus.tiling.focused_frame.algorithm");
    if (children === 1 || algorithm === "max") {
        return jumpBackwardLayered();
    }
    return outcome([hcs(
        "or",
        ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame", "+1",
        ",", "cycle", "-1",
    )]);
}

/** the backward layered machine (cycle preferred over cycle_frame):
 *  intra-frame cycle -1 when the frame holds >1 client, the
 *  cycle_frame +1 fallback at the edge. */
function jumpBackwardLayered(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain", ":", "lock", ":", "or",
        ",", "and",
        "!", "compare", "tags.focus.floating_focused", "=", "1",
        "!", "attr", "tags.focus.floating_focused", "off",
        ",", "and",
        "!", "compare", "tags.focus.curframe_wcount", "gt", "1",
        "!", "cycle", "-1",
        ",", "cycle_frame", "+1",
        ":", "unlock",
    )]);
}

/** $Mod-a (autostart): focus the frame to the left, or split one off
 *  at a third of the width when there is nothing to focus. */
export function focusFrameLeft(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "focus", "left", "--level=frame",
        ",", "split", "left", "0.33333",)]);
}

/** $ModShift-w (nav.sh): shift-up — the shift-up ladder. First
 *  tries shifting the window up into the frame above (--level=all);
 *  when there is nothing above, with >1 window in the focused frame it
 *  cycles -1, otherwise it tries cycle_frame, then falls through to
 *  rotating the frame tree. */
export function shiftUp(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "shift", "--level=all", "up",
        ",", "or",
        "!", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame",
        "!", "cycle", "-1",
        ",", "chain", "!", "lock", "!", "rotate", "!", "unlock",)]);
}

/** $ModCtrl-r + $ModCtrl-c (autostart): rotate. Three modes:
 *  auto (default, $ModCtrl-r) — the rotate/skip condition: rotate the
 *    tree when <3 frames, otherwise the focus fallback (cycle_frame
 *    forward when >1 frame, cycle windows on a single frame).
 *  focus (--focus) — force the focus/skip branch: never rotate, the
 *    forward cycle fallback unconditionally.
 *  smart (--smart[=N], $ModCtrl-c) — the reversed condition: rotate
 *    when frame_count >= N (default 3 — the exact complement of the
 *    auto rotate threshold), cycle BACKWARDS below it (frames when
 *    >1, windows on a single frame). */
export type RotateTreeMode = "auto" | "focus" | "smart";

export async function rotateTree(mode: RotateTreeMode = "auto", threshold = 3): Promise<boolean> {
    if (mode === "smart") {
        await hc(
            "or",
            ",", "and", ".", "compare", "tags.focus.frame_count", "ge", String(threshold),
            ".", "chain", "!", "lock", "!", "rotate", "!", "unlock",
            ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame", "-1",
            ",", "cycle", "-1",
        );
        return true;
    }
    if (mode === "focus") {
        await hc(
            "or",
            ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame",
            ",", "cycle", "+1",
        );
        return true;
    }
    await hc(
        "or",
        ",", "and", ".", "compare", "tags.focus.frame_count", "lt", "3",
        ".", "chain", "!", "lock", "!", "rotate", "!", "unlock",
        ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame",
        ",", "cycle", "+1",
    );
    return true;
}

/** $ModShift-b (autostart): the --shift machine of frame down AND
 *  frame bottom — with >1 window in the focused frame, split a bottom
 *  frame and shift the window down into it. */
export function splitDown(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or", ".",
        "and", ",", "compare", "tags.focus.curframe_wcount", "gt", "1",
        ",", "chain", "!", "split", "bottom", "!", "shift", "down",)]);
}

/** frame left --shift: with >1 window in the focused frame, split a
 *  left frame and shift the window left into it. */
export function splitLeftShift(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or", ".",
        "and", ",", "compare", "tags.focus.curframe_wcount", "gt", "1",
        ",", "chain", "!", "split", "left", "!", "shift", "left",)]);
}

/** frame right --shift: with >1 window in the focused frame, split a
 *  right frame and shift the window right into it. */
export function splitRightShift(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or", ".",
        "and", ",", "compare", "tags.focus.curframe_wcount", "gt", "1",
        ",", "chain", "!", "split", "right", "!", "shift", "right",)]);
}

/** $ModShift-s (nav.sh): shift-down — an empty focused frame is removed;
 *  a multi-window frame shifts the window down, splitting a bottom
 *  frame first when there is nothing below. A lone-window frame in a
 *  multi-frame tag deliberately does NOTHING (the neither-branch). */
export function shiftDown(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "and", ".", "compare", "tags.focus.curframe_wcount", "=", "0",
        ".", "remove",
        ",", "and", ".", "compare", "tags.focus.curframe_wcount", "gt", "1",
        ".", "or",
        ",", "shift", "down",
        ",", "chain", "!", "split", "bottom", "!", "shift", "down",)]);
}

/** $ModCtrl-a (autostart): shift-left — shift the window left; with
 *  nothing to the left focus the frame left, else split left and shift
 *  the window into the new frame. */
export function shiftLeft(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "shift", "left",
        ",", "focus", "left", "--level=frame",
        ",", "chain", ".", "split", "left", ".", "shift", "left",)]);
}

/** $ModCtrl-e (autostart): shift-right — shift the window right, else
 *  split right and focus the new frame right. */
export function shiftRight(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "shift", "right",
        ",", "chain", ".", "split", "right", ".", "focus", "--level=frame", "right",)]);
}

/** $ModShift-t (autostart): new-frame — the FRAME LOGIC ONLY of the
 *  open-a-second-frame binding: split auto + cycle_frame ONLY when the
 *  focused frame holds >0 windows; an empty frame stays as is (the
 *  terminal then opens into it). The `spawn $TERMINAL` half of the
 *  binding stays a dotfiles concern — the dots keybind chains this
 *  with the spawn (herbctl never spawns terminals). */
export function newFrame(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain",
        ",", "or",
        ":", "and", ".", "compare", "tags.focus.curframe_wcount", "gt", "0",
        ".", "chain", "!", "split", "auto", "!", "cycle_frame",
        ":",
        "true",)]);
}

/** $ModShift-q (autostart): close-or-remove — a focused float is closed and
 *  its frame removed; otherwise close_or_remove (close, and remove the
 *  frame when it is left empty). */
export function closeOrRemove(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ",", "and", ".", "compare", "clients.focus.floating", "=", "true",
        ".", "close",
        ",", "remove",
        ",", "close_or_remove",)]);
}

/** $ModCtrl-q (autostart): xkill-or-close — the xkill-or-close chain: a
 *  focused client exists -> spawn xkill (targeted kill), else
 *  close_and_remove. */
export function xkillOrClose(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        ".", "and",
        ",", "attr", "clients.focus",
        ",", "spawn", "xkill",
        ".", "close_and_remove",)]);
}

/** $Mod-v (autostart): split-right-cycle — split right at half and cycle into
 *  the new frame. */
export function splitRightCycle(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain",
        ",", "split", "right", "0.5",
        ",", "cycle_frame",)]);
}

/** $Mod-b (autostart): focus-frame-down — focus the frame down, else split a
 *  bottom frame at half and cycle into it. */
export function focusFrameDown(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "or",
        "!", "focus", "--level=frame", "down",
        "!", "chain", ",", "split", "bottom", "0.5", ",", "cycle_frame",)]);
}

/** $ModCtrl-v (autostart): split-right-focus — split right at half and focus
 *  into the new frame (-e: exploding focus). */
export function splitRightFocus(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain",
        ",", "split", "right", "0.5",
        ",", "focus", "-e", "right",)]);
}

/** $ModCtrl-b (autostart): split-bottom-focus — split bottom at half and focus
 *  into the new frame (-i: insertion focus). */
export function splitBottomFocus(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain",
        ",", "split", "bottom", "0.5",
        ",", "focus", "-i", "down",)]);
}

/** $Mod-q (floating.sh): close-window — a focused float is ONLY
 *  un-floated; tiling windows get closed, with a lone-window frame
 *  removed afterwards (close_and_remove / close_or_remove). Under
 *  lock. */
export function closeWindow(): import("../runner/consumer.js").HcOutcome {
    return outcome([hcs(
        "chain", "!", "lock",
        "!", "or",
        ".", "and", ",", "compare", "tags.focus.floating_focused", "=", "true",
        ",", "close",
        ".", "and", ",", "compare", "tags.focus.curframe_wcount", "=", "1",
        ",", "close_and_remove",
        ".", "close_or_remove",
        "!", "unlock",)]);
}

/** $ModShift-f (floating.sh): fullscreen-toggle — fullscreen toggle on the
 *  focused client. */
export async function fullscreenToggle(): Promise<void> {
    await hc("attr", "clients.focus.fullscreen", "toggle");
}

/** $ModShift-z (nav.sh): minimize-toggle — minimized toggle on the focused
 *  client. */
export async function minimizeToggle(): Promise<void> {
    await hc("attr", "clients.focus.minimized", "toggle");
}

// ── the tagspace cycler (the hc_tag-cycle reference implementation) ──
//
// Ported faithfully from ~/dots/herbstluftwm/.local/bin/hc_tag-cycle:
// tag cycling that SKIPS EMPTY tags (the plain `use_index ±1
// --skip-visible` on the brackets walks EVERY tag in order, empty ones
// included). The walker reads the population/visibility facts from ONE
// `herbstclient tag_status` read (per-tag char + name, in index order):
//
//   .  unoccupied            -> skipped
//   :  occupied, not visible -> candidate
//   *  occupied, visible on another monitor -> skipped (keeps the old
//      --skip-visible semantics: a visible tag is never stolen from
//      its monitor)
//   #  focused tag           -> the starting point, never a target
//   !  urgent tag            -> candidate
//
// When the walker finds no candidate, it degrades: when EVERY other
// tag is unoccupied (the focused tag is the only non-empty one — the
// brackets were noops there), it enters the tag ONE step in the
// requested direction, empty or not (the empty-tag cycle; repeated
// presses walk the ring one tag per press). Any other tag visible on
// another monitor (`*`) keeps the walker put (a visible tag is never
// stolen from its monitor). It also STAYS PUT on a one-tag ring and
// when the WM is unreachable (the script's exit-0-and-stay).

/** One `herbstclient tag_status` record: the status char plus the tag
 *  name, in index order. */
export interface TagStatusEntry {
    char: string;
    name: string;
}

/** `herbstclient tag_status` parsed: one record per tag, index order
 *  (the script's tab-split — the leading tab and the trailing newline
 *  are stripped, the FIRST character of each entry is the status
 *  char). Resolves null when the WM is unreachable (fail-soft). */
export async function tagStatus(): Promise<TagStatusEntry[] | null> {
    const r = await hc("tag_status");
    if (r === null) return null;
    return r.stdout.trim().split("\t").filter((e) => e !== "").map((e) => ({
        char: e.charAt(0),
        name: e.slice(1),
    }));
}

/** the ring offset `steps` from `from` in the direction `dir`
 *  (wrapping; the modulo is normalised for the negative direction). */
function ringIndex(from: number, dir: -1 | 1, steps: number, n: number): number {
    return (((from + dir * steps) % n) + n) % n;
}

/** enter a tag (`use <name>`): the entered name, or null when the WM
 *  refused (fail-soft). */
async function enterTag(name: string): Promise<string | null> {
    return (await hc("use", name)) !== null ? name : null;
}

/** PURE: where the ring walk lands, given the ring and the focused
 *  index. The first occupied (`:`) or urgent (`!`) tag in the
 *  direction is the target; when the walk passes over ONLY empty
 *  (`.`) tags, the walker degrades to the tag ONE step in the
 *  direction (the empty-tag cycle); any monitor-visible (`*`) tag
 *  passed over keeps it put, as does a one-tag ring. */
export type RingTarget =
    | { kind: "target"; name: string }
    | { kind: "neighbour"; name: string }
    | { kind: "stay" };

export function ringTarget(
    entries: TagStatusEntry[],
    cur: number,
    dir: -1 | 1,
): RingTarget {
    const n = entries.length;
    if (n <= 1) return { kind: "stay" };
    let othersAllEmpty = true;
    for (let s = 1; s < n; s++) {
        const e = entries[ringIndex(cur, dir, s, n)];
        if (e.char === ":" || e.char === "!") return { kind: "target", name: e.name };
        if (e.char !== ".") othersAllEmpty = false;
    }
    return othersAllEmpty
        ? { kind: "neighbour", name: entries[ringIndex(cur, dir, 1, n)].name }
        : { kind: "stay" };
}

/**
 * Walk the tag ring in the requested direction and land on the next
 * POPULATED tag (`use <name>`); when every other tag is unoccupied,
 * degrade to the tag ONE step in the direction (the empty-tag cycle).
 * Resolves the entered tag name, or null when it stayed put (a tag
 * visible on another monitor / a one-tag ring / WM unreachable).
 */
export async function tagCycle(dir: -1 | 1): Promise<string | null> {
    const entries = await tagStatus();
    if (entries === null || entries.length === 0) return null;
    const cur = await attrValue<number>("tags.focus.index");
    if (cur === null) return null;
    const target = ringTarget(entries, cur, dir);
    return target.kind === "stay" ? null : enterTag(target.name);
}

/** $Mod-bracketleft (autostart): the previous populated tag. */
export async function jumpPrev(): Promise<void> {
    await tagCycle(-1);
}

/** $Mod-bracketright (autostart): the next populated tag. */
export async function jumpNext(): Promise<void> {
    await tagCycle(1);
}

// ── the yank --send machine (the $ModShift-x register) ──

/** the tag switcher helper: DELEGATED to `polyframes tags` (polyframes
 *  owns the rofi menus; herbctl never reimplements one). Detached: the
 *  verb exits, the menu lives. */
export async function tagsMenu(): Promise<void> {
    if (Bun.which("polyframes") === null) {
        Bun.spawnSync(
            ["dunstify", "-a", "herbctl", "herbctl",
             "polyframes not found: the tag switcher is polyframes tags"],
            { stdout: "ignore", stderr: "ignore" },
        );
        return;
    }
    spawnDetached("polyframes", ["tags"]);
}

/** $ModShift-x (autostart, 2026-11-30): the yank --send machine — the
 *  x-family's SEND register (mod-x yanks the focused window into the
 *  float session; the --send override DRAGS it to the previously-used
 *  tag — hlwm 0.9.5 exposes no tag-history read: use_previous resolves
 *  the destination at the WM level, then `bring` pulls the window onto
 *  the tag the view just landed on). Branches:
 *   - no focused window AND the source tag is EMPTY before the
 *     switch -> the tag switcher (polyframes tags) right away —
 *     nothing to drag and an empty source tag has nothing to offer;
 *   - a focused window -> chain lock , use_previous , bring <wid> ,
 *     unlock — the lock/unlock bracket keeps the follow-up state
 *     check AFTER the window is synchronised to the previous tag;
 *   - no focused window on a NON-empty tag -> plain use_previous (the
 *     missing window is ignored);
 *   - the switch bringing NO new tag into view (a single tag: the
 *     focused tag name is unchanged) -> `herbctl open` prefilled to
 *     `herbctl new tag ` (the completion palette — the user's surface
 *     for CREATING a tag; the name is required and prompts — the
 *     unnamed allocation is retired with the noun);
 *   - a new tag in view that STILL reads empty after the settle
 *     re-read (the floatYank 80 ms settle — hlwm applies the switch
 *     asynchronously) -> the tag switcher. */
export async function yankSend(): Promise<void> {
    const before = await attrValue("tags.focus.name");
    if (before === null) return; // WM unreachable — fail-soft
    const orig = await attrValue<string>("clients.focus.winid");
    const emptyTag = async (): Promise<boolean> => {
        const n = await attrValue<number>("tags.focus.client_count");
        return n === null || n === 0;
    };
    if (orig === null && (await emptyTag())) {
        await tagsMenu();
        return;
    }
    if (orig === null) {
        await hc("use_previous");
    } else {
        await hc(
            "chain", ",", "lock",
            ",", "use_previous",
            ",", "bring", orig,
            ",", "unlock",
        );
    }
    const after = await attrValue("tags.focus.name");
    if (after === null || after === before) {
        // no new tag was brought into view (a single tag) — offer the
        // create-a-tag surface instead.
        spawnDetached("herbctl", ["open", "herbctl", "new", "tag"]);
        return;
    }
    if (await emptyTag()) {
        await new Promise((r) => setTimeout(r, 80));
        if (await emptyTag()) await tagsMenu();
    }
}

/** $ModCtrl-d (autostart): minimize — minimize the focused client; on an
 *  EMPTY focused frame hand off to the mod-g machine (the hidden picker,
 *  lib/hidden.ts: no hidden clients -> the all-but-focused windows
 *  switcher, exactly one hidden client -> reveal it directly, more ->
 *  the hidden-windows menu). */
export async function minimizeOrPicker(record?: (call: import("../runner/consumer.js").HcCall) => void): Promise<void> {
    const wid = (await attrValue<string>("clients.focus.winid")) ?? "";
    if (wid === "") {
        await hiddenMenu(); // never returns on the menu branches (rofi exec)
        return;
    }
    const step = { tool: "herbstclient" as const, args: ["set_attr", `clients.${wid}.minimized`, "true"] };
    if (record !== undefined) {
        record(step); // CONSTRUCTED: the caller's Runner performs
        return;
    }
    await hc("set_attr", `clients.${wid}.minimized`, "true");
}
