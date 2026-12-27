// tests/open-palette.test.ts — the completion palette's
// PREFIX-EMBEDDED dropdown representation:
//
//   1. every selectable row carries the ENTIRE typed command prefix,
//      and the menu opens pre-filled with that prefix (the prefix can
//      never hide an option — a row survives a filter it contains)
//   2. the accept-side strip recovers the TOKEN from a row the
//      palette itself built; a typed continuation arrives carrying
//      the prefix and strips back to what the user typed beyond it
//   3. the object-level preselection indexes the FED rows (the blank
//      offset + the static tokens preceding the objects)

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the verbs registry initializes FIRST (open.ts sits inside its import
// cycle — VERB_OBJECTS is read at runtime, but the COMMANDS array is
// built at module evaluation)
import { registerVerbSurface } from "../src/verbs.js";
import { runPalette } from "../src/commands/open";

// the registry fills once at boot — the tests are the boot here
registerVerbSurface();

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

/** the stdin rows of the FIRST rofi invocation (the fed menu) */
function rofiStdin(): string[] {
    return readFileSync(join(tmp, "mock.stdin"), "utf8").split("\n").filter(Boolean);
}

/** the detached submitLine script lands in the mock herbctl
 *  asynchronously — poll the log until the invocation shows (or
 *  time out; the assertion then fails with the log as evidence) */
async function waitForLog(line: string[], tries = 40): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
        if (log().some((l) => l.length === line.length && l.every((v, j) => v === line[j]))) {
            return true;
        }
        await new Promise((r) => setTimeout(r, 50));
    }
    return false;
}

/** the detached-notification poll: some logged line whose JOINED argv
 *  contains the given fragment (the dunstify calls) */
async function waitForLogLine(fragment: string, tries = 40): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
        if (log().some((l) => l.join(" ").includes(fragment))) return true;
        await new Promise((r) => setTimeout(r, 50));
    }
    return false;
}

beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "herbctl-open-"));
    logPath = join(tmp, "mock.log");
    scenarioPath = join(tmp, "mock.scenario");
    writeFileSync(logPath, "");
    for (const f of ["herbstclient", "rofi", "herbctl", "dunstify"]) {
        chmodSync(join(FIX, f), 0o755);
    }
    savedPath = process.env.PATH ?? "";
    process.env.PATH = `${FIX}:${savedPath}`;
    process.env.HERBSTCTL_MOCK_LOG = logPath;
    process.env.HERBSTCTL_MOCK_SCENARIO = scenarioPath;
    process.env.HERBSTCTL_MOCK_STRICT = "1";
    process.env.HERBSTCTL_MOCK_UNEXPECTED = join(tmp, "mock.unexpected");
    process.env.ROFI_FAKE_RC = "1"; // escape by default — the rows are the point
    process.env.ROFI_FAKE_OUT = "";
    process.env.HERBCTL_MOCK_STDIN = join(tmp, "mock.stdin");
});

afterEach(() => {
    process.env.PATH = savedPath;
    for (const k of [
        "HERBSTCTL_MOCK_LOG", "HERBSTCTL_MOCK_SCENARIO",
        "ROFI_FAKE_RC", "ROFI_FAKE_OUT", "HERBCTL_MOCK_STDIN",
        "HERBSTCTL_MOCK_STRICT", "HERBSTCTL_MOCK_UNEXPECTED",
        "ROFI_FAKE_RC_SEQ", "ROFI_FAKE_OUT_SEQ", "TERMINAL",
    ]) {
        delete process.env[k];
    }
    rmSync(tmp, { recursive: true, force: true });
});

/** one managed client on tag `work` + the tags (the find level's
 *  object collection round trips) */
function findLevelScenario(): Array<[string, string, string]> {
    return [
        ["^attr clients\\.$", "0",
         "The managed windows.\\n\\n1 children:\\n  0x9."],
        ["^attr clients\\.0x9\\.tag$", "0", "work"],
        ["^attr clients\\.0x9\\.title$", "0", "the window"],
        ["^attr clients\\.0x9\\.minimized$", "0", "false"],
        ["^attr clients\\.0x9\\.floating$", "0", "false"],
        ["attr tags\\.0\\.name$", "0", "work"],
        ["attr tags\\.1\\.name$", "0", "term"],
        ["attr tags\\.[2-7]\\.name$", "1", ""],
        ["attr tags\\.$", "0", TAGS_DUMP.replaceAll("\n", "\\n")],
        ["^attr tags\\.focus\\.name$", "0", "work"],
        ["^attr clients\\.focus\\.winid$", "0", "0x9"],
    ];
}

describe("the completion palette's prefix-embedded menus", () => {
    test("the root level: every row embeds the prefix, the blunder row is last, the prompt reads >", async () => {
        await runPalette(["herbctl"]);
        const argv = rofiArgv();
        expect(argv[argv.indexOf("-p") + 1]).toBe(">");
        const filterAt = argv.indexOf("-filter");
        expect(filterAt).toBeGreaterThan(-1);
        expect(argv[filterAt + 1]).toBe("herbctl ");
        // the chomp lives on Ctrl+BackSpace (the BackSpace revert),
        // the word-delete keeps Alt+BackSpace, and the Ctrl+Tab
        // blunder-row jump is armed (Control+Tab released by mode-next)
        expect(argv[argv.indexOf("-kb-custom-5") + 1]).toBe("Control+BackSpace");
        expect(argv[argv.indexOf("-kb-remove-word-back") + 1]).toBe("Alt+BackSpace");
        expect(argv[argv.indexOf("-kb-row-last") + 1]).toBe("End,Control+Tab");
        expect(argv[argv.indexOf("-kb-mode-next") + 1]).toBe("Shift+Right");
        // the mouse: a single left click submits (the accept claims
        // MousePrimary; the default select is cleared)
        expect(argv[argv.indexOf("-me-select-entry") + 1]).toBe("");
        expect(argv[argv.indexOf("-me-accept-entry") + 1]).toBe("MousePrimary");
        // every completion row carries the entire prefix; the blunder
        // row reads `> <prefix>` and is LAST
        const rows = rofiStdin();
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[rows.length - 1]).toBe("> herbctl");
        for (const row of rows.slice(0, -1)) expect(row.startsWith("herbctl ")).toBe(true);
    });

    test("a verb level: the rows embed `herbctl find`, the blunder row reads `> herbctl find`", async () => {
        scenario(findLevelScenario());
        await runPalette(["find"]);
        const argv = rofiArgv();
        const filterAt = argv.indexOf("-filter");
        expect(argv[filterAt + 1]).toBe("herbctl find ");
        const rows = rofiStdin();
        expect(rows).toEqual([
            "herbctl find (leave empty)",
            "herbctl find the window · work",
            "herbctl find work",
            "herbctl find term",
            "> herbctl find",
        ]);
    });

    test("the object preselection indexes the FED rows (the focused client's row)", async () => {
        scenario(findLevelScenario());
        await runPalette(["find"]);
        const argv = rofiArgv();
        const at = argv.indexOf("-selected-row");
        // the only client row is row 1 — the blank entry ("(leave
        // empty)" — bare find = the global selector) now precedes the
        // fed rows; the preselection indexes the FOCUSED row
        expect(argv[at + 1]).toBe("1");
    });

    test("Return on an embedded object row strips back to the token and jumps", async () => {
        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC = "0";
        process.env.ROFI_FAKE_OUT = "herbctl find the window · work";
        await runPalette(["find"]);
        expect(log()).toContainEqual(["jumpto", "0x9"]);
    });

    test("a typed continuation arrives pre-prefilled and strips to what was typed", async () => {
        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC = "0";
        // the user's typed line as rofi emits it on a no-match accept:
        // the pre-filled prefix + what they typed beyond it
        process.env.ROFI_FAKE_OUT = "herbctl find hc";
        await runPalette(["find"]);
        // the stripped continuation is the submitted operand (the mock
        // herbctl logs its args without the program name)
        expect(await waitForLog(["find", "hc"])).toBe(true);
    });

    test("the -w editable tail: a typed line REPLACING the last prefix word strips to the replacement (the Mod-3 drift)", async () => {
        scenario(findLevelScenario());
        // the Mod-index prefill: `herbctl find 3` — the index digit is
        // the editable tail (b8d53a7d); the user replaces it with the
        // tag name and accepts (real rofi emits the typed line)
        process.env.ROFI_FAKE_RC = "0";
        process.env.ROFI_FAKE_OUT = "herbctl find config";
        await runPalette(["herbctl", "find", "3"], {
            noTrailingSpace: true,
            bareOnRootChomp: true,
        });
        // the token is the REPLACEMENT alone — never the whole typed
        // line as the quoted operand (`find 3 "herbctl find config"`)
        expect(await waitForLog(["find", "config"])).toBe(true);
        expect(log().some((l) => l.join(" ") === "find 3 herbctl find config")).toBe(false);
    });

    test("the BackSpace ascend: the whole-subverb chomp reopens the less specific level", async () => {        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC = "14"; // the BackSpace ascend
        await runPalette(["find"]);
        // TWO rofi invocations: the find level, then the chomped ROOT
        const menus = log().filter((c) => c[0] === "-dmenu");
        expect(menus.length).toBe(2);
        const filterAt = menus[1].indexOf("-filter");
        expect(menus[1][filterAt + 1]).toBe("herbctl ");
        // the alternate notification: the short summary, not the help
        // (the detached dunstify lands asynchronously — poll for it)
        expect(await waitForLogLine("completions")).toBe(true);
        const chomp = log().find((c) => c[0] === "-a" && c.join(" ").includes("completions"));
        expect(chomp?.join(" ")).toContain("press ctrlshift-return");
    });

    test("Ctrl-Shift-Return: the TILED help terminal, the maximize-action notification, the menu reopens", async () => {
        scenario(findLevelScenario());
        process.env.TERMINAL = "true"; // the spawn succeeds, no window
        process.env.ROFI_FAKE_RC_SEQ = "15,1"; // the help terminal (scroll mode), then escape
        await runPalette(["find"]);
        // the menu REOPENS (non-consuming): the second invocation exits 1
        const menus = log().filter((c) => c[0] === "-dmenu");
        expect(menus.length).toBe(2);
        // the notification: the default action maximizes the help window
        expect(await waitForLogLine("default,Maximize")).toBe(true);
        const note = log().find((c) => c.includes("default,Maximize"));
        expect(note?.join(" ")).toContain("herbctl find");
    });

    test("the BLUNDER row: Return REOPENS the prefix free-form (zero rows piped in)", async () => {
        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC_SEQ = "0,1"; // the blunder select, then escape
        process.env.ROFI_FAKE_OUT_SEQ = "> herbctl find,";
        await runPalette(["find"]);
        // TWO menus: the find level, then the free-form reopen
        const menus = log().filter((c) => c[0] === "-dmenu");
        expect(menus.length).toBe(2);
        // the free-form menu: the SAME prefix pre-filled, ZERO rows
        // (the mock's stdin capture holds the LAST invocation — menu 2)
        const filterAt = menus[1].indexOf("-filter");
        expect(menus[1][filterAt + 1]).toBe("herbctl find ");
        expect(rofiStdin()).toEqual([]);
    });

    test("the BLUNDER row: Tab opens the free-form state too", async () => {
        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC_SEQ = "12,1"; // the blunder select via Tab, then escape
        process.env.ROFI_FAKE_OUT_SEQ = "> herbctl find,";
        await runPalette(["find"]);
        expect(log().filter((c) => c[0] === "-dmenu").length).toBe(2);
        expect(rofiStdin()).toEqual([]);
    });

    test("the free-form state: Return delivers the typed line verbatim as the operand", async () => {
        scenario(findLevelScenario());
        // the blunder select, then the free-form submit
        process.env.ROFI_FAKE_RC_SEQ = "0,0";
        process.env.ROFI_FAKE_OUT_SEQ = "> herbctl find,herbctl find hc";
        await runPalette(["find"]);
        // the typed continuation (nothing intercepted it — the menu
        // had no rows) strips to the operand and goes out
        expect(await waitForLog(["find", "hc"])).toBe(true);
    });

    test("the free-form state: Ctrl+BackSpace backs out — the completions return", async () => {
        scenario(findLevelScenario());
        // the blunder select, the Ctrl+BackSpace back-out, then escape
        process.env.ROFI_FAKE_RC_SEQ = "0,14,1";
        process.env.ROFI_FAKE_OUT_SEQ = "> herbctl find,,";
        await runPalette(["find"]);
        // THREE menus: the find level, the free-form, the restored level
        const menus = log().filter((c) => c[0] === "-dmenu");
        expect(menus.length).toBe(3);
        // the third menu: the completions are BACK (the embedded rows)
        // and the level did NOT change (the same prefix, same filter)
        const filterAt = menus[2].indexOf("-filter");
        expect(menus[2][filterAt + 1]).toBe("herbctl find ");
        expect(rofiStdin()).toEqual([
            "herbctl find (leave empty)",
            "herbctl find the window · work",
            "herbctl find work",
            "herbctl find term",
            "> herbctl find",
        ]);
    });

    test("the BLUNDER row: Ctrl-Shift-Return keeps the uniform help-terminal rule", async () => {
        scenario(findLevelScenario());
        process.env.ROFI_FAKE_RC_SEQ = "15,1"; // the help-terminal slot at a scroll-mode level
        process.env.ROFI_FAKE_OUT_SEQ = "> herbctl find,";
        await runPalette(["find"]);
        // the help terminal spawned (the maximize-action notification)
        // and the menu REOPENS (non-consuming)
        const menus = log().filter((c) => c[0] === "-dmenu");
        expect(menus.length).toBe(2);
        expect(await waitForLogLine("default,Maximize")).toBe(true);
        // no free-form submission — no herbctl run
        expect(log().some((l) => l[0] === "find" && l[1] === "hc")).toBe(false);
    });

    test("spawnDetached + launchTerminal fail soft: a missing executable neither throws nor wedges", async () => {
        const { spawnDetached } = await import("../src/lib/rule-spawn");
        const { launchTerminal } = await import("../src/lib/terminal");
        // the ENOENT arrives as the child's ASYNC error event — an
        // unhandled event throws out of the emitter and fails the
        // suite (the CI shape: no dunstctl/dunstify on the PATH)
        expect(() => spawnDetached("definitely-not-a-real-binary-xyz", [])).not.toThrow();
        // bun throws SYNCHRONOUSLY when the terminal binary is
        // missing — the docstring's fail-soft null contract
        process.env.TERMINAL = "definitely-not-a-real-terminal-xyz";
        expect(await launchTerminal({ command: "true" })).toBeNull();
        delete process.env.TERMINAL;
    });
});
