// src/runner/runner.ts — THE RUNNER: the single effectful interpreter
// of the executor tensors. Every defineCommand() handler in
// src/commands/*.ts CONSTRUCTS its ExecutorContext (the immutable
// tensor — the verb, the subcommand, the resolved binding, the
// RUNNER, the effect) and passes it to this Runner; the runner alone
// runs the machine and alone owns the exit-code semantics.
//
// The Runner field IS the hlwmlib HcCallConsumer (the structural
// contract in runner/consumer.ts): no operation performs without
// passing through it — the verbs construct, the consumer's consume
// RETURNS the performed outcome (a failure is always a value someone
// reads; the Err reduced to never by exhaustive catches).
//
// The runner adds NO trace of its own: lib/hc.ts reports every IPC
// call into the AMBIENT run context (registry/trace.ts) which the
// dispatcher (index.ts) arms.

import { hc } from "../lib/hc.js";
import { herbctlConsumer, type HcCallConsumer, type HcOutcome, type HcStmt } from "./consumer.js";
import { executorContext, describeExecutor, machineOf, type ExecutorContext, type ExecutorInput } from "./context.js";

export interface Runner {
    /** the one effectful entry: construct-to-run. The machine's code
     *  RETURNS as the value — never a mid-chain process.exit (the
     *  hard exit sidesteps every unwind: the finallys, the in-flight
     *  seed pairing, the lock releases, the Runner's report). The CLI
     *  surface sets `process.exitCode` once, AFTER the chain drains
     *  naturally. */
    readonly run: (context: ExecutorContext) => Promise<number>;
}

export function createRunner(): Runner {
    return Object.freeze({
        run: async (context: ExecutorContext): Promise<number> => {
            const result = await context.machine({
                verb: context.verb,
                subjects: context.subjects,
                switches: context.switches,
                runner: context.runner,
                flag: context.flag,
                positional: context.positional,
            });
            // the OUTCOME machines: the constructed sequence is CONSUMED
            // by the Runner (the perform surface) — the performed ok is
            // the exit code (the failures recorded, never dropped).
            if (typeof result === "object" && result !== null
                && "calls" in (result as unknown as Record<string, unknown>)) {
                const outcome = result as HcOutcome;
                if (context.runner !== undefined) {
                    const performed = await context.runner.consume(outcome);
                    return performed.ok ? 0 : 1;
                }
                return outcome.ok ? 0 : 1;
            }
            return typeof result === "number" ? result : 0;
        },
    });
}

/** the singleton — constructed once at first import; index.ts binds
 *  the same instance (bunli gives handlers no injection point, so the
 *  module is the constructor-scoped dependency). */
export const runner: Runner = createRunner();

/** the homogeneous construction call for every command module: bind →
 *  ExecutorContext → Runner. The verb modules import THIS one symbol
 *  and pass their tensor axes. The code is the RETURN VALUE — the
 *  dispatcher's surface sets process.exitCode after the unwind. */
export function execute(input: ExecutorInput): Promise<number> {
    return runner.run(executorContext(input));
}

export { describeExecutor, machineOf, herbctlConsumer, type HcCallConsumer, type HcOutcome, type HcStmt, type ExecutorContext, type ExecutorInput };
