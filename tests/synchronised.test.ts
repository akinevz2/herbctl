// tests/synchronised.test.ts — the SCREEN-LOCKED REGION (src/lib/lock.ts,
// the synchronised verb's library level). The herbstclient binary is
// mocked via PATH (the tests/fixtures/mock-bin harness): every test
// asserts the recorded lock/command/unlock argv sequence; nothing here
// ever touches a live herbstluftwm session.
//
// The laws under test (a locked screen may never outlive its region):
//   lock prior  — the lock precedes every command of the region
//   unlock post — the unlock follows the last command, on success AND
//                 on the unwind (a thrown closure still releases)
//   composed    — nested regions pair up (the monitors_locked counter)
//   failed lock — an unreachable lock runs the region WITHOUT unlock
//                 (the release paths gate on the real guard state)
//   early idem  — a guard-unlock'd region does not re-unlock in the finally

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { synchronisedly } from "../src/lib/lock";

const FIX = join(import.meta.dir, "fixtures", "mock-bin");

let tmp = "";
let logPath = "";
let scenarioPath = "";
let savedPath = "";

function log(): string[][] {
    return readFileSync(logPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((row) => row.split("\x1f").filter((t) => t !== ""));
}

function scenario(rows: Array<[string, string, string]>): void {
    writeFileSync(
        scenarioPath,
        rows.map(([pat, code, out]) => `${pat}\t${code}\t${out}`).join("\n") + "\n",
    );
}

beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "herbctl-synchronised-"));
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

describe("synchronisedly — the locked region", () => {
    test("lock prior, command, unlock postfactum", async () => {
        scenario([["^attr tags\\.focus\\.name$", "0", "default"]]);
        const value = await synchronisedly(async () => {
            await (await import("../src/lib/hc")).attr("tags.focus.name");
            return 42;
        });
        expect(value).toBe(42);
        const argvs = log();
        expect(argvs[0]).toEqual(["lock"]);
        expect(argvs[1]).toEqual(["attr", "tags.focus.name"]);
        expect(argvs[argvs.length - 1]).toEqual(["unlock"]);
        expect(argvs.length).toBe(3);
    });

    test("the unwind still releases — a thrown closure cannot wedge the screen", async () => {
        scenario([["^abort$", "1", "no such object"]]);
        await expect(
            synchronisedly(async () => {
                await (await import("../src/lib/hc")).hc("abort");
                throw new Error("operator-abort");
            }),
        ).rejects.toThrow("operator-abort");
        const argvs = log();
        expect(argvs[0]).toEqual(["lock"]);
        expect(argvs[1]).toEqual(["abort"]);
        expect(argvs[argvs.length - 1]).toEqual(["unlock"]);
        expect(argvs.length).toBe(3);
    });

    test("the closure's own error releases before propagating", async () => {
        scenario([["^echo hi$", "0", ""]]);
        await expect(
            synchronisedly(async () => {
                throw new Error("closure threw first");
            }),
        ).rejects.toThrow("closure threw first");
        // the failed closure ran NOTHING; the lock/unlock pair still closed
        expect(log()).toEqual([["lock"], ["unlock"]]);
    });

    test("nested regions compose (the counter semantics): lock lock cmd unlock unlock", async () => {
        scenario([["^split explode$", "0", ""]]);
        await (await import("../src/lib/hc")).hc;
        await synchronisedly(async () =>
            synchronisedly(async () => {
                await (await import("../src/lib/hc")).hc("split", "explode");
            }),
        );
        expect(log()).toEqual([["lock"], ["lock"], ["split", "explode"], ["unlock"], ["unlock"]]);
    });

    test("a FAILED lock runs the region without emitting an unlock", async () => {
        scenario([
            ["^lock$", "1", "herbstclient: cannot reach the WM"],
            ["^move default$", "0", ""],
        ]);
        let ran = false;
        const outcome = await synchronisedly(async (guard) => {
            ran = true;
            await (await import("../src/lib/hc")).hc("move", "default");
            await guard.unlock(); // a no-op gate: nothing is held
            return "ran-anyway";
        });
        expect(outcome).toBe("ran-anyway");
        expect(ran).toBe(true);
        expect(log()).toEqual([["lock"], ["move", "default"]]);
    });

    test("the guard's early unlock is one-shot: the finally never releases twice", async () => {
        scenario([["^jump 0x12345$", "0", ""]]);
        await synchronisedly(async (guard) => {
            await (await import("../src/lib/hc")).hc("jump", "0x12345");
            await guard.unlock();
        });
        expect(log()).toEqual([["lock"], ["jump", "0x12345"], ["unlock"]]);
    });
});
