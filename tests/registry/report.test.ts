// tests/registry/report.test.ts — the run report: the executed steps
// print to stdout (sentence + the calls they issued), the failed step
// to stderr in red (the ANSI escape present), and the compat verbs'
// declared steps print before their machines run.

import { describe, expect, test } from "bun:test";

import { step, steps, pure } from "../../src/registry/steps.js";
import { hc } from "../../src/registry/steps.js";
import { recordCall, RunContext, withContext } from "../../src/registry/trace.js";
import { printDeclared, printFailedStep, printTrace, traceEnabled } from "../../src/registry/report.js";
import { verb } from "../../src/registry/spec.js";

const boom: Steps = steps(
    step("Read the ring.", [hc("tag_status")], async (ctx) => {
        recordCall({ tool: "hc", argv: ["tag_status"] });
        ctx.values.ring = "one";
    }),
    step("Explode on purpose.", [hc("use", "<name>")], async () => {
        throw new Error("the WM refused");
    }),
);

describe("the run report", () => {
    test("the executed steps print, the failed one in red", async () => {
        const ctx = new RunContext({ flags: {}, positional: [] });
        let threw = false;
        await withContext(ctx, () => boom.items.reduce(
            (p, item) => p.then(() => {
                ctx.begin(item.sentence, item.calls);
                return item.run(ctx).catch((e) => {
                    ctx.failed = { sentence: item.sentence, error: String(e.message) };
                    throw e;
                }).finally(() => ctx.end());
            }),
            Promise.resolve(),
        )).catch(() => { threw = true; });
        expect(threw).toBe(true);
        expect(ctx.failed?.sentence).toBe("Explode on purpose.");
        // capture stdout + stderr
        const out: string[] = [];
        const err: string[] = [];
        const origLog = console.log, origErr = console.error;
        console.log = (m: string) => out.push(m);
        console.error = (m: string) => err.push(m);
        try {
            printTrace(ctx);
            printFailedStep(ctx.failed, new Error("the WM refused"));
        } finally {
            console.log = origLog; console.error = origErr;
        }
        expect(out.some((m) => m.includes("Read the ring."))).toBe(true);
        expect(out.some((m) => m.includes("hc tag_status"))).toBe(true);
        expect(err.some((m) => m.includes("Explode on purpose.") && m.includes("\x1b[31m"))).toBe(true);
    });

    test("the declared steps print for the compat verbs", () => {
        const spec = verb({
            name: "mock", summary: "mock <one|two>",
            modes: [{ name: "one", help: "", steps: boom }],
            command: null,
        });
        const out: string[] = [];
        const orig = console.log;
        console.log = (m: string) => out.push(m);
        try { printDeclared(spec, "one"); } finally { console.log = orig; }
        expect(out.some((m) => m.includes("Read the ring."))).toBe(true);
    });

    test("the TTY gate", () => {
        const wasTTY = process.stdout.isTTY;
        const wasTrace = process.env.HERBCTL_TRACE;
        delete process.env.HERBCTL_TRACE;
        Object.defineProperty(process.stdout, "isTTY", { value: false, configurable: true });
        expect(traceEnabled()).toBe(false);
        process.env.HERBCTL_TRACE = "1";
        expect(traceEnabled()).toBe(true);
        delete process.env.HERBCTL_TRACE;
        Object.defineProperty(process.stdout, "isTTY", { value: wasTTY ?? false, configurable: true });
        if (wasTrace !== undefined) process.env.HERBCTL_TRACE = wasTrace;
    });
});
