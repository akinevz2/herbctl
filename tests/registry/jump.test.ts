// tests/registry/jump.test.ts — the describe-level scenarios for the
// FIRST ported verb. Each scenario is a WM state plus the sentences
// expected to run and the calls expected to be made; the assertions:
//
//   1. the trace's sentences equal the expected sentences, in order
//   2. the trace's calls equal the mock's log, call for call
//   3. no call matched no declared template (ctx.mismatches is empty)
//   4. the mock logged nothing the scenario did not declare
//
// The sentences in the expectations are quoted FROM the registry spec
// (via the golden file) so a wording change breaks the golden diff and
// the scenario together, never one of them silently.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import jumpSpec from "../../src/registry/verbs/jump.js";
import { runScenario, ring } from "./harness.js";

const S = (mode: "prev" | "next", n: 1 | 2 | 3 | 4): string => {
    const text = readFileSync(join(import.meta.dir, "golden", `jump.${mode}.steps`), "utf8");
    return text.split("\n")[n - 1]!;
};

describe("jump next — the describe-level scenarios", () => {
    test("skips empty tags and enters the next populated one", async () => {
        const r = await runScenario(jumpSpec, "next", { wm: ring("\t:one\t.empty\t:three", "0") });
        expect(r.ctx.sentences()).toEqual([
            S("next", 1), S("next", 2), S("next", 3),
            "If the walk found an occupied or urgent tag, enter it.",
            "Enter the tag (hlwm focus follows the tag).",
        ]);
        expect(r.calls).toEqual([
            { tool: "hc", argv: ["tag_status"] },
            { tool: "hc", argv: ["attr", "tags.focus.index"] },
            { tool: "hc", argv: ["use", "three"] },
        ]);
        expect(r.ctx.mismatches).toEqual([]);
        expect(r.uses).toEqual(["three"]);
    });

    test("urgent tags are candidates", async () => {
        const r = await runScenario(jumpSpec, "next", { wm: ring("\t:one\t!urgent", "0") });
        expect(r.uses).toEqual(["urgent"]);
        expect(r.ctx.mismatches).toEqual([]);
    });

    test("the degrade: only non-empty tag, the neighbour empty tag is entered", async () => {
        const r = await runScenario(jumpSpec, "next", { wm: ring("\t#one\t.empty\t.also-empty", "0") });
        expect(r.ctx.sentences()).toEqual([
            S("next", 1), S("next", 2), S("next", 3),
            "If the walk found an occupied or urgent tag, enter it.",
            "Otherwise, if the walk degraded (every other tag is empty), enter the neighbouring empty tag; if it stayed put, nothing is entered.",
            "Enter the neighbouring empty tag (the empty-tag cycle).",
        ]);
        expect(r.calls).toEqual([
            { tool: "hc", argv: ["tag_status"] },
            { tool: "hc", argv: ["attr", "tags.focus.index"] },
            { tool: "hc", argv: ["use", "empty"] },
        ]);
        expect(r.ctx.mismatches).toEqual([]);
        expect(r.uses).toEqual(["empty"]);
    });

    test("a monitor-visible tag keeps the walker put (the literal reading)", async () => {
        const r = await runScenario(jumpSpec, "next", { wm: ring("\t#one\t*other\t.empty", "0") });
        expect(r.calls).toEqual([
            { tool: "hc", argv: ["tag_status"] },
            { tool: "hc", argv: ["attr", "tags.focus.index"] },
        ]);
        expect(r.uses).toEqual([]);
        expect(r.ctx.mismatches).toEqual([]);
    });

    test("a one-tag ring stays put", async () => {
        const r = await runScenario(jumpSpec, "next", { wm: ring("\t#one", "0") });
        expect(r.uses).toEqual([]);
        expect(r.ctx.mismatches).toEqual([]);
    });

    test("an unreachable WM stays put (fail-soft, the first read fails)", async () => {
        const r = await runScenario(jumpSpec, "next", {
            wm: [["^tag_status$", "1", ""], ["^attr tags\\.focus\\.index$", "1", ""]],
        });
        expect(r.calls).toEqual([
            { tool: "hc", argv: ["tag_status"] },
            { tool: "hc", argv: ["attr", "tags.focus.index"] },
        ]);
        expect(r.uses).toEqual([]);
        expect(r.ctx.mismatches).toEqual([]);
    });
});

describe("jump prev — the describe-level scenarios", () => {
    test("wraps around the ring, skipping empty and monitor-visible tags", async () => {
        const r = await runScenario(jumpSpec, "prev", { wm: ring("\t:one\t.empty\t*other\t!four", "3") });
        expect(r.uses).toEqual(["one"]);
        expect(r.ctx.mismatches).toEqual([]);
    });

    test("prev from a focused tag that is not the first enters the wrapping empty tag", async () => {
        const r = await runScenario(jumpSpec, "prev", { wm: ring("\t.empty\t#two\t.also-empty", "1") });
        expect(r.uses).toEqual(["empty"]);
        expect(r.ctx.mismatches).toEqual([]);
    });
});

describe("the coarse machines (the compat adaptor level)", () => {
    test("a SUPPLIED invalid direction fails the same way as a refused prompt", () => {
        // regression: supplied values used to SKIP validate entirely —
        // `herbctl jump tagStatus` fell through dispatch and died
        // silently with exit 0
        expect(jumpSpec.args[0]!.validate!("tagStatus")).toContain("unknown direction");
        expect(jumpSpec.args[0]!.validate!("next")).toBeUndefined();
    });

    test("south runs its chain and the trace matches the mock", async () => {
        const r = await runScenario(jumpSpec, "south", {
            wm: [
                // the root read fails -> one child -> the layered branch
                ["^attr tags\\.focus\\.tiling\\.root$", "1", ""],
                ["^attr tags\\.focus\\.tiling\\.focused_frame\\.algorithm$", "0", "\"max\""],
                // strict mode: the chain itself must be declared
                ["^chain : lock : or , and . compare tags\\.focus\\.floating_focused = 1 . attr tags\\.focus\\.floating_focused off , and . compare tags\\.focus\\.curframe_wcount gt 1 . cycle -1 , cycle_frame .1 : unlock$", "0", ""],
            ],
        });
        expect(r.calls.length).toBe(3);
        expect(r.calls[0]).toEqual({ tool: "hc", argv: ["attr", "tags.focus.tiling.root"] });
        expect(r.calls[2]!.argv[0]).toBe("chain");
        expect(r.ctx.mismatches).toEqual([]);
    });
});
