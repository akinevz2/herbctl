// src/runner/runner.ts — THE RUNNER: the single effectful interpreter
// of the executor tensors. Every defineCommand() handler in
// src/commands/*.ts CONSTRUCTS its ExecutorContext (the immutable
// tensor — the verb, the subcommand, the resolved binding, the effect)
// and passes it to this Runner; the runner alone runs the machine and
// alone owns the exit-code semantics (a nonzero code exits, exactly as
// the legacy handlers' machines resolved to).
//
// The runner adds NO trace of its own: lib/hc.ts reports every IPC
// call into the AMBIENT run context (registry/trace.ts) which the
// dispatcher (index.ts) arms — so the compat verbs' reporting, the
// trace printing and the raw-call surfaces stay exactly where they
// were. The runner is the interpretation point; the caller keeps the
// observability.

import { executorContext, describeExecutor, machineOf, type ExecutorContext, type ExecutorInput } from "./context.js";

export interface Runner {
    /** the one effectful entry: construct-to-run. A nonzero machine
     *  code exits the process (the CLI contract); a thrown machine
     *  propagates (the dispatcher's fail-shape owns the error). */
    readonly run: (context: ExecutorContext) => Promise<void>;
}

export function createRunner(): Runner {
    return Object.freeze({
        run: async (context: ExecutorContext): Promise<void> => {
            const code = await context.machine({
                verb: context.verb,
                subjects: context.subjects,
                switches: context.switches,
            });
            if (code !== 0) process.exit(code);
        },
    });
}

/** the singleton — constructed once at first import; index.ts binds
 *  the same instance (bunli gives handlers no injection point, so the
 *  module is the constructor-scoped dependency). */
export const runner: Runner = createRunner();

/** the homogeneous construction call for every command module: bind →
 *  ExecutorContext → Runner. The verb modules import THIS one symbol
 *  and pass their tensor axes. */
export function execute(input: ExecutorInput): Promise<void> {
    return runner.run(executorContext(input));
}

export { describeExecutor, machineOf, type ExecutorContext, type ExecutorInput };
