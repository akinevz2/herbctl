// src/lib/removal.ts — the layered close machines (moved from the old
// remove verb with the rewire; vanish --force carries them — the
// orchestrator guard rides in the verb surface). The standalone
// remove --tiling surface was pruned as bogus; closeTiling survives as
// the layered close's "frame holds windows" leg.

import { attr, hc } from "./hc.js";
import { freeTag } from "./allocate.js";

/** ONLY the tiling layer: the focused FRAME's window closes, floats
 *  untouched (the $ModShift-q machine's core). */
export async function closeTiling(): Promise<void> {
    const ff = (await attr("tags.focus.floating_focused")) ?? "false";
    if (ff === "true") return; // a float has focus: untouched
    const wid = (await attr("clients.focus.winid")) ?? "";
    if (wid === "") return; // nothing focused: fail soft
    await hc("close");
}

/** the LAYERED removal (the frame/tag-aware collapse — was
 *  remove --frame, now vanish --force, "to close instead of
 *  minimizing"):
 *
 *      a floating window -> close it
 *      the frame empty   -> remove the frame
 *      the frame holds windows
 *                        -> close the frame's window
 *      the frame AND the tag empty
 *                        -> use_previous + remove the tag
 *                           (the anti-pollution cascade)
 */
export async function removeLayered(): Promise<void> {
    const ff = (await attr("tags.focus.floating_focused")) ?? "false";
    const wid = (await attr("clients.focus.winid")) ?? "";
    if (ff === "true" && wid !== "") {
        // a FLOATING window: close it
        await hc("close", wid);
        return;
    }
    const wcount = (await attr("tags.focus.curframe_wcount")) ?? "0";
    if (wcount !== "0") {
        // the frame holds windows: close the frame's window
        await closeTiling();
        return;
    }
    const clients = (await attr("tags.focus.client_count")) ?? "0";
    if (clients === "0") {
        // the frame AND the tag are empty: use_previous + remove the
        // tag (its name is read BEFORE the view moves)
        const tag = (await attr("tags.focus.name")) ?? "";
        await hc("use_previous");
        if (tag !== "") await freeTag(tag);
        return;
    }
    // the frame is empty, the tag holds clients elsewhere: remove the
    // frame
    await hc("remove");
}
