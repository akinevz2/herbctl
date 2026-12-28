// src/registry/steps.ts — the DOC monoid: a verb's --describe text and
// its implementation are ONE value. A step pairs one sentence with the
// calls that carry it out; concatenating steps appends the sentences
// and sequences the effects. The projections:
//
//   describe(steps)   the --describe text (sentences, calls indented)
//   runSteps(steps)   the implementation
//
// A branch (`when`) is one sentence for the condition plus the two
// branches as indented steps; the prose prints both, the run picks one.

import { type CallTemplate, type RunContext, type Tool } from "./trace.js";
import { herbctlConsumer, type HcCallConsumer, type HcOutcome } from "../runner/consumer.js";

export type { CallTemplate };

/** the effect: the exit code void, OR the constructed HcOutcome —
 *  consumed by the caller's Runner (runSteps performs the outcome
 *  and continues). */
export type Effect<T = void | import("../runner/consumer.js").HcOutcome> = (
    ctx: RunContext,
) => Promise<T>;

/** a branch condition: sync or async — the sync form is for pure
 *  decisions over values an earlier step left in ctx.values */
export type Predicate = (ctx: RunContext) => boolean | Promise<boolean>;

/** a declared call: `call("hc", "use", "<name>")` */
export function call(tool: Tool, ...argv: string[]): CallTemplate {
    return { tool, argv };
}

/** the shorthands the --describe text is written in */
export const hc = (...argv: string[]): CallTemplate => call("hc", ...argv);
export const hu = (...argv: string[]): CallTemplate => call("hu", ...argv);
export const hctl = (...argv: string[]): CallTemplate => call("hctl", ...argv);
export const helper = (...argv: string[]): CallTemplate => call("helper", ...argv);
export const spawn = (...argv: string[]): CallTemplate => call("spawn", ...argv);

export interface StepItem {
    kind: "step";
    sentence: string;
    calls: readonly CallTemplate[];
    /** why the sentence has no call (only when calls is empty) */
    note?: string;
    run: Effect;
}

export interface BranchItem {
    kind: "branch";
    /** states the condition AND what follows from it */
    sentence: string;
    /** the calls the condition itself may issue */
    calls: readonly CallTemplate[];
    /** why the condition issues no call (pure over earlier reads) */
    note?: string;
    test: Predicate;
    then: Steps;
    /** the steps for the other outcome (none = nothing happens) */
    otherwise?: Steps;
}

export type Item = StepItem | BranchItem;

/** the monoid: an ordered list of steps and branches */
export interface Steps {
    readonly items: readonly Item[];
}

export const empty: Steps = { items: [] };

export function concat(a: Steps, b: Steps): Steps {
    if (a.items.length === 0) return b;
    if (b.items.length === 0) return a;
    return { items: [...a.items, ...b.items] };
}

/** concat in the given order */
export function steps(...parts: readonly Steps[]): Steps {
    return parts.reduce(concat, empty);
}

/** one sentence carried out by one or more calls */
export function step(sentence: string, calls: readonly [CallTemplate, ...CallTemplate[]], run: Effect): Steps {
    return { items: [{ kind: "step", sentence, calls, run }] };
}

/** one sentence with no IPC call — the note says why */
export function pure(sentence: string, note: string, run: Effect): Steps {
    return { items: [{ kind: "step", sentence, calls: [], note, run }] };
}

/** a conditional sentence: `test` decides which branch runs */
export function when(
    sentence: string,
    calls: readonly CallTemplate[],
    test: Predicate,
    then: Steps,
    otherwise?: Steps,
): Steps {
    return { items: [{ kind: "branch", sentence, calls, test, then, otherwise }] };
}

/** a conditional sentence with no call of its own (pure over the
 *  earlier reads) — the note says so */
export function whenPure(
    sentence: string,
    note: string,
    test: Predicate,
    then: Steps,
    otherwise?: Steps,
): Steps {
    return { items: [{ kind: "branch", sentence, calls: [], note, test, then, otherwise }] };
}

/** exactly one of the alternatives runs — the first whose test holds */
export function either(
    sentence: string,
    calls: readonly CallTemplate[],
    alternatives: ReadonlyArray<{ test: Predicate; then: Steps }>,
): Steps {
    let chain = empty;
    for (let i = alternatives.length - 1; i >= 0; i--) {
        const alt = alternatives[i]!;
        chain = i === alternatives.length - 1
            ? when(sentence, calls, alt.test, alt.then)
            : when(sentence, calls, alt.test, alt.then, chain);
    }
    return chain;
}

// ── projection: the run ─────────────────────────────────────────────

/** the step's run effect: an outcome return is CONSUMED by the
 *  caller's Runner (the constructed sequence performs there). The
 *  loop CONTINUES after a per-step consume (the machine's own final
 *  outcome rides the verb runner surface). */
export async function runSteps(s: Steps, ctx: RunContext): Promise<void> {
    for (const item of s.items) {
        if (item.kind === "step") {
            ctx.begin(item.sentence, item.calls);
            let outcome: HcOutcome | void;
            try {
                outcome = await item.run(ctx);
            } catch (e) {
                ctx.failed = {
                    sentence: item.sentence,
                    error: e instanceof Error ? e.message : String(e),
                };
                throw e;
            } finally {
                ctx.end();
            }
            if (outcome !== undefined && outcome !== null
                && typeof outcome === "object") {
                // the CONSTRUCTED sequence: consumed PER-STEP (the loop
                // continues — the machine's own return carries the final
                // outcome through the verb runner surface).
                const oc = outcome as unknown as HcOutcome;
                if (!("calls" in oc)) continue;
                const runner = ctx.input.runner ?? herbctlConsumer;
                const performed = await runner.consume(oc);
                if (!performed.ok && oc.continueOnError !== true) {
                    ctx.failed = {
                        sentence: item.sentence,
                        error: performed.failures
                            .map((f: { reason: string }) => f.reason).join("; ")
                            || "the runner's perform failed",
                    };
                    throw new Error(ctx.failed.error);
                }
            }
            continue;
        } else {
            ctx.begin(item.sentence, item.calls);
            let holds: boolean;
            try {
                holds = await item.test(ctx);
            } finally {
                ctx.end();
            }
            await runSteps(holds ? item.then : item.otherwise ?? empty, ctx);
        }
    }
}

// ── projection: the --describe text ─────────────────────────────────

function renderInto(lines: string[], s: Steps, prefix: string, indent: string): void {
    let n = 0;
    for (const item of s.items) {
        n += 1;
        const label = `${prefix}${n}.`;
        lines.push(`${indent}${label} ${item.sentence}`);
        const pad = indent + " ".repeat(label.length + 1);
        if (item.calls.length === 0) {
            lines.push(`${pad}(no call — ${item.note})`);
        }
        for (const c of item.calls) {
            lines.push(`${pad}${c.tool} ${c.argv.join(" ")}`);
        }
        if (item.kind === "branch") {
            renderInto(lines, item.then, `${prefix}${n}.`, `${indent}    `);
            if (item.otherwise !== undefined) {
                lines.push(`${indent}    Otherwise:`);
                renderInto(lines, item.otherwise, `${prefix}${n}.`, `${indent}    `);
            }
        }
    }
}

/** the sentences with their calls, as `<verb> --describe` prints them
 *  (after the verb's header line) */
export function describeSteps(s: Steps): string {
    const lines: string[] = [];
    renderInto(lines, s, "", "");
    return lines.join("\n");
}

/** every sentence of the doc, depth first (structure checks) */
export function sentences(s: Steps): Array<{ sentence: string; calls: readonly CallTemplate[]; note?: string }> {
    const out: Array<{ sentence: string; calls: readonly CallTemplate[]; note?: string }> = [];
    for (const item of s.items) {
        out.push({ sentence: item.sentence, calls: item.calls, note: item.note });
        if (item.kind === "branch") {
            out.push(...sentences(item.then));
            if (item.otherwise !== undefined) out.push(...sentences(item.otherwise));
        }
    }
    return out;
}
