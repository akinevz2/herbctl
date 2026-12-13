// tests/find.test.ts — the find machine's describe-level outcomes with
// a MOCKED rofi (the selection/rc scripted per test; the argv logged):
//
//   1. the create rule: submitting the EMPTY selection over a filter
//      that named no window and no tag creates and focuses the filter
//      text as a new tag (add + use)
//   2. the preselection: the selector opens -selected-row on the
//      FOCUSED client's entry
//   3. no managed windows: the TAGS fallback with the focused tag
//      preselected
//   4. the typed-line create: REAL rofi never submits a blank — it
//      replies with the TYPED line, and a line naming no row is the
//      create intent (the same rule the blank mock shape encodes)

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findMachine } from "../src/lib/find";

/** the REAL `herbstclient attr tags.` bytes (the listTags baseline) */
const TAGS_DUMP = readFileSync(join(import.meta.dir, "fixtures", "tags-dump.txt"), "utf8");

const FIX = join(import.meta.dir, "fixtures", "mock-bin");

let tmp = "";
let logPath = "";
let scenarioPath = "";
let savedPath = "";

function log(): string[][] {
    return readFileSync(logPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
            const parts = line.split("\x1f");
            return parts[parts.length - 1] === "" ? parts.slice(0, -1) : parts;
        });
}

function scenario(rows: Array<[string, string, string]>): void {
    writeFileSync(scenarioPath, rows.map((r) => r.join("\t")).join("\n") + "\n");
}

/** the log line of the FIRST rofi invocation (the mock logs its argv
 *  WITHOUT the program name — the lines start at "-dmenu") */
function rofiArgv(): string[] {
    return log().filter((c) => c[0] === "-dmenu")[0] ?? [];
}

function selectedRowArgv(): string {
    const argv = rofiArgv();
    const i = argv.indexOf("-selected-row");
    return i === -1 ? "" : argv[i + 1] ?? "";
}

beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "herbctl-find-"));
    logPath = join(tmp, "mock.log");
    scenarioPath = join(tmp, "mock.scenario");
    writeFileSync(logPath, "");
    chmodSync(join(FIX, "herbstclient"), 0o755);
    chmodSync(join(FIX, "rofi"), 0o755);
    savedPath = process.env.PATH ?? "";
    process.env.PATH = `${FIX}:${savedPath}`;
    process.env.HERBSTCTL_MOCK_LOG = logPath;
    process.env.HERBSTCTL_MOCK_SCENARIO = scenarioPath;
    process.env.ROFI_FAKE_RC = "0";
    process.env.ROFI_FAKE_OUT = "";
});

afterEach(() => {
    process.env.PATH = savedPath;
    for (const k of ["HERBSTCTL_MOCK_LOG", "HERBSTCTL_MOCK_SCENARIO", "ROFI_FAKE_RC", "ROFI_FAKE_OUT", "HERBCTL_MOCK_STDIN"]) {
        delete process.env[k];
    }
    rmSync(tmp, { recursive: true, force: true });
});

/** one managed client on tag `work` (the attr-tree round trips of
 *  listClients + windowFacts) */
function oneClient(wid = "0x9"): Array<[string, string, string]> {
    return [
        ["^attr clients\\.$", "0",
         "The managed windows.\\n\\n1 children:\\n  " + wid + "."],
        [`^attr clients\\.${wid}\\.tag$`, "0", "work"],
        [`^attr clients\\.${wid}\\.title$`, "0", "the window"],
        [`^attr clients\\.${wid}\\.minimized$`, "0", "false"],
        [`^attr clients\\.${wid}\\.floating$`, "0", "false"],
    ];
}

const TAGS_ROWS = (): Array<[string, string, string]> => [
    ["attr tags\\.0\\.name$", "0", "work"],
    ["attr tags\\.1\\.name$", "0", "term"],
    ["attr tags\\.[2-7]\\.name$", "1", ""],
    ["attr tags\\.$", "0", TAGS_DUMP.replaceAll("\n", "\\n")],
];


describe("the single-press create (the palette's flow)", () => {
    test("a needle matching no window title creates the tag in ONE press", async () => {
        scenario([
            ...oneClient("0x9"),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
            ["^use newtag$", "1", ""]],
        );
        await findMachine("newtag");
        expect(log()).toContainEqual(["add", "newtag"]);
        expect(log()).toContainEqual(["use", "newtag"]);
        expect(log().filter((c) => c[0] === "-dmenu").length).toBe(0);
    });

    test("a needle matching a window title opens the selector; picking the entry jumps", async () => {
        scenario([
            ...oneClient("0x9"),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
            ["^use window$", "1", ""]],
        );
        process.env.ROFI_FAKE_OUT = "the window · work";
        await findMachine("window"); // the title contains it
        expect(log().filter((c) => c[0] === "-dmenu").length).toBe(1);
        expect(log()).toContainEqual(["jumpto", "0x9"]);
        expect(log().some((c) => c[0] === "add")).toBe(false);
    });

    test("the selector-level create: an empty submit over a title filter creates the tag", async () => {
        scenario([
            ...oneClient("0x9"),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
            ["^use window$", "1", ""]],
        );
        await findMachine("window"); // the fake submits empty
        expect(log()).toContainEqual(["add", "window"]);
        expect(log()).toContainEqual(["use", "window"]);
    });
});


describe("the typed-line create (the real rofi shape)", () => {
    test("a bare-selector submit naming no row creates the tag (real rofi replies with the typed line)", async () => {
        scenario([
            ...oneClient("0x9"),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        process.env.ROFI_FAKE_OUT = "website"; // typed, matches no row
        await findMachine("");
        expect(log()).toContainEqual(["add", "website"]);
        expect(log()).toContainEqual(["use", "website"]);
        // the create RESOLVES the menu — no selector round-trip
        expect(log().filter((c) => c[0] === "-dmenu").length).toBe(1);
    });

    test("the needle path's selector: the typed line (not the pre-typed filter) is the intent", async () => {
        scenario([
            ...oneClient("0x9"),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
            ["^use window$", "1", ""]],
        );
        process.env.ROFI_FAKE_OUT = "website"; // the needle was "window"
        await findMachine("window");
        expect(log()).toContainEqual(["add", "website"]);
        expect(log()).toContainEqual(["use", "website"]);
        expect(log().some((c) => c[0] === "add" && c[1] === "window")).toBe(false);
    });

    test("a blank reply over an EMPTY filter stays a no-op", async () => {
        scenario([
            ...oneClient("0x9"),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        await findMachine(""); // the fake submits blank, the filter is empty
        expect(log().some((c) => c[0] === "add")).toBe(false);
    });
});


describe("the selector's combined rows (clients then tags)", () => {
    test("a TAG selection enters the tag; the scroll keys are real keysyms", async () => {
        scenario([
            ...oneClient("0x9"),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        process.env.ROFI_FAKE_OUT = "term";
        await findMachine("");
        expect(log()).toContainEqual(["use", "term"]);
        // the scroll exits are the WHEEL (the original stable pattern:
        // rofi's nk_bindings parses ScrollUp/ScrollDown as scroll
        // events; the 2026-11 override bug — the palette's Shift+Return
        // bindings landing after them — is what killed them)
        const argv = rofiArgv();
        expect(argv.indexOf("ScrollUp")).toBe(argv.indexOf("-kb-custom-1") + 1);
        expect(argv.indexOf("ScrollDown")).toBe(argv.indexOf("-kb-custom-2") + 1);
    });

    test("the tag rows follow the client rows (the ergonomic order)", async () => {
        scenario([
            ...oneClient("0x9"),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        process.env.ROFI_FAKE_RC = "1"; // escape — the rows are the point
        const stdinPath = join(tmp, "mock.stdin");
        process.env.HERBCTL_MOCK_STDIN = stdinPath;
        await findMachine("");
        const rows = readFileSync(stdinPath, "utf8").split("\n").filter(Boolean);
        expect(rows.some((r) => r.includes("the window · work"))).toBe(true);
        expect(rows.indexOf("term")).toBeGreaterThan(
            rows.findIndex((r) => r.includes("the window")),
        );
    });
});

describe("the find machine (mocked rofi)", () => {
    test("the create rule: an unmatched needle, submitted empty, creates and focuses the tag", async () => {
        scenario([
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^use newtag$", "1", ""]],
        );
        // the tags fallback (no windows) — submit empty over the filter
        await findMachine("newtag");
        expect(log()).toContainEqual(["add", "newtag"]);
        expect(log()).toContainEqual(["use", "newtag"]);
    });

    test("the selector preselects the FOCUSED client's entry", async () => {
        scenario([
            ...oneClient(),
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        await findMachine("");
        expect(selectedRowArgv()).toBe("0"); // the only entry IS the focused one
    });

    test("a focused client missing from the entries preselects the first row", async () => {
        scenario([
            ...oneClient(),
            ["^attr clients\\.focus\\.winid$", "1", ""], // the read fails
        ]);
        await findMachine("");
        expect(selectedRowArgv()).toBe("0");
    });

    test("no managed windows: the TAGS fallback, the focused tag preselected", async () => {
        scenario([
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "term"],
            ["^attr clients\\.$", "0", "The managed windows.\\n\\n0 children:"],
        ]);
        await findMachine("");
        expect(selectedRowArgv()).toBe("1"); // `term` is the focused tag
    });

    test("the focus alias child is not a window: one entry per REAL window", async () => {
        // the attr tree lists the `focus.` alias child beside the wids
        // (hlwm resolves clients.focus.* to the FOCUSED client's facts):
        // the phantom client used to render as `title · tag (focus)` —
        // the dedup suffix printing the alias string — a dead step in
        // the scroll (jumpto refuses "focus") and a no-op on Return.
        scenario([
            ["^attr clients\\.$", "0",
             "The managed windows.\\n\\n2 children:\\n  0x9.\\n  focus."],
            ["^attr clients\\.0x9\\.tag$", "0", "work"],
            ["^attr clients\\.0x9\\.title$", "0", "the window"],
            ["^attr clients\\.0x9\\.minimized$", "0", "false"],
            ["^attr clients\\.0x9\\.floating$", "0", "false"],
            // the alias reads (the phantom's windowFacts round trips —
            // served so the PRE-FIX failing sample actually builds it)
            ["^attr clients\\.focus\\.tag$", "0", "work"],
            ["^attr clients\\.focus\\.title$", "0", "the window"],
            ["^attr clients\\.focus\\.minimized$", "0", "false"],
            ["^attr clients\\.focus\\.floating$", "0", "false"],
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
        ]);
        process.env.ROFI_FAKE_RC = "1"; // escape — the rows are the point
        const stdinPath = join(tmp, "mock.stdin");
        process.env.HERBCTL_MOCK_STDIN = stdinPath;
        await findMachine("");
        const rows = readFileSync(stdinPath, "utf8").split("\n").filter(Boolean);
        expect(rows.filter((r) => r.startsWith("the window")).length).toBe(1);
        expect(rows.some((r) => r.includes("(focus)"))).toBe(false);
    });
});
