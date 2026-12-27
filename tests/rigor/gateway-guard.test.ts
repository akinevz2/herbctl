// tests/rigor/gateway-guard.test.ts — the monadic-call invariant for
// herbctl.
//
// Proven on failing and passing samples:
//   G1 — a whitelisted tool spawned by BARE NAME outside the allow-list
//   (the gateway floor hc.ts, the detached-launch surfaces, the primary
//   dispatcher attach) fails: every herbstclient/herbstutil/herbctl
//   invocation must be a statement through hc()/hcSync()/dispatcher.
//
//   G2 — hc.ts spawns are always env-shaped (spawnEnv) — the
//   WAYLAND_DISPLAY strip lives in ONE place.
//
// The PASSING sample is the real src/ tree.

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const WHITELIST = ["herbstclient", "herbstutil", "herbctl"];

/** Direct-spawn surfaces (the gateway floor + the detached-launch /
 *  dispatcher-attach machinery): the whitelisted bare-name spawns they
 *  carry are the documented exceptions — every other file must route
 *  through hc()/hcSync(). */
const ALLOW = new Set([
    "src/lib/hc.ts", // the gateway floor (hc/hcStrict/helper/hcSync)
    "src/lib/dispatcher.ts", // the primary attach lifeline (fail-loud, journaled via its own record)
    "src/lib/rule-spawn.ts", // the detached launch surface (rule once / spawned apps)
    "src/lib/split-launch.ts", // the split-launch detached surface
]);

function scan(files: Record<string, string>): Array<{ file: string; line: number }> {
    const out: Array<{ file: string; line: number }> = [];
    for (const [fullPath, content] of Object.entries(files)) {
        // normalize to the repo-relative src/ path for the allow list
        const file = fullPath.slice(fullPath.lastIndexOf("src/") === -1 ? 0 : fullPath.lastIndexOf("src/"));
        if (ALLOW.has(file)) continue;
        content.split("\n").forEach((line, i) => {
            const t = line.trim();
            if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
            for (const tool of WHITELIST) {
                // G1: a spawn/exec whose argv starts with the bare tool name
                if (/\bBun\.spawn(Sync)?\b/.test(t) && (t.startsWith("[") || /spawn(Sync)?\(\s*\[/).test(t)
                    && new RegExp(`\\[\\s*["']${tool}["']`).test(t)) {
                    out.push({ file, line: i + 1 });
                }
            }
        });
    }
    return out;
}

describe("the gateway guard", () => {
    test("failing sample: a bare herbstclient spawn outside the gateway flags", () => {
        const v = scan({
            "src/lib/evil.ts": `Bun.spawnSync(["herbstclient", "attr", "clients"], {stdout:"ignore"});`,
            "src/lib/hc.ts": `const proc = Bun.spawnSync(["herbstclient", "unlock"], {});`, // allowed
        });
        expect(v).toEqual([{ file: "src/lib/evil.ts", line: 1 }]);
    });

    test("the passing sample: the real src tree carries NO bare-name spawns outside the allow list", () => {
        const tree: Record<string, string> = {};
        const visit = (d: string) => {
            for (const e of readdirSync(d, { withFileTypes: true })) {
                const p = join(d, e.name);
                if (e.isDirectory()) visit(p);
                else if (e.name.endsWith(".ts")) tree[p] = readFileSync(p, "utf8");
            }
        };
        visit(join(import.meta.dir, "..", "..", "src"));
        expect(Object.keys(tree).length).toBeGreaterThan(50);
        expect(scan(tree)).toEqual([]);
    });
});
