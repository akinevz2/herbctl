// src/commands/remove.ts — the TAG-REMOVAL surface (the rewire: remove
// devolves to operating on tags only; the window machines moved to
// vanish — --force is the layered close and the orchestrator guard
// rides with it; the or-remove machine stays in lib/chains.ts for
// vanish --focused; --tiling pruned as bogus):
//
//   herbctl remove [tag]     close the tag (its clients move to the
//                            first other tag); the prompt's blank is
//                            the focused one
//   remove --unused          remove ALL empty tags (the renamed
//                            --cleanup; --cleanup still answers)
//
// The machines live in lib/allocate.js (freeTag/closeEmptyTags); the
// grammar in args/grammar.js (removeDecl).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { argFailReason, promptValue } from "../lib/args.js";
import { resolveLine } from "../args/model.js";
import { removeDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "remove" as never,
    description: "remove [tag] — close the tag (its clients move to the first other tag)",
    options: {
        unused: option(z.boolean().default(false), {
            description: "remove ALL empty tags",
            short: "u",
            argumentKind: "flag" as const,
        }),
        cleanup: option(z.boolean().default(false), {
            description: "remove ALL empty tags (the retired name; use --unused)",
            short: "c",
            argumentKind: "flag" as const,
        }),
    },
    // the binding: resolveLine + the tags prompt (refusal → the fail
    // shape), then the executor tensor — the mode flag is the subject
    // axis when set, the tag tail otherwise; the machine runs through
    // the Runner (the exit-code semantics live there)
    handler: async ({ flags, positional }) => {
        const { line, missing } = resolveLine(removeDecl, positional, flags);
        if (missing.some((m) => m.name === "tag")) {
            const tag = await promptValue(
                {
                    name: "tag",
                    description: "the tag to close",
                    source: "tags",
                    blank: "current",
                    promptTitle: "tag to close",
                },
                "remove",
            );
            if (tag === null) {
                console.error(argFailReason("tag", "remove"));
                process.exit(2);
            }
            line.subjects.tag = tag;
        }
        return execute({
            verb: "remove",
            subject: line.switches.unused || line.switches.cleanup
                ? "--unused"
                : line.subjects.tag,
            subjects: line.subjects,
            switches: line.switches,
            machine: removeDecl.machine,
        });
    },
});
