// src/registry/describe.ts — the verbose surface: `<verb> --describe`
// prints the spec's sentences with the calls of each indented under it
// (the hc / hu / hctl / helper / spawn abbreviations), followed by the
// declared tail arguments. Mutually exclusive with --help (the routing
// layer decides; both is a conflict).

import type { VerbSpec } from "./spec.js";
import { describeSteps } from "./steps.js";

export function renderDescribe(spec: VerbSpec): string {
    const lines: string[] = [];
    lines.push(spec.summary);
    if (spec.steps !== undefined) {
        lines.push("");
        lines.push(describeSteps(spec.steps));
    }
    for (const mode of spec.modes) {
        lines.push("");
        lines.push(`${spec.name} ${mode.name} — ${mode.help}`
            + (mode.presentIfRename ? `  [rename obligation: ${mode.presentIfRename}]` : ""));
        if (mode.steps !== undefined) {
            lines.push("");
            lines.push(describeSteps(mode.steps));
        }
    }
    const tail = lines.join("\n").trimEnd();
    const args = spec.args.length > 0
        ? "\n\nArguments:\n" + spec.args.map((a) =>
            `  ${a.name} — ${a.description}`
            + (a.required ? " (required; prompted when omitted)" : ""),
        ).join("\n")
        : "";
    return tail + args + "\n";
}

/** every verb's description, in registry order (bare `--describe`) */
export function renderDescribeAll(specs: readonly VerbSpec[]): string {
    return specs.map((s) => renderDescribe(s)).join("\n");
}
