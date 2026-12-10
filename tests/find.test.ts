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
    for (const k of ["HERBSTCTL_MOCK_LOG", "HERBSTCTL_MOCK_SCENARIO", "ROFI_FAKE_RC", "ROFI_FAKE_OUT"]) {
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

    test("the create rule works from the WINDOW selector too", async () => {
        scenario([
            ...oneClient(),
            ...TAGS_ROWS(),
            ["^attr tags\\.focus\\.name$", "0", "work"],
            ["^attr clients\\.focus\\.winid$", "0", "0x9"],
            ["^use newtag$", "1", ""]],
        );
        await findMachine("newtag"); // use fails -> the selector
        expect(log().filter((c) => c[0] === "-dmenu").length).toBe(1);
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
});
