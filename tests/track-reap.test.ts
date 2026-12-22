// tests/track-reap.test.ts — the fifo creation/teardown simulation:
//
//   - TrackChannel.allocate (the per-pid mkfifo + the signal/removed
//     exit arms) and dispose (the own fifo's unlink)
//   - the release's PATH-valued clobber resistance: a predecessor's
//     exit may only clear the fifo attr when it still names ITS OWN
//     fifo — the successor's record must survive ([B-009]/1.26.4)
//   - reapOtherTrackers: the reactive signal through the DISCOVERABLE
//     fifos, the live-slot sparing, the dead owner's tombstone unlink
//   - claimTrackerSlot's unsignalable-attr fallback: the sweep instead
//     of the refusal — claim against a clobbered attr ends with the
//     slot held and the old holder reactively gone
//
// The WM layer runs behind a STATEFUL mock herbstclient
// (fixtures/mock-bin/mock-attr-herbstclient, an attr-store flat file);
// the fifo namespace is a REAL mkfifo tree in a temp dir (real signals
// really flow — no stubs for the reactive-exit contract).
//
// EXEC SHIM: bun snapshots the startup environ for its spawn PATH
// resolution — a runtime process.env.PATH mutation is invisible to
// Bun.spawnSync. So this file re-execs `bun test` with the mock-first
// PATH + the attr-store env ALREADY in the startup environ.

if (process.env.TRACK_REAP_MOCKED !== "1") {
    const FIX = join(import.meta.dir, "fixtures", "mock-bin");
    const bin = mkdtempSync(join(tmpdir(), "herbctl-track-reap-shim-"));
    const binDir = join(bin, "bin");
    Bun.spawnSync(["mkdir", "-p", binDir]);
    writeFileSync(join(binDir, "herbstclient"), readFileSync(join(FIX, "mock-attr-herbstclient"), "utf8"));
    chmodSync(join(binDir, "herbstclient"), 0o755);
    Bun.spawnSync(["cp", "/usr/bin/mkfifo", join(binDir, "mkfifo")]);
    const store = join(bin, "attrs.store");
    writeFileSync(store, "");
    const argv = [...process.argv];
    // argv[1] is the test file — keep it; drop the shim's argv0 swap
    const child = Bun.spawnSync([process.execPath, "test", ...argv.slice(2), "--timeout", "20000"], {
        env: {
            ...process.env,
            PATH: `${binDir}:${process.env.PATH ?? ""}`,
            HERBCTL_MOCK_ATTRS: store,
            HERBCTL_TRACK_FIFO_DIR: join(bin, "fifos"),
            TRACK_REAP_MOCKED: "1",
        },
        stdout: "inherit",
        stderr: "inherit",
    });
    rmSync(bin, { force: true, recursive: true });
    process.exit(child.exitCode ?? 0);
}

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { claimTrackerSlot, reapOtherTrackers, releaseTrackerSlot, TrackChannel, trackerSlotPath, fifoPathOf, fifoAttributePath } from "../src/lib/track.js";

const FIX = join(import.meta.dir, "fixtures", "mock-bin");
const WID = "0xf100004";
const SLOT = trackerSlotPath(WID);
const FIFO_ATTR = fifoAttributePath(WID);
const holders: number[] = []; // every spawned reactive holder — precise cleanup

let tmp = "";

let statePath = "";
let fifoDir = "";
let savedEnv: Record<string, string | undefined> = {};

let savedBin = "";

function attrStore(): string {
    return Bun.spawnSync(["cat", statePath], { stdout: "pipe" }).stdout.toString();
}
function setAttr(path: string, value: string): void {
    Bun.spawnSync(["herbstclient", "set_attr", path, value], { stdout: "ignore", stderr: "ignore" });
}
function attrOf(path: string): string | null {
    const r = Bun.spawnSync(["herbstclient", "attr", path], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) return null;
    return r.stdout.toString().trim().replace(/^"|"$/g, "");
}
/** One REAL reactive holder: its fifo open rd+w (non-blocking open),
 *  one head byte read — the byte kills it. Returns the holder's pid. */
function spawnHolder(fifoPath: string): number {
    const proc = Bun.spawn(["bash", "-c", `exec 3<>"$1"; head -c1 <&3 > /dev/null`, "bash", fifoPath]);
    holders.push(proc.pid);
    return proc.pid;
}
function isFifo(path: string): boolean {
    try { return statSync(path).isFIFO(); } catch { return false; }
}
function alive(pid: number): boolean {
    try { process.kill(pid, 0); return true; } catch { return false; }
}

beforeEach(() => {
    savedEnv = {
        PATH: process.env.PATH,
        HERBCTL_MOCK_ATTRS: process.env.HERBCTL_MOCK_ATTRS,
        HERBCTL_TRACK_FIFO_DIR: process.env.HERBCTL_TRACK_FIFO_DIR,
    };
    // the shim's env IS the harness: a fresh store + a fresh fifo dir
    statePath = process.env.HERBCTL_MOCK_ATTRS ?? "";
    fifoDir = process.env.HERBCTL_TRACK_FIFO_DIR ?? "";
    writeFileSync(statePath, "");
    rmSync(fifoDir, { force: true, recursive: true });
    Bun.spawnSync(["mkdir", "-p", fifoDir]);
});
afterEach(() => {
    // precise cleanup: ONLY the pids this suite spawned (never a
    // pattern sweep — the [B-008] lesson)
    for (const pid of holders) {
        try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    }
    holders.length = 0;
    writeFileSync(statePath, "");
    rmSync(fifoDir, { force: true, recursive: true });
    Bun.spawnSync(["mkdir", "-p", fifoDir]);
});

describe("the fifo lifecycle (allocate → signal → dispose)", () => {
    test("allocate creates the pid-unique fifo in the asked dir", async () => {
        const ch = await TrackChannel.allocate(WID, fifoDir);
        const path = join(fifoDir, `herbctl-track-${WID}-${process.pid}.fifo`);
        expect(ch.path).toBe(path);
        expect(existsSync(path)).toBe(true);
        expect(isFifo(path)).toBe(true);
        ch.dispose();
    });

    test("a signal byte on the connected fifo resolves 'signal'", async () => {
        const ch = await TrackChannel.allocate(WID, fifoDir);
        // a writer connects — the channel reader unblocks and receives
        const writer = (await import("node:fs/promises")).open(ch.path, "w")
            .then(async (fh) => { await fh.write("x"); await fh.close(); });
        const cause = await Promise.race([ch.exited, Bun.sleep(5000).then(() => "timeout")]);
        await writer;
        expect(cause).toBe("signal");
        ch.dispose();
        expect(existsSync(ch.path)).toBe(false); // dispose = the unlink
    });

    test("an externally REMOVED fifo resolves 'removed'", async () => {
        const ch = await TrackChannel.allocate(WID, fifoDir);
        expect(existsSync(ch.path)).toBe(true);
        rmSync(ch.path);
        const cause = await Promise.race([ch.exited, Bun.sleep(5000).then(() => "timeout")]);
        expect(cause).toBe("removed"); // the holder auto-terminates
        ch.dispose();
    });

    test("dispose unlinks without a reader ever connecting", async () => {
        const ch = await TrackChannel.allocate("0xf199999", fifoDir);
        const path = ch.path;
        expect(isFifo(path)).toBe(true);
        ch.dispose();
        expect(existsSync(path)).toBe(false);
    });
});

describe("the clobber-resistant release (the path-valued fifo attr)", () => {
    test("a predecessor's release never clears the successor's record", () => {
        const pred = fifoPathOf(WID, 111);
        const succ = fifoPathOf(WID, 222);
        setAttr(FIFO_ATTR, pred);
        // process.pid IS 222's role here: the release expects ITS OWN path
        // — the stored predecessor path ≠ own → NOT cleared
        // (the call's `expected` is the caller's own path; under the test
        //  we pass the successor's path directly)
        releaseTrackerSlot(FIFO_ATTR, succ);
        expect(attrOf(FIFO_ATTR)).toBe(pred);
    });

    test("the release clears only the own fifo record", () => {
        setAttr(FIFO_ATTR, fifoPathOf(WID, 222));
        releaseTrackerSlot(FIFO_ATTR, fifoPathOf(WID, 222));
        expect(attrOf(FIFO_ATTR)).toBe("");
    });

    test("the pid-valued slots clear only on the own pid (regression)", () => {
        setAttr(SLOT, "999999");
        releaseTrackerSlot(SLOT);
        expect(attrOf(SLOT)).toBe("999999"); // another's claim is untouched
        setAttr(SLOT, String(process.pid));
        releaseTrackerSlot(SLOT);
        expect(attrOf(SLOT)).toBe("");
    });
});

describe("reapOtherTrackers (the discovery sweep)", () => {
    test("reaps the unreferenced holders through their fifos", async () => {
        // holder A: alive, referenced by NOTHING (the unreferenced
        // storm-loser shape — no attr names it)
        const placeholder = join(fifoDir, "placeholder-a.fifo");
        Bun.spawnSync(["mkfifo", placeholder]);
        const pidA = spawnHolder(placeholder);
        const namedA = `herbctl-track-${WID}-${pidA}.fifo`;
        Bun.spawnSync(["mv", placeholder, join(fifoDir, namedA)]);
        expect(alive(pidA)).toBe(true);

        // the tombstone of a DEAD owner
        const dead = join(fifoDir, `herbctl-track-${WID}-2147480000.fifo`);
        Bun.spawnSync(["mkfifo", dead]);

        const reaped = await reapOtherTrackers(WID, process.pid, 100);
        expect(reaped).toBe(1); // the live holder received the byte
        await Bun.sleep(300);
        expect(alive(pidA)).toBe(false);          // reactive exit
        expect(existsSync(dead)).toBe(false);     // the tombstone unlinked
        // the written holder's fifo stays until ITS OWN dispose runs —
        // the sweep only unlinks the tombstones of owners that were
        // already dead at scan time
        expect(existsSync(join(fifoDir, namedA))).toBe(true);
    });
});

describe("the claim's unsignalable-attr fallback (the refusal → sweep)", () => {
    test("claim proceeds against a clobbered fifo attr and takes the slot", async () => {
        // the store: a live predecessor (a REAL reactive holder), the
        // fifo attr CLOBBERED (empty), the slot naming the predecessor
        const placeholder = join(fifoDir, "placeholder-b.fifo");
        Bun.spawnSync(["mkfifo", placeholder]);
        const pidB = spawnHolder(placeholder);
        const namedB = `herbctl-track-${WID}-${pidB}.fifo`;
        Bun.spawnSync(["mv", placeholder, join(fifoDir, namedB)]);
        setAttr(SLOT, String(pidB));
        setAttr(FIFO_ATTR, ""); // the clobber: the attr names nothing

        await claimTrackerSlot(SLOT, WID); // must NOT refuse

        // the slot is OURS; the old holder is reactively gone
        expect(attrOf(SLOT)).toBe(String(process.pid));
        expect(alive(pidB)).toBe(false);
        // the fifo attr exists (created/kept by the claim)
        expect(attrOf(FIFO_ATTR)).toBe("");
    });

    test("the sweep spares the live slot holder by default", async () => {
        const placeholder = join(fifoDir, "placeholder-c.fifo");
        Bun.spawnSync(["mkfifo", placeholder]);
        const pidC = spawnHolder(placeholder);
        const namedC = `herbctl-track-${WID}-${pidC}.fifo`;
        Bun.spawnSync(["mv", placeholder, join(fifoDir, namedC)]);
        setAttr(SLOT, String(pidC));
        await reapOtherTrackers(WID, -1, 100, true);
        await Bun.sleep(200);
        expect(alive(pidC)).toBe(true); // the authoritative holder survives
        // ... and with spareSlot=false the holder IS displaced:
        await reapOtherTrackers(WID, -1, 100, false);
        await Bun.sleep(300);
        expect(alive(pidC)).toBe(false);
        setAttr(SLOT, "");
    });
});
