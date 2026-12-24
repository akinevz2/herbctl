// src/commands/focus.ts — the float-session focus manager (the $Mod-x
// machine; reparented from `float focus`) + the GROUP-CYCLE step
// (`--frame <left|right>` — focus the previous/next member of the
// window's (frame, class) group; the migrated polyframes scroll cycle
// core) + the FOREGROUND chain (--foreground — the rewire: the switch
// moved here, where the register write is coherent) + the TARGETED
// cycle (--wid: the float cycle's per-window legs — the bare machine
// is the PRE-MERGE register semantics, restored on the user's ruling
// after the merge proved greedy: the layer switch, the max-GATED
// lift, the un-float restore).
//
// The machines live in lib/focus-cycle.js (the register machine +
// the targeted cycle), lib/layers.js (foregroundChain),
// lib/imperatives.js (focusFrameStep); the grammar in args/grammar.js
// (liftDecl — this file's bunli schema is its literal mirror).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { resolveLine } from "../args/model.js";
import { liftDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "lift" as never,
    description: "lift — the float register machine (the float layer switch, the max-gated lift, the un-float restore; --wid: the targeted cycle)",
    options: {
        wid: option(z.string().optional(), {
            description: "the window to act on (positional 0x… or --wid; default: the focused one)",
            short: "w",
        }),
        frame: option(z.enum(["left", "right"]).optional(), {
            description:
                "step focus to the previous/next member of the window's (frame, class) group (default window: the focused one)",
            short: "m",
        }),
        foreground: option(z.boolean().default(false), {
            description:
                "the float-session foreground chain: try floating_focused on + jumpto + bring (default window: the focused one)",
            argumentKind: "flag" as const,
        }),
    },
    // the binding: resolveLine, then the executor tensor — the machine
    // runs through the Runner (the exit-code semantics live there)
    handler: async ({ flags, positional }) => {
        const { line } = resolveLine(liftDecl, positional, flags);
        return execute({
            verb: "focus",
            subject: line.subjects.direction,
            subjects: line.subjects,
            switches: line.switches,
            machine: liftDecl.machine,
        });
    },
});
