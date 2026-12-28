// src/lib/imperatives.ts — the small imperative compositions shared by
// the state machines below (ports of the hc_floatx / scrollFocus
// building blocks; polyframes composes the same steps inline).
//
// THE THREADING SEAM (the stage-2 contract for the interleaved
// machines): the machines' EFFECTS compose through `emit` — the emit
// RETURNS the performed outcome and the machine FOLDS it:
//
//   const done = await emit(hcs(...));           // assigned
//   composed = concatOutcome(composed, done);    // consumed (the fold)
//
// Nothing detached; the machine RETURNS the composed outcome (its
// Err is reduced to never by the consumer's exhaustive catches). The
// caller chooses the surface:
//   runnerEmit(runner) — each step performs THROUGH the HcCallConsumer
//                        (the audit/monadic surface — the verbs pass
//                        ctx.runner)
//   performEmit        — the legacy in-place perform (still folded)
// The READS (attr/attrRaw/attrValue) stay direct (their values are
// consumed by the branch logic). Locks are steps: the pairing rides
// the sequence.

import { attr, attrRaw, attrValue, hc, helper, listClientsByTag, setAttr } from "./hc.js";
import {
    type HcCall,
    hcs,
    type HcCallConsumer,
    outcome,
    nilOutcome,
    concatOutcome,
} from "../runner/consumer.js";

/** the step emitter: performs the call and RETURNS the performed
 *  outcome — the machine folds it. */
export type Emit = (call: HcCall) => Promise<import("../runner/consumer.js").HcOutcome>;

export const nil = nilOutcome;

/** the legacy surface: the in-place perform, folded into the outcome
 *  carrier (the exit result recorded — never discarded). */
export const performEmit: Emit = async (call) => {
    const r = await hc(call.tool, ...call.args);
    return {
        ok: r !== null,
        calls: [call],
        failures: r === null ? [{ index: 0, reason: `${call.tool} failed` }] : [],
    };
};

/** the monadic surface: each step performs THROUGH the consumer. */
export const runnerEmit = (consumer: HcCallConsumer): Emit => async (call) => {
    return await consumer.consume(outcome([call]));
};

/** the fold helper: one step into the carried composition. */
export const foldStep = (
    composed: import("../runner/consumer.js").HcOutcome,
    done: import("../runner/consumer.js").HcOutcome,
): import("../runner/consumer.js").HcOutcome => concatOutcome(composed, done);

/**
 * The un-float chain shared by the float machines: fold the
 * fullscreen/pseudotile flags and write floating to `state` (off = the
 * un-float register, on = the companion-float yank). Fail-soft —
 * the source scripts wrap these in `2>/dev/null || true`.
 */
export async function floatFlagsChain(
    wid: string,
    state: "on" | "off",
    emit: Emit = performEmit,
): Promise<import("../runner/consumer.js").HcOutcome> {
    const done = await emit(hcs(
        "chain",
        ",", "attr", `clients.${wid}.fullscreen`, "off",
        ",", "attr", `clients.${wid}.pseudotile`, "off",
        ",", "attr", `clients.${wid}.floating`, state,
    ));
    return done;
}

/** consume the lift's pre-lift float-geometry record (PF_FLOAT_GEO_<wid>):
 *  restore the remembered float size to the client and clear the env —
 *  the un-float moments' invariant (the next float has the pre-lift
 *  size, never the lifted pseudo-fullscreen size). No record: nothing.
 * The composed outcome threads (the write + the unsetenv). */
export async function consumeFloatGeo(wid: string, emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    const out = (await hc("getenv", `PF_FLOAT_GEO_${wid}`))?.stdout ?? "";
    const v = out.trim();
    if (!/^\d+x\d+\+\d+\+\d+$/.test(v)) return nil;
    let composed = nil;
    const written = await setAttr(`clients.${wid}.floating_geometry`, v);
    const writeOk = written !== null && typeof written === "object";
    composed = {
        ok: writeOk,
        calls: composed.calls,
        failures: writeOk ? composed.failures
            : [{ index: 0, reason: "the geometry write refused" }],
    };
    const cleared = await emit(hcs("unsetenv", `PF_FLOAT_GEO_${wid}`));
    return foldStep(composed, cleared);
}

/**
 * Pre-scan the first VISIBLE (non-minimized) float on the focused
 * tag — the only candidate the floating layer can focus (the
 * hc_focus / hc_floatx first_float; clients.focus settles late after
 * a layer switch, so the machines resolve this UP FRONT). Returns ""
 * when the tag is unreadable or no visible float exists.
 */
export async function firstVisibleFloat(tag: string): Promise<string> {
    if (!tag) return "";
    for (const c of await listClientsByTag(tag)) {
        const floating = (await attrRaw(`clients.${c}.floating`)) || "false";
        if (floating === "true") {
            const minimized = (await attrRaw(`clients.${c}.minimized`)) || "false";
            if (minimized === "false") return c;
        }
    }
    return "";
}

/**
 * un-float a float by wid and focus it (hc_floatx's unfloat_wid): fold
 * the fullscreen/pseudotile flags, floating off, then jumpto. The
 * chain is intentionally fail-soft (2>/dev/null || true in the
 * source). The steps FOLD into the composed outcome.
 */
export async function unfloatWid(wid: string, emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    let composed = nil;
    const flags = await floatFlagsChain(wid, "off", emit);
    composed = foldStep(composed, flags);
    const jumped = await emit(hcs("jumpto", wid));
    composed = foldStep(composed, jumped);
    // the envelope sweep: the float machines' env records (the lift's
    // pre-lift geometry, the yank's step-aside hand-back) belong to
    // ONE un-float — left behind they make the NEXT lift/restore
    // revert a window the record never belonged to (the stale layer
    // state). The consumers read the records BEFORE this call.
    const geoSweep = await emit(hcs("unsetenv", `PF_FLOAT_GEO_${wid}`));
    composed = foldStep(composed, geoSweep);
    const stepSweep = await emit(hcs("unsetenv", `PF_STEPBACK_${wid}`));
    return foldStep(composed, stepSweep);
}

/**
 * Minimize a window while deliberately KEEPING its frame (the
 * scrollFocus down step of the escalation ladder — tiled windows
 * minimize without the frame-removal dance).
 */
export async function minimizeKeepFrame(wid: string, emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    return await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
}

/**
 * Prune an empty focused frame: if the tag has more than one frame and
 * the FOCUSED frame holds zero clients, remove it. Checks the focused
 * frame (not the window's parent_frame) because minimized windows lose
 * their parent_frame attribute.
 *
 * Counts are read through herbstutil's parseAttr (attrValue) — the
 * typed leaf read; the defaults match the raw-read fallbacks
 * (unreadable frame_count behaves as 1, unreadable client_count as 1).
 */
export async function removeEmptyFrame(emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    const frameCount = (await attrValue<number>("tags.focus.frame_count")) ?? 1;
    if (frameCount <= 1) return nil;
    const clients = (await attrValue<number>(
        "tags.focus.tiling.focused_frame.client_count")) ?? 1;
    if (clients < 1) {
        return await emit(hcs("remove"));
    }
    return nil;
}

/**
 * The reload composition: `herbstclient reload` (kills the bar daemons
 * — polyframes restarts with polybar), plus `reload_theme --force` when
 * the helper is found in the dots helper dir (hc.ts helperDir() — the
 * same place hc_center resolves from). The theme reload runs after the
 * WM reload so the fresh session picks up the theme, not the stale one.
 * Fail-soft: a missing helper or a failed reload resolves false — the
 * verb exits 1 (navCommand), the keybind never wedges. The composed
 * outcome threads (the theme helper result folds into the carrier).
 */
export async function reload(emit: Emit = performEmit): Promise<boolean | import("../runner/consumer.js").HcOutcome> {
    let composed = nil;
    const themeOk = await helper("reload_theme", ["--force"]);
    composed = {
        ok: themeOk,
        calls: composed.calls,
        failures: themeOk ? composed.failures
            : [{ index: 0, reason: "the theme helper missing/failed" }],
    };
    const wm = await emit(hcs("reload"));
    composed = foldStep(composed, wm);
    const hcOk = (await hc("reload")) !== null;
    composed = {
        ok: composed.ok && hcOk,
        calls: composed.calls,
        failures: hcOk ? composed.failures
            : [...composed.failures, { index: 0, reason: "the WM reload refused" }],
    };
    return composed.ok && themeOk && hcOk;
}

// ── the polyframes window machines (migrated 2026-11) ────────────────
// The bar's click semantics call these; the machines themselves are
// WM work and live here. All raw-attr reads (attrRaw) — the same
// string semantics the ported sources used.

/**
 * The center verb as a DETACHED self-spawn through the monadic surface:
 * `herbstclient spawn herbctl center ...` — the whitelist auditable
 * (the raw Bun.spawn retired with the consumed-await gate). The
 * composed outcome threads.
 */
export async function spawnCenter(args: string[], emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    return await emit(hcs("spawn", "herbctl", "center", ...args));
}

/**
 * The DISMISS machine (polyframes' middle click; `herbctl minimize
 * --dismiss`): a targeted TOGGLE —
 *   minimized        -> unminimize + float + focus (center-root when
 *                       it was floating before the minimize)
 *   tiling, focused  -> minimize
 *   tiling, unfocused-> minimize + REMOVE the emptied parent frame
 *                       (last-frame guarded) + hand focus back
 *   floating         -> minimize
 * Every effect FOLDS into the composed outcome (nothing detached).
 */
export async function dismissWindow(wid: string, emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    let composed = nil;
    const min = (await attr(`clients.${wid}.minimized`)) === "true";
    const flt = (await attr(`clients.${wid}.floating`)) === "true";

    if (min) {
        // Unminimize: restore and center
        const unmin = await emit(hcs("set_attr", `clients.${wid}.minimized`, "false"));
        composed = foldStep(composed, unmin);
        const flt2 = await emit(hcs("set_attr", `clients.${wid}.floating`, "true"));
        composed = foldStep(composed, flt2);
        if (flt) {
            const centered = await spawnCenter(["root"], emit);
            composed = foldStep(composed, centered);
        }
        const jumped = await emit(hcs("jumpto", wid));
        return foldStep(composed, jumped);
    }

    const active = (await attrRaw("clients.focus.winid")) || "";

    // Tiling and focused: simply minimize
    if (flt && wid === active) {
        const done = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
        return foldStep(composed, done);
    }

    // Tiling and NOT focused: remove the parent frame if it empties
    if (!flt) {
        const frameCount = Number((await attrRaw("tags.focus.frame_count")) ?? "1");
        // Last frame: cannot remove — plain minimize
        if (frameCount <= 1) {
            const done = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
            return foldStep(composed, done);
        }
        const jumped = await emit(hcs("jumpto", wid));
        composed = foldStep(composed, jumped);
        const newFrameClients = Number(
            (await attrRaw("tags.focus.curframe_wcount")) ?? "1");
        const min2 = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
        composed = foldStep(composed, min2);
        try {
            if (newFrameClients <= 1) {
                const locked = await emit(hcs("lock"));
                composed = foldStep(composed, locked);
                const removed = await emit(hcs("remove"));
                composed = foldStep(composed, removed);
            }
            if (wid !== active) {
                const back = await emit(hcs("jumpto", active));
                composed = foldStep(composed, back);
            }
        } finally {
            const unlocked = await emit(hcs("unlock"));
            composed = foldStep(composed, unlocked);
        }
        return composed;
    }

    const min3 = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
    return foldStep(composed, min3);
}

/**
 * The FLOAT-TOGGLE cycle machine (polyframes' alt click;
 * `herbctl float --toggle`):
 *   minimized           -> unminimize into its frame (frame holds
 *                           others: re-tile; frame empty: stay float,
 *                           centered at current size)
 *   floating, unfocused -> focus + raise
 *   floating, focused   -> minimize
 *   tiled               -> float + raise
 * Every effect FOLDS into the composed outcome (nothing detached);
 * the lock/unlock pairing rides the sequence (the finally).
 */
export async function floatToggle(wid: string, emit: Emit = performEmit): Promise<import("../runner/consumer.js").HcOutcome> {
    let composed = nil;
    const locked = await emit(hcs("lock"));
    composed = foldStep(composed, locked);
    try {
        const min = (await attr(`clients.${wid}.minimized`)) === "true";
        const flt = (await attr(`clients.${wid}.floating_effectively`)) === "true";
        const foc = (await attrRaw("clients.focus.winid")) || "";

        if (min) {
            const frame = (await attrRaw(`clients.${wid}.parent_frame.index`)) || "";
            const cc = Number(
                (await attrRaw(`clients.${wid}.parent_frame.client_count`)) ?? "1");
            if (frame !== "" && cc > 1) {
                // frame holds others -> re-tile into it
                const a = await emit(hcs("set_attr", `clients.${wid}.floating`, "false"));
                composed = foldStep(composed, a);
                const b = await emit(hcs("set_attr", `clients.${wid}.minimized`, "false"));
                composed = foldStep(composed, b);
                const c = await emit(hcs("jumpto", wid));
                composed = foldStep(composed, c);
                const d = await emit(hcs("raise", wid));
                return foldStep(composed, d);
            }
            // empty frame -> stay floating, centered at current size
            const a = await emit(hcs("set_attr", `clients.${wid}.floating`, "true"));
            composed = foldStep(composed, a);
            const b = await emit(hcs("set_attr", `clients.${wid}.minimized`, "false"));
            composed = foldStep(composed, b);
            const c = await spawnCenter(["--wid", wid], emit);
            composed = foldStep(composed, c);
            const d = await emit(hcs("jumpto", wid));
            composed = foldStep(composed, d);
            const e = await emit(hcs("raise", wid));
            return foldStep(composed, e);
        } else if (flt && wid !== foc) {
            const a = await emit(hcs("jumpto", wid));
            composed = foldStep(composed, a);
            const b = await emit(hcs("raise", wid));
            return foldStep(composed, b);
        } else if (flt) {
            const a = await emit(hcs("set_attr", `clients.${wid}.minimized`, "true"));
            return foldStep(composed, a);
        }
        const a = await emit(hcs("set_attr", `clients.${wid}.floating`, "true"));
        composed = foldStep(composed, a);
        const b = await emit(hcs("raise", wid));
        return foldStep(composed, b);
    } finally {
        const unlocked = await emit(hcs("unlock"));
        composed = foldStep(composed, unlocked);
    }
}

/**
 * The GROUP-CYCLE focus step (polyframes' scroll cycle core;
 * `herbctl focus --frame <left|right>`): focus the previous/next
 * member of the window's (frame, class) group — the attr-tree order,
 * wraparound. A single-member group is a no-op. The bar's escalation
 * ladder and switcher branches stay presentation-side.
 */
export async function focusFrameStep(
    wid: string,
    dir: "left" | "right",
    emit: Emit = performEmit,
): Promise<import("../runner/consumer.js").HcOutcome> {
    const frame = (await attrRaw(`clients.${wid}.parent_frame.index`)) || "";
    const cls = (await attrRaw(`clients.${wid}.class`)) || "";
    const tag = (await attrRaw(`clients.${wid}.tag`)) || "";
    if (frame === "") return nil;
    const wids = await listClientsByTag(tag);
    const members: string[] = [];
    for (const w of wids) {
        if (w === wid) { members.push(w); continue; }
        const pf = (await attrRaw(`clients.${w}.parent_frame.index`)) || "";
        if (pf !== frame) continue;
        const c = (await attrRaw(`clients.${w}.class`)) || "";
        if (c !== cls) continue;
        members.push(w);
    }
    if (members.length <= 1) return nil;
    const pos = members.indexOf(wid);
    const target = dir === "right"
        ? members[(pos + 1) % members.length]
        : members[(pos - 1 + members.length) % members.length];
    if (target && target !== wid) return await emit(hcs("jumpto", target));
    return nil;
}
