// tests/rigor/args-guards.test.ts — R15/R16 pinned: the argument
// parser guards (scripts/rigor-args-guards.ts) must pass on the real
// tree (the fixed sample) and fail on the boolean-without-argumentKind
// regression class (the bd94cbb / add.active crash class). Both
// samples run inside an isolated tree copy.
import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "path";

const ROOT = path.join(import.meta.dir, "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "rigor-args-guards.ts");
const CMDS = path.join(ROOT, "src", "commands");

function scaffold(optionsLine: string, handlerLine = "return 0;"): string {
    const dir = mkdtempSync(path.join(tmpdir(), "rigor-args-"));
    mkdirSync(path.join(dir, "scripts"));
    writeFileSync(path.join(dir, "scripts", "rigor-args-guards.ts"), readFileSync(SCRIPT));
    cpSync(CMDS, path.join(dir, "src", "commands"), { recursive: true });
    if (optionsLine) {
        writeFileSync(
            path.join(dir, "src", "commands", "rigorprobe.ts"),
            [
                "export default {",
                "    options: {",
                `        probe: ${optionsLine}`,
                "    },",
                `    handler: async ({ flags }) => { ${handlerLine} },`,
                "};",
            ].join("\n"),
        );
    }
    return dir;
}

function runGuard(dir: string): { ok: boolean; out: string } {
    const proc = Bun.spawnSync(["bun", "scripts/rigor-args-guards.ts"], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
    });
    return {
        ok: proc.exitCode === 0,
        out: proc.stdout.toString() + proc.stderr.toString(),
    };
}

describe("rigor: argument parser guards", () => {
    test("the real (fixed) tree passes", () => {
        const r = runGuard(ROOT);
        expect(r.out).toContain("clean");
        expect(r.ok, r.out).toBe(true);
    });

    test("boolean without argumentKind FAILS (the add.active class)", () => {
        const dir = scaffold(`option(z.boolean().default(false), { short: "x" }),`);
        try {
            const r = runGuard(dir);
            expect(r.ok).toBe(false);
            expect(r.out).toContain("argumentKind");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("boolean WITH argumentKind passes (the fixed sample)", () => {
        const dir = scaffold(`option(z.boolean().default(false), { short: "x", argumentKind: "flag" as const }),`, "return !!flags.probe;");
        try {
            const r = runGuard(dir);
            expect(r.ok, r.out).toBe(true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
