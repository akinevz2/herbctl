// src/commands/tile.ts — closest-empty-frame navigation + tiling (the
// migrated hc_tile / polyframes tile). tile() is its own single-lock
// machine (search/split/focus, the destination window ends up
// focused); the un-float is the FOLDED chain (fullscreen ,
// pseudotile , floating off — the move --to-tiling fold).
// --foreground STRIPPED (the rewire ruling): the float-session
// foreground chain lives on the focus verb, where the register write
// is coherent.
//
// The machine lives in lib/tile.js; the grammar in args/grammar.js
// (tileDecl — this file's bunli schema is its literal mirror).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { resolveLine } from "../args/model.js";
import { tileDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "tile" as never,
    description: "tile [winid] — place the window into its tag's tiling tree (the anti-float landing)",
    options: {
        wid: option(z.string().optional(), {
            description: "the window to act on (positional 0x… or --wid; default: the focused one)",
            short: "w",
        }),
    },
    // the binding: resolveLine, then the executor tensor — the machine
    // runs through the Runner (the exit-code semantics live there)
    handler: async ({ flags, positional }) => {
        const { line } = resolveLine(tileDecl, positional, flags);
        return execute({
            verb: "tile",
            subject: line.subjects.winid,
            subjects: line.subjects,
            switches: line.switches,
            machine: tileDecl.machine,
        });
    },
});
