// src/commands/remove.ts — the $Mod-q surface (the migrate: the
// layered close machine — was vanish --force — is the BARE body; the
// vanish targeted legs are adopted; the tag tail survives):
//
//   herbctl remove           the LAYERED CLOSE: a floating window
//                            closes; the frame holds windows -> the
//                            frame's window closes; the frame is
//                            empty -> the frame removes; the frame
//                            AND tag are empty -> use_previous + the
//                            tag removes; the orchestrator guard
//                            refuses when the focused window IS the
//                            orchestrator (this verb closes windows)
//   remove --wid 0x…/-w      the layered cascade on an explicit
//                            window: jumpto + close_and_remove
//   remove <tag>             close that tag (its clients move to the
//                            first other tag)
//   remove --interactive/-i  prompt for the tag (the tags picker;
//                            blank: the current one; refusal exits 2)
//   remove --free/-f         remove ALL empty tags
//   remove --from-view/-F    the targeted minimize (an empty focused
//                            frame is removed)
//   remove --dismiss/-d      the targeted TOGGLE (the polyframes
//                            middle click)
//
// The machines live in lib/removal.js (removeLayered), lib/allocate.js
// (closeEmptyTags/freeTag), lib/minimize.js (targetedMinimize),
// lib/imperatives.js (dismissWindow); the grammar in args/grammar.js
// (removeDecl — this file's bunli schema is its literal mirror; the
// structure test pins it).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { argFailReason, promptValue } from "../lib/args.js";
import { resolveLine } from "../args/model.js";
import { removeDecl } from "../args/grammar.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "remove" as never,
    description: "remove — bare: the layered close (the $Mod-q machine); --wid: the cascade on an explicit window; <tag>: close that tag",
    options: {
        wid: option(z.string().optional(), {
            description: "winid — the window to act on (positional 0x… or --wid; default: the focused one)",
            short: "w",
        }),
        free: option(z.boolean().default(false), {
            description: "remove ALL empty tags",
            short: "f",
            argumentKind: "flag" as const,
        }),
        "from-view": option(z.boolean().default(false), {
            description: "remove the window from view — the targeted minimize (an empty"
                + " focused frame is removed); --wid wins over the flags",
            short: "F",
            argumentKind: "flag" as const,
        }),
        dismiss: option(z.boolean().default(false), {
            description: "the targeted TOGGLE — minimized: unminimize + float + center;"
                + " tiling unfocused: minimize + remove the emptied frame (focus"
                + " handed back); needs --wid or targets the focused window",
            short: "d",
            argumentKind: "flag" as const,
        }),
        interactive: option(z.boolean().default(false), {
            description: "prompt for the tag to close (the tags picker; blank: the current one)",
            short: "i",
            argumentKind: "flag" as const,
        }),
    },
    // the binding: resolveLine + the tags prompt under --interactive
    // (refusal → the fail shape), then the executor tensor — the
    // machine runs through the Runner (the exit-code semantics live
    // there)
    handler: async ({ flags, positional }) => {
        const { line, missing } = resolveLine(removeDecl, positional, flags);
        // the tag prompt fires ONLY under --interactive (the bare body
        // is the layered close — no prompting)
        if (line.switches.interactive && missing.some((m) => m.name === "tag")) {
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
            subject: line.subjects.winid ?? line.subjects.tag
                ?? (line.switches.free ? "--free" : undefined),
            subjects: line.subjects,
            switches: line.switches,
            machine: removeDecl.machine,
        });
    },
});
