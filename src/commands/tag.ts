// src/commands/tag.ts — the LABEL verb (the rewire: tag <window> with
// <label|index> — the window moves to that workspace; hlwm's tag is
// both the workspace concept and the client property, so labeling is
// causal):
//
//   herbctl tag [winid] <label|index>
//
//   winid        positional 0x… or --wid (default: the focused window)
//   label        an existing tag is the destination; an unknown name is
//                allocated first (named allocation is purposeful — the
//                unnamed bare allocation is retired with the noun)
//   index        a list_tags POSITION (1-based) names the destination
//   (omitted)    the tags picker prompts; refused → the argument-required
//                shape, exit 2 (the ARGS contract, enforced at last)
//
// The machine lives in lib/allocate.js (tagWindow); the grammar in
// args/grammar.js (tagDecl — this file's bunli schema is its literal
// mirror; the structure test pins it).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { argFailReason, promptValue } from "../lib/args.js";
import { resolveLine } from "../args/model.js";
import { tagDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "tag" as never,
    description: "tag [winid] <label|index> — label the window; it moves to that workspace",
    options: {
        wid: option(z.string().optional(), {
            description: "the window to act on (positional 0x… or --wid; default: the focused one)",
            short: "w",
        }),
    },
    // the binding: resolveLine + the tags prompt (refusal → the fail
    // shape), then the executor tensor — the machine runs through the
    // Runner (the exit-code semantics live there)
    handler: async ({ flags, positional }) => {
        const { line, missing } = resolveLine(tagDecl, positional, flags);
        // the destination: the tags picker prompts for a missing label
        if (missing.some((m) => m.name === "label")) {
            const label = await promptValue(
                {
                    name: "label",
                    description: "the workspace label (a tag name or its position)",
                    source: "tags",
                    promptTitle: "tag the window with",
                },
                "tag",
            );
            if (label === null) {
                console.error(argFailReason("label", "tag"));
                process.exit(2);
            }
            line.subjects.label = label;
        }
        return execute({
            verb: "tag",
            subject: line.subjects.label,
            subjects: line.subjects,
            switches: line.switches,
            machine: tagDecl.machine,
        });
    },
});
