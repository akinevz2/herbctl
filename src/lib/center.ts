// src/commands/center.ts — centered floating geometry (the migrated
// hc_center). Bare: the ATOMIC move — place the focused window
// centered (size-preserving) in the target rect, nothing else.
// Modifiers compose the layer state around it:
//   --to-float    float the window on first (idempotent when already
//                 floating — the old hc_center float-first behavior)
//   --foreground  bring the window to the FOREGROUND of the float
//                 session after: floating_focused on + jumpto +
//                 bring — the historical closing chain
//   --wid 0x…     center THAT window within its OWN parent frame
//                 instead (-w short; no float toggling — old
//                 centerInFrame semantics; modifiers still apply)
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { attr } from "./hc.js";
import { centerWindowInOwnFrame, placeCenteredIn } from "./geometry.js";
import { autoFloatOrSkip, floatingOnlyOption, layerMods, layerOptions, withLayerMods } from "./layers.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "center" as never,
    description: "Center the focused window",
    options: {
        wid: option(z.string().optional(), {
            description:
                "Center THIS specific window within its OWN parent frame instead of the focused one (old centerInFrame semantics; no float toggling)",
            short: "w",
        }),
        ...floatingOnlyOption,
        ...layerOptions,
    },
    // the executor tensor — the whole effectful body after the binding
    // (the float pre-layer, the geometry resolution, the placement) is
    // the machine, verbatim; the target is the subject axis
    handler: async ({ flags, positional }) => {
        const target = positional[0] ?? "root";
        return execute({
            verb: "center",
            subject: positional[0],
            subjects: { wid: flags.wid, target },
            machine: async () => {
        if ((await autoFloatOrSkip(flags)) === "skip") return 0;
        const mods = layerMods(flags);
        if (flags.wid) {
            await withLayerMods(flags.wid, mods, (wid) => centerWindowInOwnFrame(wid));
            return 0;
        }
        const geoPath = target === "frame"
            ? "tags.focus.tiling.focused_frame.content_geometry"
            : target === "root"
                ? "tags.focus.tiling.root.content_geometry"
                : null;
        if (geoPath === null) {
            throw new Error(`center: unknown target '${target}' (use frame|root)`);
        }
        const winid = await attr("clients.focus.winid");
        if (!winid) return 0; // no focused window: fail soft like the other helpers
        await withLayerMods(winid, mods, (wid) => placeCenteredIn(wid, geoPath));
        return 0;
            },
        });
    },
});
