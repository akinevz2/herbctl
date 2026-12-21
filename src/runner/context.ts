// src/runner/context.ts — the EXECUTOR TENSOR. One immutable value per
// invocation, constructed by every verb's defineCommand() handler and
// passed homogeneously to the Runner (src/runner/runner.ts). The axes:
//
//   verb      the action word (the address's head)
//   subject   the subcommand token under it — `frame left`, `new
//             terminal`, `tag 0x… main` — undefined for a bare verb
//   subjects  the resolved positional bindings the machine consumes
//   switches  the resolved flag bindings
//   machine   the effect, UNTIL RUN: a Machine resolves to the exit
//             code; the runner is the only thing that runs it
//
// Value semantics: Object.freeze at every axis — a constructed tensor
// cannot be mutated, retargeted or re-bound; constructing a different
// dispatch means constructing a different tensor. Pure: nothing runs
// on construction.

import { type Machine, type ResolvedLine } from "../args/model.js";

export interface ExecutorInput {
    readonly verb: string;
    /** the subcommand token invoked under the verb (the tensor's subject axis) */
    readonly subject?: string;
    readonly subjects?: Readonly<Record<string, string | undefined>>;
    readonly switches?: Readonly<Record<string, boolean>>;
    /** the effect (the exit code resolves at RUN, through the runner) */
    readonly machine: Machine;
}

export interface ExecutorContext {
    readonly verb: string;
    readonly subject: string | undefined;
    readonly subjects: Readonly<Record<string, string | undefined>>;
    readonly switches: Readonly<Record<string, boolean>>;
    readonly machine: Machine;
}

/** construct the tensor — the frozen value the runner receives */
export function executorContext(input: ExecutorInput): ExecutorContext {
    return Object.freeze({
        verb: input.verb,
        subject: input.subject,
        subjects: Object.freeze({ ...input.subjects }),
        switches: Object.freeze({ ...input.switches }),
        machine: input.machine,
    });
}

/** the invocation line, for debug/trace surfaces (subject-less verbs
 *  render bare) */
export function describeExecutor(context: ExecutorContext): string {
    return ["herbctl", context.verb, ...(context.subject !== undefined ? [context.subject] : [])]
        .join(" ");
}

/** lift a void effect (the legacy handler shape) into a Machine: the
 *  resolved value IS the exit code when it is a number (the machines'
 *  contract), else 0 */
export function machineOf(effect: (line: ResolvedLine) => Promise<unknown>): Machine {
    return async (line) => {
        const outcome = await effect(line);
        return typeof outcome === "number" ? outcome : 0;
    };
}
