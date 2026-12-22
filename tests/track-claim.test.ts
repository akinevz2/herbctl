// tests/track-claim.test.ts — the WM-tree tracker claim decision
// (clients.<wid>.my_*_pid): the duplicate-zombie guard's pure core.
import { describe, expect, test } from "bun:test";

import { decideTrackerClaim, fifoPathOf, sentrySlotPath, trackerSlotPath } from "../src/lib/track.js";

describe("decideTrackerClaim (the WM-tree pid slots)", () => {
    test("an empty/garbage slot claim is clean", () => {
        expect(decideTrackerClaim("", 4242)).toBe("clean");
        expect(decideTrackerClaim(null, 4242)).toBe("clean");
        expect(decideTrackerClaim(undefined, 4242)).toBe("clean");
        expect(decideTrackerClaim("not-a-pid", 4242)).toBe("clean");
        expect(decideTrackerClaim("0", 4242)).toBe("clean");
    });

    test("the own pid never supersedes itself", () => {
        expect(decideTrackerClaim("4242", 4242)).toBe("clean");
        expect(decideTrackerClaim(4242, 4242)).toBe("clean");
    });

    test("a dead stored pid is stale (write over it)", () => {
        // pid is dead: ESRCH — self-healing takeover
        expect(decideTrackerClaim("2147483645", 4242)).toBe("stale");
    });

    test("a live stored pid supersedes", () => {
        expect(decideTrackerClaim(String(process.pid), 4242)).toBe("supersede");
    });

    test("slot paths: two distinct slots per wid in the hlwm tree", () => {
        expect(trackerSlotPath("0xe00004")).toBe("clients.0xe00004.my_tracker_pid");
        expect(sentrySlotPath("0xe00004")).toBe("clients.0xe00004.my_sentry_pid");
        expect(trackerSlotPath("0xe00004")).not.toBe(sentrySlotPath("0xe00004"));
    });
});

describe("fifoPathOf (the point-to-point kill signal)", () => {
    test("the fifo name is pid-suffixed — two trackers of one wid never share an inode", () => {
        const a = fifoPathOf("0xe00004", 111, "/tmp/test");
        const b = fifoPathOf("0xe00004", 222, "/tmp/test");
        expect(a).toBe("/tmp/test/herbctl-track-0xe00004-111.fifo");
        expect(b).toBe("/tmp/test/herbctl-track-0xe00004-222.fifo");
        expect(a).not.toBe(b);
    });
});

