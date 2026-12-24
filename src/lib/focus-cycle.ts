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
// DELTAS from the pre-merge machines — REVERTED on the bare machine
// per the user's ruling (the merge proved greedy):
//   - the lift is gated on the max layout again
//   - the register-TRUE branch un-floats + reverts again
//   - $Mod-t's empty-frame branch lost the record consumption again
//     (it was never there pre-merge; the revert lives in Mod-x's
//     un-float branch)

import { attr, attrRaw, hc } from "./hc.js";
import {
    consumeFloatGeo,
    firstVisibleFloat,
    spawnCenter,
    unfloatWid,
} from "./imperatives.js";
import { fitTo, placeCenteredIn } from "./geometry.js";
import { foregroundChain } from "./layers.js";

const GEO_RE = /^\d+x\d+\+\d+\+\d+$/;

/** the LIFT: the full kit under one lock — max is set FIRST when not
 *  already max (the targeted path's step-not-gate semantics; the BARE
 *  register machine gates on max BEFORE calling this). */
async function lift(wid: string): Promise<void> {
    const algo = (await attrRaw("tags.focus.tiling.focused_frame.algorithm")) || "";
    if (algo !== "max") {
        await hc("attr", "tags.focus.tiling.focused_frame.algorithm", "max");
    }
    await hc("lock");
    try {
        await hc(
            "chain",
            ",", "attr", `clients.${wid}.fullscreen`, "off",
            ",", "attr", `clients.${wid}.pseudotile`, "off",
        );
        // record the PRE-LIFT floating geometry (the un-float moments
        // revert to it — the pseudo-fullscreen lift never clobbers the
        // window's remembered float size)
        const preGeo = (await attrRaw(`clients.${wid}.floating_geometry`)) || "";
        if (GEO_RE.test(preGeo)) {
            await hc("setenv", `PF_FLOAT_GEO_${wid}`, preGeo);
        }
        await hc("attr", `clients.${wid}.floating`, "on");
        // PSEUDO-FULLSCREEN: centered in + fitted to the FOCUSED FRAME
        // content geometry — a SINGLE-FRAME tag's frame IS the root, so
        // this is the root-maximization (the exact tag dimensions,
        // decorations accounted: the content box hlwm draws the deco
        // around). Multi-frame tags frame-maximize the window's OWN
        // frame instead.
        await placeCenteredIn(wid, "tags.focus.tiling.focused_frame.content_geometry");
        // foreground the float session (the historical hc_center tail)
        await foregroundChain(wid);
        // the lifted window vacated its tile — when the focused frame
        // reads zero clients now, close it (removes the split)
        const vcc = (await attrRaw("tags.focus.tiling.focused_frame.client_count")) || "1";
        if (vcc === "0") {
            await hc("remove");
        }
        await fitTo(wid, "root");
    } finally {
        await hc("unlock");
    }
}

/** the RESTORE legs (the cycle's un-iconify; reachable via --wid — a
 *  minimized client cannot hold focus): */
async function restore(wid: string): Promise<void> {
    const frame = (await attrRaw(`clients.${wid}.parent_frame.index`)) || "";
    const cc = Number(
        (await attrRaw(`clients.${wid}.parent_frame.client_count`)) ?? "1");
    if (frame !== "" && cc > 1) {
        // frame holds others -> re-tile into it (the record consumed:
        // the pre-lift float size returns)
        await consumeFloatGeo(wid);
        await hc("set_attr", `clients.${wid}.floating`, "false");
        await hc("set_attr", `clients.${wid}.minimized`, "false");
        await hc("jumpto", wid);
        await hc("raise", wid);
        return;
    }
    // empty frame -> stay floating, centered at current size
    await hc("set_attr", `clients.${wid}.minimized`, "false");
    await hc("set_attr", `clients.${wid}.floating`, "true");
    spawnCenter(["--wid", wid]);
    await hc("jumpto", wid);
    await hc("raise", wid);
}

/** the TARGETED legs (the cycle's per-window machine on the --wid
 *  target — floatToggle's dispatch, the restore legs included): */
async function targeted(wid: string): Promise<void> {
    const min = (await attr(`clients.${wid}.minimized`)) === "true";
    if (min) {
        await restore(wid);
        return;
    }
    const flt = (await attr(`clients.${wid}.floating_effectively`)) === "true";
    const foc = (await attrRaw("clients.focus.winid")) || "";
    if (flt && wid !== foc) {
        // floating, unfocused -> focus + raise
        await hc("jumpto", wid);
        await hc("raise", wid);
        return;
    }
    if (flt) {
        // floating, focused -> iconify
        await hc("set_attr", `clients.${wid}.minimized`, "true");
        return;
    }
    // tiled -> the max-handling + the lift
    await lift(wid);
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
async function selfResolved(): Promise<void> {
    const tag = (await attrRaw("tags.focus.name")) || "";
    const ff = (await attrRaw("tags.focus.floating_focused")) || "false";

    if (ff !== "true") {
        // try the layer switch (the write IS the switch — it succeeds
        // only when a non-minimized float exists)
        if ((await hc("attr", "tags.focus.floating_focused", "on")) !== null) {
            return; // the float layer is focused; the float stays floating
        }

        // the switch failed (no float to focus): the lift — but ONLY
        // in the max layout (the pre-merge gate)
        const algo = (await attrRaw("tags.focus.tiling.focused_frame.algorithm")) || "";
        if (algo === "max") {
            const wid = (await attrRaw("clients.focus.winid")) || "";
            if (wid !== "") await lift(wid);
        }
        // the unconditional max tail (a non-max layout gets set to max
        // WITHOUT the lift — the pre-merge behavior)
        await hc("attr", "tags.focus.tiling.focused_frame.algorithm", "max");
        return;
    }

    // a float has focus: return it to the tiling layer — the un-float
    // with the pre-lift geometry revert, then the register off
    const orig = (await attrRaw("clients.focus.winid")) || "";
    if (orig !== "") {
        await consumeFloatGeo(orig);
        await unfloatWid(orig);
    }
    await hc("attr", "tags.focus.floating_focused", "off");
}

/** the merged $Mod-x machine. widArg: the targeted cycle (--wid); bare:
 *  the register machine. */
export async function focusCycle(widArg?: string): Promise<void> {
    if (widArg !== undefined && widArg !== "") {
        await targeted(widArg);
        return;
    }
    await selfResolved();
}

// floatFlagsChain is not used here — the fold lives in tile's insert;
// the cycle's lift writes its own chain.
