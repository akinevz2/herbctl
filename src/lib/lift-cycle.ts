// src/lib/focus-cycle.ts — the $Mod-x register machine + the cycle's
// targeted legs (the rewire folded the float cycle verb here; the user
// then ruled the BARE machine back to its PRE-MERGE semantics after
// the merge proved greedy — the iconify swap and the unconditional
// lift are REVERTED; the iconify/restore legs survive on the --wid
// path only):
//
//   self-resolved (bare, the register machine — the PRE-MERGE
//   floatFocus semantics, restored):
//     floating_focused FALSE: try the layer switch (floating_focused
//       on; fails when no non-minimized float exists). Success -> the
//       float layer is focused, the float STAYS floating. Failure ->
//       the lift, but ONLY when the focused frame's algorithm is
//       "max" (the gate); a non-max layout gets set to max WITHOUT
//       the lift (the unconditional tail).
//     floating_focused TRUE (a float has focus) -> RETURN it to the
//       tiling layer: un-float with the pre-lift geometry revert,
//       then the register off.
//
//   targeted (--wid, the cycle's per-window legs):
//     minimized  -> RESTORE: frame holds others -> re-tile (the record
//                   consumed — the pre-lift float size returns); frame
//                   empty -> stay float, centered at current size
//     floating, unfocused -> focus + raise
//     floating, focused   -> iconify
//     tiled    -> the max-handling + the lift
//
// THE THREADING SEAM: the effects go through `emit` and FOLD into the
// composed outcome (the result-continuation monoid — nothing
// detached); the caller chooses the surface (the verbs pass
// runnerEmit(ctx.runner)). The geometry/lib sub-calls
// (placeCenteredIn/fitTo/foregroundChain) are the next slices — their
// effects perform in place until their own seams land (their ledger
// count rides their files).

import { attr, attrRaw, hc } from "./hc.js";
import {
    consumeFloatGeo,
    firstVisibleFloat,
    performEmit,
    runnerEmit,
    spawnCenter,
    unfloatWid,
    type Emit,
} from "./imperatives.js";
import { fitTo, placeCenteredIn } from "./geometry.js";
import { foregroundChain } from "./layers.js";
import { nilOutcome as nil, concatOutcome, hcs } from "../runner/consumer.js";
import type { HcCall, HcOutcome } from "../runner/consumer.js";

const GEO_RE = /^\d+x\d+\+\d+\+\d+$/;

/** the LIFT: the full kit under one lock — max is set FIRST when not
 *  already max (the targeted path's step-not-gate semantics; the BARE
 *  register machine gates on max BEFORE calling this). The effects
 *  FOLD; the geometry helpers' internal performs fold at THEIR
 *  slice. */
async function lift(wid: string, emit: Emit): Promise<HcOutcome> {
    let composed = nil;
    const algo = (await attrRaw("tags.focus.tiling.focused_frame.algorithm")) || "";
    if (algo !== "max") {
        const setMax = await emit(hcs("attr", "tags.focus.tiling.focused_frame.algorithm", "max"));
        composed = concatOutcome(composed, setMax);
    }
    const locked = await emit(hcs("lock"));
    composed = concatOutcome(composed, locked);
    try {
        const flags = await emit(hcs(
            "chain",
            ",", "attr", `clients.${wid}.fullscreen`, "off",
            ",", "attr", `clients.${wid}.pseudotile`, "off",
        ));
        composed = concatOutcome(composed, flags);
        // record the PRE-LIFT floating geometry (the un-float moments
        // revert to it — the pseudo-fullscreen lift never clobbers the
        // window's remembered float size)
        const preGeo = (await attrRaw(`clients.${wid}.floating_geometry`)) || "";
        if (GEO_RE.test(preGeo)) {
            const rec = await emit(hcs("setenv", `PF_FLOAT_GEO_${wid}`, preGeo));
            composed = concatOutcome(composed, rec);
        }
        const floatOn = await emit(hcs("attr", `clients.${wid}.floating`, "on"));
        composed = concatOutcome(composed, floatOn);
        // PSEUDO-FULLSCREEN: centered in + fitted to the TAG ROOT
        // geometry — the SOLO shape: the window fills the whole tag,
        // its ORIGINAL FRAME PRESERVED (no cut, no merge).
        await placeCenteredIn(wid, "tags.focus.tiling.root.content_geometry");
        // foreground the float session (the historical hc_center tail)
        await foregroundChain(wid);
        // the lifted window vacated its tile — the FRAME IS PRESERVED
        // (the solo ruling): the emptied frame stays for the tiling
        // layout to fill again on the un-float/next tile.
        await fitTo(wid, "root");
    } finally {
        const unlocked = await emit(hcs("unlock"));
        composed = concatOutcome(composed, unlocked);
    }
    return composed;
}

/** the RESTORE legs (the cycle's un-iconify; reachable via --wid — a
 *  minimized client cannot hold focus): */
async function restore(wid: string, emit: Emit): Promise<HcOutcome> {
    let composed = nil;
    const frame = (await attrRaw(`clients.${wid}.parent_frame.index`)) || "";
    const cc = Number(
        (await attrRaw(`clients.${wid}.parent_frame.client_count`)) ?? "1");
    if (frame !== "" && cc > 1) {
        // frame holds others -> re-tile into it (the record consumed:
        // the pre-lift float size returns)
        const geo = await consumeFloatGeo(wid, emit);
        composed = concatOutcome(composed, geo);
        const a = await emit(hcs("set_attr", `clients.${wid}.floating`, "false"));
        composed = concatOutcome(composed, a);
        const b = await emit(hcs("set_attr", `clients.${wid}.minimized`, "false"));
        composed = concatOutcome(composed, b);
        const c = await emit(hcs("jumpto", wid));
        composed = concatOutcome(composed, c);
        const d = await emit(hcs("raise", wid));
        return concatOutcome(composed, d);
    }
    // empty frame -> stay floating, centered at current size
    const a = await emit(hcs("set_attr", `clients.${wid}.minimized`, "false"));
    composed = concatOutcome(composed, a);
    const b = await emit(hcs("set_attr", `clients.${wid}.floating`, "true"));
    composed = concatOutcome(composed, b);
    const c = await spawnCenter(["--wid", wid], emit);
    composed = concatOutcome(composed, c);
    const d = await emit(hcs("jumpto", wid));
    composed = concatOutcome(composed, d);
    const e = await emit(hcs("raise", wid));
    return concatOutcome(composed, e);
}

/** the TARGETED legs (the cycle's per-window machine on the --wid
 *  target — floatToggle's dispatch, the restore legs included): */
async function targeted(wid: string, emit: Emit): Promise<HcOutcome> {
    let composed = nil;
    const min = (await attr(`clients.${wid}.minimized`)) === "true";
    if (min) {
        const r = await restore(wid, emit);
        return fold(composed, r);
    }
    const flt = (await attr(`clients.${wid}.floating_effectively`)) === "true";
    const foc = (await attrRaw("clients.focus.winid")) || "";
    if (flt && wid !== foc) {
        // floating, unfocused -> focus + raise
        const a = await emit(hcs("jumpto", wid));
        composed = concatOutcome(composed, a);
        const b = await emit(hcs("raise", wid));
        return fold(composed, b);
    }
    if (flt) {
        // floating, focused -> iconify
        const a = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
        return fold(composed, a);
    }
    // tiled -> the max-handling + the lift
    const r = await lift(wid, emit);
    return fold(composed, r);
}

/** the SELF-RESOLVED register machine (bare $Mod-x — the PRE-MERGE
 *  floatFocus semantics, restored on the user's ruling after the merge
 *  proved greedy):
 *
 *   floating_focused FALSE: TRY the layer switch (floating_focused on;
 *     fails when no non-minimized float exists). Success -> the float
 *     layer is focused, the float STAYS floating — TERMINATE. Failure
 *     -> float the current window, but ONLY when the focused frame's
 *     layout algorithm is "max" (the GATE restored — a non-max layout
 *     gets set to max WITHOUT the lift, the old unconditional tail).
 *
 *   floating_focused TRUE (a float has focus): RETURN it to the
 *     tiling layer — un-float the focused window, reverting its
 *     floating size to the pre-lift record (the iconify swap is
 *     REVERTED; the iconify/restore legs survive on the --wid path
 *     only). */
async function selfResolved(emit: Emit): Promise<HcOutcome> {
    let composed = nil;
    const tag = (await attrRaw("tags.focus.name")) || "";
    const ff = (await attrRaw("tags.focus.floating_focused")) || "false";

    if (ff !== "true") {
        // try the layer switch (the write IS the switch — it succeeds
        // only when a non-minimized float exists)
        const switchAttempt = await emit(hcs("attr", "tags.focus.floating_focused", "on"));
        if (switchAttempt.ok) {
            return switchAttempt; // the float layer is focused; the float stays floating
        }
        composed = concatOutcome(composed, switchAttempt);

        // the switch failed (no float to focus): the lift — but ONLY
        // in the max layout (the pre-merge gate)
        const algo = (await attrRaw("tags.focus.tiling.focused_frame.algorithm")) || "";
        if (algo === "max") {
            const wid = (await attrRaw("clients.focus.winid")) || "";
            if (wid !== "") {
                const lifted = await lift(wid, emit);
                return fold(composed, lifted);
            }
        }
        // the unconditional max tail (a non-max layout gets set to max
        // WITHOUT the lift — the pre-merge behavior)
        const tailSet = await emit(hcs("attr", "tags.focus.tiling.focused_frame.algorithm", "max"));
        return fold(composed, tailSet);
    }

    // a float has focus: return it to the tiling layer — the un-float
    // with the pre-lift geometry revert, then the register off
    const orig = (await attrRaw("clients.focus.winid")) || "";
    if (orig !== "") {
        const geo = await consumeFloatGeo(orig, emit);
        composed = concatOutcome(composed, geo);
        const un = await unfloatWid(orig, emit);
        composed = fold(composed, un);
    }
    const off = await emit(hcs("attr", "tags.focus.floating_focused", "off"));
    return fold(composed, off);
}

/** the merged $Mod-x machine. widArg: the targeted cycle (--wid); bare:
 *  the register machine. The caller chooses the emit surface (the
 *  legacy default performs in place). */
export async function focusCycle(
    widArg?: string,
    emit: Emit = performEmit,
): Promise<HcOutcome> {
    if (widArg !== undefined && widArg !== "") {
        return await targeted(widArg, emit);
    }
    return await selfResolved(emit);
}

// floatFlagsChain is not used here — the fold lives in tile's insert;
// the cycle's lift writes its own chain.

// ── the fold local: the composed carrier + the step ─────────────────
function fold(composed: HcOutcome, done: HcOutcome): HcOutcome {
    return {
        ok: composed.ok && done.ok,
        calls: [...composed.calls, ...done.calls],
        failures: [...composed.failures, ...done.failures],
    };
}

// the re-export (the consumers import the Emit type from here too):
export type { HcCall, HcOutcome };
