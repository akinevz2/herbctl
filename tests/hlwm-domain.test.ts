// tests/hlwm-domain.test.ts — the typed herbstluftwm domain model
// (src/lib/hlwm.ts): clients, tags and the tiling frames, read through
// the mock-bin herbstclient harness — every test asserts the PARSING
// and the shape against recorded dump/attr bytes; nothing talks to a
// live WM.

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseDump, findFramePath } from "../src/lib/hlwm";

const FIX = join(import.meta.dir, "fixtures", "mock-bin");

let tmp = "";
let logPath = "";
let scenarioPath = "";
let savedPath = "";

function scenario(rows: Array<[string, string, string]>): void {
    writeFileSync(
        scenarioPath,
        rows.map(([pat, code, out]) => `${pat}\t${code}\t${out}`).join("\n") + "\n",
    );
}

beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "herbctl-hlwm-"));
    logPath = join(tmp, "mock.log");
    scenarioPath = join(tmp, "scenario.tsv");
    savedPath = process.env.PATH ?? "";
    process.env.PATH = `${FIX}:${savedPath}`;
    process.env.HERBSTCTL_MOCK_LOG = logPath;
    process.env.HERBSTCTL_MOCK_SCENARIO = scenarioPath;
});

afterEach(() => {
    process.env.PATH = savedPath;
    rmSync(tmp, { recursive: true, force: true });
});

// ── the pure dump parser (no WM round trip) ─────────────────────────

describe("parseDump — the tiling tree", () => {
    test("a clients leaf: layout spec + winids", () => {
        const root = parseDump("(clients horizontal:0 0x1 0x2)");
        expect(root).not.toBeNull();
        expect(root!.type).toBe("clients");
        expect(root!.layout).toBe("horizontal:0");
        expect(root!.clients).toEqual(["0x1", "0x2"]);
        expect(root!.children).toEqual([]);
    });

    test("a split: two children, recursion, the root is the split", () => {
        const root = parseDump(
            "(split horizontal:0.3333:0 (clients max:0 0xA) (clients max:0 0xB 0xC))",
        );
        expect(root!.type).toBe("split");
        expect(root!.layout).toBe("horizontal:0.3333:0");
        expect(root!.children.length).toBe(2);
        expect(root!.children[0]!.clients).toEqual(["0xA"]);
        expect(findFramePath(root!, "0xC")).toBe("1");
    });

    test("garbage parses to null, not a malformed tree", () => {
        expect(parseDump("")).toBeNull();
        expect(parseDump("clients 0x1")).toBeNull();
    });
});

// ── the mocked-reads domain surface ─────────────────────────────────

describe("the hlwm domain reads (mocked herbstclient)", () => {
    test("client(): the typed shape (native booleans, typed numbers)", async () => {
        scenario([
            ["^attr clients\\.0x1234", "0", [
                "0 children.",
                "6 attributes:",
                ' s - - tag = "default"',
                " i w - pid = 4242",
                " b w - minimized = false",
                " b w - floating = false",
                " t w - title = OC | engage plugin",
                ' s w - winid = "0x1234"',
            ].join("\\n")],
        ]);
        const { client } = await import("../src/lib/hlwm");
        const c = await client("0x1234");
        expect(c).not.toBeNull();
        expect(c!.title).toBe("OC | engage plugin");
        expect(c!.tag).toBe("default");
        expect(c!.minimized).toBe(false);
        expect(typeof c!.pid).toBe("number");
    });

    test("client(): a vanished wid is null (fail-soft, never a fake)", async () => {
        scenario([["^attr clients\\.0xdead", "1", 'attr: Object "clients" has no attribute "0xdead"']]);
        const { client } = await import("../src/lib/hlwm");
        expect(await client("0xdead")).toBeNull();
    });
});
