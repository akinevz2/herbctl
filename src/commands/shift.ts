// src/commands/shift.ts — the shift-family collapsed into one verb
// with a direction argument (was: shift-up / shift-down / shift-left /
// shift-right as four bare verbs):
//
//   herbctl shift <up|down|left|right>
//
// The window-shift machines live verbatim in lib/chains.ts — shift is
// only the dispatch surface.
import { defineCommand } from "@bunli/core";

import {
    shiftDown,
    shiftLeft,
    shiftRight,
    shiftUp,
} from "../lib/chains.js";
import { execute, machineOf } from "../runner/runner.js";

const MACHINES = {
    up: { run: shiftUp, label: "shift up (empty frame removed first)" },
    down: { run: shiftDown, label: "shift down (split when nothing below)" },
    left: { run: shiftLeft, label: "shift or split-and-shift left" },
    right: { run: shiftRight, label: "shift, else split right and focus" },
} as const;

export default defineCommand({
    name: "shift" as never,
    description: "shift <up|down|left|right>",
    // the binding selects the machine (the lib machines, verbatim); the
    // direction is the subject axis — invalid invocation throws in the
    // binding (the fail shape), the chosen machine runs through the
    // Runner
    handler: async ({ positional }) => {
        const dir = positional[0];
        const entry = MACHINES[dir as keyof typeof MACHINES];
        if (!entry) {
            throw new Error(
                `Usage: herbctl shift <up|down|left|right>`
                + (dir
                    ? ` — unknown direction '${dir}'`
                    : ""),
            );
        }
        return execute({
            verb: "shift",
            subject: dir,
            machine: machineOf(entry.run),
        });
    },
});
