// src/runner/context.ts — the EXECUTOR TENSOR. One immutable value per
// invocation, constructed by every verb's defineCommand() handler and
// passed homogeneously to the Runner (src/runner/runner.ts). The axes:
//
//   verb      the action word (the address's head)
//   subject   the subcommand token under it — `frame left`, `new
//             terminal`, `tag 0x… main` — undefined for a bare verb
//   subjects  the resolved positional bindings the machine consumes
//   switches  the resolved flag bindings
//   runner    THE HcCallConsumer (the hlwmlib construct) — the perform
//             surface: no operation runs without passing through it
//   machine   the effect, UNTIL RUN: a Machine resolves to the exit
//             code; the runner is the only thing that runs it
//
// Value semantics: Object.freeze at every axis — a constructed tensor
// cannot be mutated, retargeted or re-bound; constructing a different
// dispatch means constructing a different tensor. Pure: nothing runs
// on construction.

import type { HcCallConsumer } from "./consumer.js";
import { herbctlConsumer, asOutcome, isHcOutcome } from "./consumer.js";

import { type Machine, type ResolvedLine } from "../args/model.js";

export interface ExecutorInput {
    readonly verb: string;
    /** the subcommand token invoked under the verb (the tensor's subject axis) */
    readonly subject?: string;
    readonly subjects?: Readonly<Record<string, string | undefined>>;
    readonly switches?: Readonly<Record<string, boolean>>;
    /** the raw flag bindings (the UNWRAPS: the machines read the flags
     *  ONLY through ctx.flag — never from the bunli parse directly) */
    readonly flags?: Readonly<Record<string, string | boolean | undefined>>;
    /** the trailing argv (the positionals; read via ctx.positional) */
    readonly positional?: readonly string[];
    /** THE RUNNER: the hlwmlib HcCallConsumer — no operation performs
     *  without passing through it. Optional: the default consumer is
     *  attached at the tensor construction. */
    readonly runner?: HcCallConsumer;
    /** the effect (the exit code resolves at RUN, through the runner) */
    readonly machine: Machine;
}

export interface ExecutorContext {
    readonly verb: string;
    readonly subject: string | undefined;
    readonly subjects: Readonly<Record<string, string | undefined>>;
    readonly switches: Readonly<Record<string, boolean>>;
    /** the argv unwraps (the ONLY access route for the flags and the
     *  positionals inside machines — the runner owns the parse) */
    flag(name: string): string | boolean | undefined;
    positional(index: number): string | undefined;
    /** THE RUNNER (the hlwmlib HcCallConsumer): the perform surface —
     *  no operation performs without passing through it. */
    readonly runner: HcCallConsumer;
    readonly machine: Machine;
}

/** construct the tensor — the frozen value the runner receives */
export function executorContext(input: ExecutorInput): ExecutorContext {
    const flags = Object.freeze({ ...input.flags });
    const positional = Object.freeze([...(input.positional ?? [])]);
    return Object.freeze({
        verb: input.verb,
        subject: input.subject,
        subjects: Object.freeze({ ...input.subjects }),
        switches: Object.freeze({ ...input.switches }),
        flag: (name: string) => flags[name],
        positional: (index: number) => positional[index],
        runner: input.runner ?? herbctlConsumer,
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
 *  resolved value IS the exit code when it is a number; the
 *  constructed HcOutcome is CONSUMED by the Runner (the performed ok
 *  = the exit code). */
export function machineOf(effect: (line: ResolvedLine) => unknown): Machine {
    return async (line) => {
        const outcome = await effect(line);
        if (typeof outcome === "number") return outcome;
        if (isHcOutcome(outcome)) {
            // the constructed HcOutcome: the line's Runner performs
            const runner = line.runner ?? herbctlConsumer;
            const performed = await runner.consume(outcome);
            return performed.ok ? 0 : 1;
        }
        return 0;
    };
}
