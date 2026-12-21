// src/commands/rotate.ts
// (see src/lib/chains.ts for the port and the source binding). The
// only nav verb with flags: --focus forces the focus/skip branch,
// --smart[=N] reverses the rotate condition (rotate N or more frames,
// cycle backwards below — the $ModCtrl-c complement; bare --smart
// means N=3, which the parser delivers as the literal "true" — the
// preprocess folds it to the default threshold).
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { rotateTree, type RotateTreeMode } from "../lib/chains.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "rotate" as never,
    description: "rotate the frame tree",
    options: {
        focus: option(z.boolean().default(false), {
            description: "Force the focus/cycle branch (never rotate)",
            argumentKind: "flag",
        }),
        smart: option(
            z.preprocess(
                (v) => (v === "true" ? 3 : v),
                z.coerce.number().optional(),
            ),
            {
                description:
                    "Rotate frame_count >= N frames, cycle backwards below (default 3)",
                argumentKind: "flag",
            },
        ),
    },
    // the executor tensor — the mode is the subject axis, the threshold
    // rides the subjects; rotateTree's false resolves to the exit code
    // 1 (the runner exits)
    handler: async ({ flags }) => {
        const mode: RotateTreeMode =
            flags.smart !== undefined ? "smart" : flags.focus ? "focus" : "auto";
        return execute({
            verb: "rotate",
            subject: mode === "auto" ? undefined : mode,
            subjects: {
                threshold: flags.smart === undefined || typeof flags.smart === "boolean"
                    ? undefined
                    : String(flags.smart),
            },
            switches: { focus: flags.focus === true, smart: flags.smart !== undefined },
            machine: async () => (await rotateTree(mode, flags.smart ?? 3)) === false ? 1 : 0,
        });
    },
});
