// src/registry/spec.ts — the REGISTRY monoid: a verb is one element,
// the whole CLI is their sum in the convenience order (the hand-ordered
// COMMANDS array's replacement). A spec carries the terse help data,
// the tail arguments (the lib/args declarations), the modes (the
// positional tokens the completions offer), and the STEPS — the
// --describe text and the implementation in one value. `command` is
// the compatibility adaptor: the bunli command object whose handler
// runs the steps (until every verb's implementation moves into them).

import type { ArgSpec } from "../lib/args.js";
import type { RunContext } from "./trace.js";
import { runSteps, type Steps } from "./steps.js";

export interface Mode {
    /** the positional token (e.g. `south` under jump) */
    name: string;
    /** the terse label the help prints under the mode */
    help: string;
    /** the operator's rename obligation: this mode must still be
     *  reachable under the noted rename after the port */
    presentIfRename?: string;
    /** the mode's implementation when the verb is ported (its own
     *  describe + run); absent = the compat adaptor still owns it */
    steps?: Steps;
}

export interface VerbSpec {
    name: string;
    /** the one-line terse description (== the bunli description) */
    summary: string;
    modes: readonly Mode[];
    args: readonly ArgSpec[];
    /** flags that consume the next token (the routing layer asks) */
    valueFlags: readonly string[];
    /** the verb-level implementation when the verb has no modes (or
     *  steps shared by every mode); absent = the compat adaptor still
     *  owns the whole verb */
    steps?: Steps;
    /** the compatibility adaptor (the existing bunli command) */
    command: unknown;
    /** true when the verb's run goes through its registry steps (the
     *  adapter reports the executed trace); false = the compat machine
     *  runs and only the DECLARED steps are printable */
    ported?: boolean;
}

/** run the verb: the tail arguments select the mode; the mode's steps
 *  are the implementation (ported verbs only — the compat adaptor
 *  handlers never call this) */
export async function runVerb(spec: VerbSpec, ctx: RunContext): Promise<void> {
    const modeName = Object.values(ctx.input.args ?? {})[0];
    const mode = modeName === undefined ? undefined : spec.modes.find((m) => m.name === modeName);
    if (mode?.steps !== undefined) return runSteps(mode.steps, ctx);
    if (spec.steps !== undefined) return runSteps(spec.steps, ctx);
    throw new Error(`no registered steps for ${spec.name} ${modeName ?? ""}`.trimEnd());
}

export function verb(spec: Partial<VerbSpec> & Pick<VerbSpec, "name" | "summary" | "steps">): VerbSpec {
    return {
        modes: [],
        args: [],
        valueFlags: [],
        command: null,
        ...spec,
    };
}

export interface Registry {
    readonly items: readonly VerbSpec[];
}

export const emptyRegistry: Registry = { items: [] };

export function concatRegistry(a: Registry, b: Registry): Registry {
    if (a.items.length === 0) return b;
    if (b.items.length === 0) return a;
    return { items: [...a.items, ...b.items] };
}

export function registry(...specs: readonly VerbSpec[]): Registry {
    return specs.reduce<Registry>(
        (acc, spec) => concatRegistry(acc, { items: [spec] }),
        emptyRegistry,
    );
}

export function findVerb(reg: Registry, name: string): VerbSpec | null {
    return reg.items.find((s) => s.name === name) ?? null;
}

export function verbNames(reg: Registry): string[] {
    return reg.items.map((s) => s.name);
}

/** the routing layer's takesValue: a flag consumes the next token when
 *  the verb's spec declares it so */
export function registryTakesValue(
    reg: Registry,
): (verb: string | null, flag: string) => boolean {
    return (verbName, flag) => {
        const spec = verbName === null ? null : findVerb(reg, verbName);
        return spec?.valueFlags.includes(flag) ?? false;
    };
}
