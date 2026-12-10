// tests/registry/harness.ts — the describe-level scenario harness (NOT
// a test file: bun runs no *.test.ts here). A scenario runs a verb's
// registered steps against the STRICT mocked herbstclient and returns
// everything a scenario asserts on:
//
//   trace     the sentences that ran, in order
//   calls     every herbstclient call that ran, in order (from the
//             mock's log — the ground truth of what was spawned)
//   mismatches  recorded calls that match NO declared call template of
//             the step that ran (the sentence does not describe it)
//
// The harness never imports a lib function; the verb goes through its
// registry steps, exactly as the CLI runs it.

import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runVerb, type VerbSpec } from "../../src/registry/spec.js";
import { RunContext, withContext } from "../../src/registry/trace.js";
import type { Call } from "../../src/registry/trace.js";

const FIX = join(import.meta.dir, "..", "fixtures", "mock-bin");

export interface ScenarioResult {
    ctx: RunContext;
    calls: Call[];
    /** the `hc use <name>` arguments (the tag the walker entered) */
    uses: string[];
}

export interface ScenarioOptions {
    flags?: Record<string, unknown>;
    args?: Record<string, string>;
    /** the mock's scenario rows: regex<TAB>exit<TAB>output */
    wm?: Array<[string, string, string]>;
}

/** run ONE mode of a verb against the strict mock */
export async function runScenario(
    spec: VerbSpec,
    mode: string | null,
    opts: ScenarioOptions = {},
): Promise<ScenarioResult> {
    const tmp = mkdtempSync(join(tmpdir(), "herbctl-scenario-"));
    const logPath = join(tmp, "mock.log");
    const unexpectedPath = join(tmp, "mock.unexpected");
    const scenarioPath = join(tmp, "mock.scenario");
    const savedPath = process.env.PATH ?? "";
    const saved: Array<[string, string | undefined]> = [
        ["HERBSTCTL_MOCK_LOG", process.env.HERBSTCTL_MOCK_LOG],
        ["HERBSTCTL_MOCK_SCENARIO", process.env.HERBSTCTL_MOCK_SCENARIO],
        ["HERBSTCTL_MOCK_STRICT", process.env.HERBSTCTL_MOCK_STRICT],
        ["HERBSTCTL_MOCK_UNEXPECTED", process.env.HERBSTCTL_MOCK_UNEXPECTED],
    ];
    try {
        chmodSync(join(FIX, "herbstclient"), 0o755);
        process.env.PATH = `${FIX}:${savedPath}`;
        process.env.HERBSTCTL_MOCK_LOG = logPath;
        process.env.HERBSTCTL_MOCK_UNEXPECTED = unexpectedPath;
        process.env.HERBSTCTL_MOCK_STRICT = "1";
        process.env.HERBSTCTL_MOCK_SCENARIO = scenarioPath;
        const { writeFileSync } = await import("node:fs");
        writeFileSync(logPath, "");
        writeFileSync(unexpectedPath, "");
        writeFileSync(
            scenarioPath,
            (opts.wm ?? []).map((r) => r.join("\t")).join("\n") + "\n",
        );
        const ctx = new RunContext({
            flags: opts.flags ?? {},
            positional: [],
            args: mode === null ? {} : { direction: mode },
        });
        await withContext(ctx, () => runVerb(spec, ctx));
        const calls = readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((line) => {
            const parts = line.split("\x1f");
            const argv = parts[parts.length - 1] === "" ? parts.slice(0, -1) : parts;
            return { tool: "hc" as const, argv };
        });
        const unexpected = readFileSync(unexpectedPath, "utf8").trim();
        if (unexpected !== "") {
            throw new Error(`unexpected herbstclient call(s) in the scenario:\n${unexpected}`);
        }
        return {
            ctx,
            calls,
            uses: calls.filter((c) => c.argv[0] === "use").map((c) => c.argv[1] ?? ""),
        };
    } finally {
        process.env.PATH = savedPath;
        for (const [k, v] of saved) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
        rmSync(tmp, { recursive: true, force: true });
    }
}

/** a tag_status scenario row set: the ring (one `<char><name>` per
 *  field, tab-separated), the focused tag's index, and the `use` the
 *  walker may issue (strict mode: every call must be declared) */
export function ring(status: string, focusIndex: string): Array<[string, string, string]> {
    return [
        ["^tag_status$", "0", status.replace(/\t/g, "\\t")],
        ["^attr tags\\.focus\\.index$", "0", focusIndex],
        ["^use ", "0", ""],
    ];
}
