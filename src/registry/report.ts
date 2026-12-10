// src/registry/report.ts — the run report: after a verb runs, stdout
// (when present) gets the IMPLEMENTATION STEPS — for ported verbs the
// executed sentences with the calls they ACTUALLY issued; the failing
// step goes to stderr IN RED after the steps. TTY-gated: a detached
// palette spawn has no stdout and stays silent (HERBCTL_TRACE=1
// forces it — the orchestrator's log surface).

import type { RunContext } from "./trace.js";
import type { VerbSpec } from "./spec.js";
import { describeSteps, type Steps } from "./steps.js";

const RED = "\x1b[31m";
const RESET = "\x1b[0m";

/** the report prints only where stdout can carry it */
export function traceEnabled(): boolean {
    return process.stdout.isTTY === true || process.env.HERBCTL_TRACE === "1";
}

/** the EXECUTED steps: each sentence with the calls it issued */
export function printTrace(ctx: RunContext): void {
    let n = 0;
    for (const event of ctx.trace) {
        n += 1;
        console.log(`${n}. ${event.sentence}`);
        for (const call of event.calls) {
            console.log(`   ${call.tool} ${call.argv.join(" ")}`);
        }
    }
}

/** the DECLARED steps of one mode (or the verb-level steps) — the
 *  compat verbs' narrative (their machines predate the registry) */
export function printDeclared(spec: VerbSpec, modeName: string | null): void {
    const mode = modeName === null
        ? undefined
        : spec.modes.find((m) => m.name === modeName);
    const steps: Steps | undefined = mode?.steps ?? spec.steps;
    if (steps !== undefined) {
        console.log(describeSteps(steps));
        return;
    }
    // an ambiguous bare invocation on a verb with modes: the FULL
    // declared surface (each mode, headed) — every mode the run could
    // have taken, so the steps are on stdout regardless
    for (const m of spec.modes) {
        if (m.steps === undefined) continue;
        console.log(`${spec.name} ${m.name}:`);
        console.log(describeSteps(m.steps));
    }
}

/** the RAW sequence of atomic herbstclient commands that ran — the
 *  compat verbs' report (their machines predate the sentence steps;
 *  the calls are the implementation) */
export function printRawCalls(ctx: RunContext): void {
    let n = 0;
    for (const call of ctx.calls) {
        n += 1;
        console.log(`${n}. ${call.tool} ${call.argv.join(" ")}`);
    }
}

/** the failed step, in red, on stderr — after the steps hit stdout */
export function printFailedStep(
    failed: { sentence: string; error: string } | undefined,
    error: unknown,
): void {
    const message = error instanceof Error ? error.message : String(error);
    if (failed !== undefined) {
        console.error(`${RED}${failed.sentence}\n  failed: ${failed.error}${RESET}`);
        return;
    }
    console.error(`${RED}${message}${RESET}`);
}
