// src/lib/float-unfocus.ts — float-unfocus: the $Mod-x command
// (herbctl v1.4.0; hc_floatx, the old $Mod-x register, moves to
// $ModCtrl-x):
//
//   floating_focused TRUE (a float holds focus):
//     focused tiling frame EMPTY (curframe_wcount = 0) -> UN-FLOAT the
//       focused float into it (the register chain: fullscreen/
//       pseudotile/floating off — no jumpto, the window is already
//       focused; hlwm tracks the register on un-float).
//     otherwise -> focus the TILING layer (floating_focused off) —
//       the float stays floating, untouched.
//
//   floating_focused FALSE (the tiling layer owns focus):
//     the focused tiling window — captured first — becomes a small
//       companion float UNCONDITIONALLY. Sizing runs BEFORE the
//       corner move: hc_resize frame stretches the fresh float
//       deco-flush onto its old tile rect (the tiled size), then any
//       dimension larger than half the work area comes DOWN to half
//       (never up — smaller windows keep their adopted size), and the
//       capped rect is re-issued flush in the top-left corner (content
//       rect inset by the theme.floating deco margins — the
//       deterministic margin source; the live decoration read races
//       hlwm's async float-deco apply).
//     a pre-existing float (the pre-scanned wid) -> recall it: focus
//       ONLY, no un-float — floating_focused on, jumpto, then
//       hc_center root.
//     no pre-existing float -> the companion IS the float session's
//       focus: floating_focused on (the yank convention), no jumpto,
//       no centering.
//
// Fail-soft everywhere; no script-level lock (hc_center takes its own
// reference-counted WM lock — the hc_focus header convention).

import { attr, attrRaw, hc, helper } from "./hc.js";
import { placeCenteredIn } from "./geometry.js";
import { setAttr } from "./hc.js";
import { firstVisibleFloat, floatFlagsChain } from "./imperatives.js";

export async function floatUnfocus(): Promise<void> {
    const tag = await attrRaw("tags.focus.name");
    const floatWid = await firstVisibleFloat(tag);

    const ff = (await attrRaw("tags.focus.floating_focused")) || "false";

    if (ff === "true") {
        // a float has focus. clients.focus may lag a settle-tick —
        // fall back to the pre-scanned wid (the floatFocus pattern).
        let wid = await attrRaw("clients.focus.winid");
        if (!wid) wid = floatWid;
        const cwc = (await attrRaw("tags.focus.curframe_wcount")) || "1";
        if (cwc === "0" && wid) {
            // un-float the focused float into the empty focused frame.
            await floatFlagsChain(wid, "off");
            return;
        }
        // populated focused frame: hand focus to the tiling layer —
        // the float stays floating, untouched.
        await hc("attr", "tags.focus.floating_focused", "off");
        return;
    }

    // the tiling layer owns focus: the focused tiling window —
    // captured before anything moves focus — becomes a small companion
    // float UNCONDITIONALLY (the old ordering ran it only after a
    // successful recall, which made the key a silent no-op on a tag
    // without floats). Sizing runs BEFORE the corner move: hc_resize
    // frame first stretches the fresh float deco-flush onto its old
    // tile rect (the size the window had while tiled), then any
    // dimension LARGER than half the work area comes DOWN to half
    // (never up — a window already smaller than a quarter of the
    // screen keeps its adopted size), and the capped rect is re-issued
    // flush in the top-left corner. The content rect is inset by the
    // floating deco margins (theme.floating reads, the deterministic
    // margin source: the live decoration read races hlwm's async
    // float-deco apply) so the WINDOW's x/y offsets are zero, borders
    // and title included.
    const tilingWid = await attrRaw("clients.focus.winid");
    if (tilingWid) {
        // SINGLE-WRITE companion (the flash fix + no double resize):
        // the FINAL corner rect is computed from the TILED content
        // geometry (live while tiled — no float-first resizeFill), any
        // dimension larger than half the work area comes DOWN to half
        // (never up — smaller windows keep their adopted size), and
        // the rect is anchored flush in the top-left corner (inset by
        // the theme.floating deco margins — the deterministic margin
        // source; the live decoration read races hlwm's async
        // float-deco apply). PRE-SET before the float-on: the first
        // floating paint already sits in the corner — one resize, no
        // fill-then-cap repaint.
        const rootGeom = await attrRaw("tags.focus.tiling.root.content_geometry");
        const rm = rootGeom.match(/^(\d+)x(\d+)([+-]\d+)([+-]\d+)$/);
        const geo = await attrRaw(`clients.${tilingWid}.content_geometry`);
        const gm = geo.match(/^(\d+)x(\d+)/);
        let w = 0;
        let h = 0;
        if (gm) {
            w = Number(gm[1]);
            h = Number(gm[2]);
            if (rm) {
                // cap at the quarter screen — shrink-only, never grow
                w = Math.min(w, Math.floor(Number(rm[1]) / 2));
                h = Math.min(h, Math.floor(Number(rm[2]) / 2));
            }
        } else if (rm) {
            // no adopted size readable — fall back to the quarter rect
            w = Math.floor(Number(rm[1]) / 2);
            h = Math.floor(Number(rm[2]) / 2);
        }
        if (w > 0 && h > 0) {
            const numOr = (s: string, d: number): number => {
                const n = Number(s);
                return Number.isFinite(n) ? n : d;
            };
            const bw = numOr(await attrRaw("theme.floating.border_width"), 2);
            const left = Math.max(0, bw + numOr(await attrRaw("theme.floating.padding_left"), 0));
            const top = Math.max(0, bw + numOr(await attrRaw("theme.floating.padding_top"), 0)
                + numOr(await attrRaw("theme.floating.title_height"), 0)
                + numOr(await attrRaw("theme.floating.title_depth"), 0));
            // PRE-SET the corner rect, THEN float on — one paint
            await setAttr(`clients.${tilingWid}.floating_geometry`,
                `${w}x${h}+${left}+${top}`);
        }
        await floatFlagsChain(tilingWid, "on");
    }

    if (tilingWid) {
        // THE RECALL RETIRED: the old flow ALSO jumpto'd the
        // first-found float (firstVisibleFloat = enumeration order,
        // not recency) on the SAME press — the focus left the freshly
        // floated companion for an arbitrary older float ("wrong
        // client focused"). One press = the companion takes the
        // session (register: floating on + floating_focused on; the
        // corner placement is the point, no jumpto — already
        // focused); the walk to the older floats is the LIFT machine.
        await hc("attr", "tags.focus.floating_focused", "on");
        return;
    }

    // no tiling client (an empty tiling tree) and a float exists: the
    // focus moves INTO the float session — the recall belongs to THIS
    // case only.
    if (floatWid && (await hc("attr", "tags.focus.floating_focused", "on")) !== null) {
        // a pre-existing float: recall it — focus only, no un-float —
        // then center it to root. The pre-scanned wid is PRIMARY
        // (clients.focus may lag a settle-tick after the layer
        // switch); a failed layer-focus write (vanished float) skips
        // the centering — it would re-position the companion.
        await hc("jumpto", floatWid);
        await placeCenteredIn(floatWid, "tags.focus.tiling.root.content_geometry");
    }
}
