// tests/registry/structure.test.ts — the description's structure, read
// from the registry specs without running anything:
//
//   - every sentence has at least one declared call, or an explicit
//     note saying why it has none
//   - every call uses an allowed tool (hc / hu / hctl / helper / spawn)
//   - every registered verb has a GOLDEN --describe file, and the
//     rendered text equals it (a wording change is a reviewed diff)

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { REGISTRY } from "../../src/registry/index.js";
import { sentences } from "../../src/registry/steps.js";
import { renderDescribe } from "../../src/registry/describe.js";

const ALLOWED = new Set(["hc", "hu", "hctl", "helper", "spawn"]);
const GOLDEN = join(import.meta.dir, "golden");

describe("the registry's description structure", () => {
    test("every sentence declares its calls, or says why it has none", () => {
        for (const spec of REGISTRY.items) {
            const docs = [
                ...(spec.steps !== undefined ? sentences(spec.steps) : []),
                ...spec.modes.filter((m) => m.steps !== undefined)
                    .flatMap((m) => sentences(m.steps!)),
            ];
            expect(docs.length, `${spec.name}: no steps at all`).toBeGreaterThan(0);
            for (const d of docs) {
                if (d.calls.length === 0) {
                    expect(d.note, `${spec.name}: '${d.sentence}' has no calls and no note`)
                        .toBeDefined();
                }
                for (const c of d.calls) {
                    expect(ALLOWED.has(c.tool), `${spec.name}: tool '${c.tool}'`).toBe(true);
                }
            }
        }
    });

    test("every registered verb has a golden --describe file, and it matches", () => {
        for (const spec of REGISTRY.items) {
            const path = join(GOLDEN, `${spec.name}.describe.txt`);
            expect(existsSync(path), `missing golden: ${path}`).toBe(true);
            expect(renderDescribe(spec), spec.name).toBe(readFileSync(path, "utf8"));
        }
    });

    test("a hand-authored adapter's description mirrors its spec summary", async () => {
        // bunli generate parses source text; a non-literal description
        // regenerates as '' (observed). Each GENERATED adapter bakes the
        // literal in from the spec; each HAND-authored adapter (jump so
        // far) carries it as a literal mirrored from the spec — one
        // drift, one failing test.
        const adapter = await import("../../src/commands/jump.js");
        for (const spec of REGISTRY.items) {
            if (spec.name !== "jump") continue;
            expect(adapter.default.description, spec.name).toBe(spec.summary);
        }
    });
});
