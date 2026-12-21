// tests/runner.test.ts — the executor tensor and the runner: the
// tensor is immutable and pure until run; the runner is the only
// effectful interpreter (a nonzero machine code IS the process exit).

import { describe, expect, test } from "bun:test";

import { executorContext, describeExecutor, machineOf } from "../src/runner/context";
import { runner } from "../src/runner/runner";
import { type ResolvedLine } from "../src/args/model";

const line = (subjects: Record<string, string | undefined> = {}, switches: Record<string, boolean> = {}): ResolvedLine =>
    ({ verb: "test", subjects, switches });

describe("the executor tensor", () => {
    test("frozen at every axis", () => {
        const ctx = executorContext({
            verb: "new",
            subject: "terminal",
            subjects: { command: "bash" },
            switches: { on: false },
            machine: async () => 0,
        });
        expect(Object.isFrozen(ctx)).toBe(true);
        expect(Object.isFrozen(ctx.subjects)).toBe(true);
        expect(Object.isFrozen(ctx.switches)).toBe(true);
    });
    test("construction runs nothing", () => {
        let ran = 0;
        executorContext({
            verb: "frame",
            subject: "left",
            machine: async () => {
                ran += 1;
                return 0;
            },
        });
        expect(ran).toBe(0);
    });
    test("describe: the invocation line", () => {
        expect(describeExecutor(executorContext({ verb: "tag", subject: "main", machine: async () => 0 })))
            .toBe("herbctl tag main");
        expect(describeExecutor(executorContext({ verb: "vanish", machine: async () => 0 })))
            .toBe("herbctl vanish");
    });
    test("machineOf: a void effect resolves to 0, a number stays", async () => {
        expect(await machineOf(async () => undefined)(line())).toBe(0);
        expect(await machineOf(async () => 3)(line())).toBe(3);
    });
});

describe("the runner — the only effectful interpreter", () => {
    test("a zero code resolves plainly", async () => {
        let ran = 0;
        const ctx = executorContext({
            verb: "test",
            machine: async () => {
                ran += 1;
                return 0;
            },
        });
        await runner.run(ctx);
        expect(ran).toBe(1);
    });
    test("the machine receives the tensor's binding", async () => {
        let seen: ResolvedLine | undefined;
        const ctx = executorContext({
            verb: "tag",
            subject: "main",
            subjects: { label: "main" },
            switches: {},
            machine: async (l) => {
                seen = l;
                return 0;
            },
        });
        await runner.run(ctx);
        expect(seen?.subjects.label).toBe("main");
        expect(Object.isFrozen(seen?.subjects)).toBe(true);
    });
});
