// src/commands/vanish.ts — the vanished-window surface (the renamed
// minimize; the rewire ruling: minimize → vanish, and remove --frame's
// layered close moves here as --force — "to close instead of
// minimizing"; the orchestrator guard rides with the machine):
//
//   herbctl vanish              the minimize machine — minimize the
//                               focused client; an EMPTY focused frame
//                               hands off to the hidden picker (the
//                               mod-g machine, lib/hidden.ts)
//   vanish --force              the LAYERED CLOSE (was remove --frame):
//                               a floating window -> close it; the
//                               frame empty -> remove the frame; the
//                               frame holds windows -> close the
//                               frame's window; the frame AND the tag
//                               empty -> use_previous + remove the tag
//   vanish --focused            the TARGETED machine bare — minimize
//                               the focused client, or close_or_remove
//                               the empty focused frame (the
//                               hc_minimize idiom)
//   --wid/-c/-f                 the targeted machine against an
//                               explicit winid / the selected tiling
//                               client / the focused float
//   --dismiss/-d                the targeted TOGGLE (the migrated
//                               polyframes middle click)
//
// The machines live in lib/minimize.js (targetedMinimize),
// lib/chains.js (minimizeOrPicker), lib/removal.js (removeLayered),
// lib/imperatives.js (dismissWindow); the grammar in args/grammar.js
// (vanishDecl — this file's bunli schema is its literal mirror; the
// structure test pins it).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { resolveLine } from "../args/model.js";
import { vanishDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "vanish" as never,
    description: "vanish — minimize the focused client (empty frame: the hidden picker); --force: the layered close",
    options: {
        wid: option(z.string().optional(), {
            description: "the window to act on (positional 0x… or --wid; default: the focused one)",
            short: "w",
        }),
        force: option(z.boolean().default(false), {
            description: "close instead of minimizing: the layered close (a floating window"
                + " closes, the emptied frame is removed, an emptied tag hands to"
                + " use_previous + remove)",
            argumentKind: "flag" as const,
        }),
        focused: option(z.boolean().default(false), {
            description: "the targeted machine bare — minimize the focused client, or"
                + " close_or_remove the empty focused frame (the hc_minimize idiom)",
            short: "F",
            argumentKind: "flag" as const,
        }),
        "frame-selected": option(z.boolean().default(false), {
            description: "target the selected client of the current tiling frame",
            short: "c",
            argumentKind: "flag" as const,
        }),
        float: option(z.boolean().default(false), {
            description: "target the focused floating window",
            short: "f",
            argumentKind: "flag" as const,
        }),
        dismiss: option(z.boolean().default(false), {
            description: "the targeted TOGGLE — minimized: unminimize + float + center; tiling"
                + " unfocused: minimize + remove the emptied frame (focus handed"
                + " back); needs --wid or targets the focused window",
            short: "d",
            argumentKind: "flag" as const,
        }),
    },
    // the binding: resolveLine, then the executor tensor — the machine
    // runs through the Runner (the exit-code semantics live there)
    handler: async ({ flags, positional }) => {
        const { line } = resolveLine(vanishDecl, positional, flags);
        return execute({
            verb: "vanish",
            subject: line.subjects.winid,
            subjects: line.subjects,
            switches: line.switches,
            machine: vanishDecl.machine,
        });
    },
});
