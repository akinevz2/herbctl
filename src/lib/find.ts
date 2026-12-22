// src/lib/find.ts — the `find` machine: bare, the GLOBAL WINDOW
// SELECTOR; with a needle, the needle resolves to a TAG first, else
// it PRE-FILLS the selector's rofi filter.
//
//   herbctl find              the global window selector
//   herbctl find <string>
//
// BARE: every managed window, one rofi entry apiece, carrying the
// four facts that matter for choosing:
//   [title] · [tag] · minimized? · floating?
// (the title leads so typing filters on it). Enter focuses the
// selected window (jumpto — carries the tag switch); a submitted
// line that names NO row is the CREATE RULE — the line becomes a
// tag (add + use, the single-press create: real rofi replies with
// the typed line itself, the mock with a blank carrying the
// pre-filled filter). Scroll up/down focuses the PREVIOUS/NEXT
// window in the list and reopens the selector on it, Escape closes.
//
// WITH A NEEDLE:
//   1. a tag named <string> exists → `use` it (one herbstclient call —
//      the failure IS the miss, the fail-soft contract).
//   2. otherwise the FULL entry list opens with the needle as the
//      rofi filter (pre-typed): rofi's own matching selects the
//      window — no pre-filtering here, the input is a FILTER, never
//      a row one would have to type out.
//
// The rofi loop relies on the scroll bindings being CUSTOM exits
// (-kb-custom-1/2 = ScrollUp/ScrollDown, the default ml-* scroll
// navigation cleared): scroll no longer moves the selection, it EXITS
// — the loop focuses idx±1 itself (wraparound) and reopens with
// -selected-row on it. Every reopen re-filters with the original
// needle, so the search context never drifts.

import { listTags } from "./allocate.js";
import { asBool, attrValue, hc, listClients } from "./hc.js";
import {
    BLANK,
    SCROLLED_DOWN,
    SCROLLED_UP,
    SUBMITTED,
    rofiMenu,
} from "./rofi.js";

/** Usage line, thrown by the verb (the collapsed-verb convention). */
export const USAGE = "Usage: herbctl find [string]";

/** The bare invocation: the needle that names nothing — the global selector. */
const NO_NEEDLE = "";
/** indexOf's miss: the submitted line names no row. */
const NO_ROW = -1;
/** The cursor fallback when no focused row matches. */
const FIRST_ROW = 0;

/** One selector entry: the window's four facts, and what rofi shows. */
export interface FindEntry {
    /** The hlwm window id ("0x…"). */
    wid: string;
    /** The client title. */
    title: string;
    /** The tag the window lives on. */
    tag: string;
    /** Minimized (hidden) state. */
    min: boolean;
    /** Floating state. */
    floating: boolean;
}

/** The rofi line: title leads (the filter target), then tag, then the
 *  state markers — the four facts of the selector contract. */
export function entryText(e: FindEntry): string {
    // the title is NORMALIZED: the TUIs append " (focus)" to whichever
    // instance holds focus — the marker follows every preview jump and
    // the rendered entries reshuffled mid-scroll (the intrusive
    // "(focus)" entry that broke the scroll). The display strips it:
    // the window's identity is the wid, the states below are ours.
    const displayTitle = e.title.replace(/ \(focus\)$/, "");
    const states = [
        e.tag,
        ...(e.min ? ["minimized"] : []),
        ...(e.floating ? ["floating"] : []),
    ];
    return [displayTitle, ...states].join(" · ");
}

/** Read one window's four facts; null when it vanished mid-scan. */
async function windowFacts(wid: string): Promise<FindEntry | null> {
    const [title, tag, min, floating] = await Promise.all([
        attrValue<string>(`clients.${wid}.title`),
        attrValue<string>(`clients.${wid}.tag`),
        attrValue<string>(`clients.${wid}.minimized`),
        attrValue<string>(`clients.${wid}.floating`),
    ]);
    if (title === null) return null;
    return {
        wid,
        title,
        tag: tag ?? "?",
        min: asBool(min),
        floating: asBool(floating),
    };
}

/** Every managed window's facts, in the ERGONOMIC order: grouped by
 *  the TAG (the tag index order — work before term, not the attr tree
 *  scramble), the windows within a tag in their WM order (the stable
 *  sort preserves the attr-tree order inside a tag). */
export async function allEntries(): Promise<FindEntry[]> {
    const entries: FindEntry[] = [];
    const seenWids = new Set<string>();
    for (const wid of await listClients()) {
        if (seenWids.has(wid)) continue; // ONE entry per window
        seenWids.add(wid);
        const e = await windowFacts(wid);
        if (e !== null) entries.push(e);
    }
    const tagIndex = new Map((await listTags()).map((name, index) => [name, index]));
    const UNPLACED = Number.MAX_SAFE_INTEGER; // a tag missing from the map sinks last
    const byTagIndex = (a: FindEntry, b: FindEntry): number =>
        (tagIndex.get(a.tag) ?? UNPLACED) - (tagIndex.get(b.tag) ?? UNPLACED);
    entries.sort(byTagIndex);
    return entries;
}

/** `jumpto` — focus a window, carrying the tag switch. Fail-soft. */
async function jumpto(wid: string): Promise<void> {
    await hc("jumpto", wid);
}

/** the row KINDS: a WINDOW row's wid jumps (carrying the tag switch);
 *  a TAG row enters the tag via use. */
export const WINDOW = "client" as const;
export const TAG = "tag" as const;

/** a selector row: a WINDOW (the wid jumps) or a TAG (use enters it) */
export type SelectorEntry =
    | { kind: typeof WINDOW; entry: FindEntry }
    | { kind: typeof TAG; tag: string };

/** the cursor clamped into the existing row range (the last row when
 *  firstHighlight overshoots; row 0 when the list is empty). */
const clampCursor = (cursor: number, count: number): number =>
    Math.min(cursor, Math.max(count - 1, 0));

/** the ring advance: the cursor steps over the rows with the ends
 *  joined — the wraparound (SCROLLED_UP off row 0 lands on the last). */
const ringAdvance = (cursor: number, step: number, count: number): number =>
    (cursor + step + count) % count;

/** the selector loop over CLIENTS (tag-sorted) followed by TAGS;
 *  `filter` pre-types the needle; `initial` preselects the focused
 *  client's row — or the focused TAG's row when the tag holds no
 *  windows. The CREATE RULE: a submitted line that names NO row
 *  creates and focuses it as a new tag — real rofi replies with the
 *  TYPED line when nothing matches (the line itself is the intent),
 *  the test mock replies blank (the pre-filled filter is the
 *  intent). The scroll (Control+Up/Down) previews the neighbouring
 *  WINDOW and reopens on it; scrolling over a tag previews nothing
 *  (a tag switch is not a preview). */
async function selectorLoop(
    rows: SelectorEntry[],
    filter: string,
    firstHighlight = FIRST_ROW,
): Promise<void> {
    // the texts are UNIQUE (duplicate titles get the wid suffix) and
    // REBUILT on every reopen: the TUIs rewrite their titles with the
    // focus state ((focus) <-> the wid decorations) — a list captured
    // once desynced the preview (the scroll-iterator wedged between
    // the two renderings of the same window)
    const render = (rs: SelectorEntry[]): string[] => {
        const seen = new Map<string, number>();
        return rs.map((r) => {
            const base = r.kind === WINDOW ? entryText(r.entry) : r.tag;
            const occurrences = seen.get(base) ?? 0;
            seen.set(base, occurrences + 1);
            return occurrences === 0 ? base
                : r.kind === WINDOW ? `${base} (${r.entry.wid})` : `${base} (tag)`;
        });
    };
    const rowCount = rows.length;
    let highlight = clampCursor(firstHighlight, rowCount);
    let reopen = true; // the SCROLLED_* cases re-enter the menu
    while (reopen) {
        reopen = false; // every path below closes it, unless it re-opens
        const texts = render(rows);
        const { rc, selection } = await rofiMenu({
            prompt: "find",
            entries: texts,
            filter,
            selectedRow: highlight,
            scroll: "exit",
        });
        if (rc === SUBMITTED) {
            // the selection resolves to the row INDEX (the texts are
            // this reopen's rendering — the index is the identity)
            const selectedIndex = texts.indexOf(selection);
            const selected = selectedIndex === NO_ROW ? undefined : rows[selectedIndex];
            if (selected === undefined) {
                // THE CREATE RULE: the submitted line names no row.
                // Real rofi replies with the TYPED line when nothing
                // matches (the line itself is the intent); the mock
                // replies blank, carrying the pre-filled filter as the
                // intent. Either shape names nothing that exists —
                // create and focus it as a tag, the single-press
                // create: the SAME outcome the argv needle produces
                // (`find <unmatched>` → add + use). The no-op reply
                // (blank over an empty filter) stays a no-op.
                const intent = selection === BLANK ? filter : selection;
                if (intent !== NO_NEEDLE) await createTag(intent);
                return;
            }
            if (selected.kind === WINDOW) await jumpto(selected.entry.wid);
            else await hc("use", selected.tag);
            return;
        }
        if (rc === SCROLLED_UP || rc === SCROLLED_DOWN) {
            // Scroll: preview the neighbour WINDOW (wraparound) and
            // reopen on it; a TAG row previews nothing.
            const step = rc === SCROLLED_UP ? -1 : 1;
            highlight = ringAdvance(highlight, step, rowCount);
            const neighbour = rows[highlight];
            if (neighbour.kind === "client") await jumpto(neighbour.entry.wid);
            reopen = true;
            continue;
        }
        return; // CANCELLED — Escape, the spawn failed, or anything unhandled: done
    }
}

/** create the tag and focus it (the create rule's executor); the
 *  failure (an invalid name) stays quiet — fail-soft. */
async function createTag(name: string): Promise<void> {
    if ((await hc("add", name)) === null) return;
    await hc("use", name);
}

/** the selector rows: the clients (tag-sorted, the allEntries order)
 *  followed by the TAGS (the tag index order) */
async function selectorRows(): Promise<SelectorEntry[]> {
    const rows: SelectorEntry[] = (await allEntries())
        .map((entry) => ({ kind: WINDOW, entry }));
    for (const tag of await listTags()) {
        rows.push({ kind: TAG, tag });
    }
    return rows;
}

/** the selector's initial index: the FOCUSED client's entry, or the
 *  FOCUSED TAG's row (the tag holds no windows — the user is looking
 *  at an empty workspace and gets their own tag highlighted). */
async function focusedPreselection(rows: SelectorEntry[]): Promise<number> {
    const focusedWid = await attrValue<string>("clients.focus.winid");
    if (focusedWid !== null) {
        const isFocusedClient = (r: SelectorEntry): boolean =>
            r.kind === WINDOW && r.entry.wid === focusedWid;
        const focusedAt = rows.findIndex(isFocusedClient);
        if (focusedAt !== NO_ROW) return focusedAt;
    }
    const focusedTag = await attrValue<string>("tags.focus.name");
    if (focusedTag !== null) {
        const isFocusedTag = (r: SelectorEntry): boolean =>
            r.kind === TAG && r.tag === focusedTag;
        const focusedAt = rows.findIndex(isFocusedTag);
        if (focusedAt !== NO_ROW) return focusedAt;
    }
    return FIRST_ROW;
}

/** The full find machine. See the file head. */
export async function findMachine(needle: string): Promise<void> {
    // BARE: the global window selector — the clients (tag-sorted)
    // followed by the tags; the FOCUSED client's entry is the
    // preselected row, else the focused TAG's row.
    if (needle === NO_NEEDLE) {
        const rows = await selectorRows();
        if (rows.length === 0) return;
        await selectorLoop(rows, "", await focusedPreselection(rows));
        return;
    }

    // 1. the tag shortcut: `use` succeeds exactly when the tag exists
    //    (and switches to it in the same call) — the failure IS the miss.
    const tagSwitched = await hc("use", needle);
    if (tagSwitched !== null) return;

    // 2. the needle names no tag: a needle that also matches NO
    //    window title is a tag intent — CREATE and focus it (the
    //    single-press flow from the palette); otherwise the selector
    //    opens with the needle as the pre-filled rofi filter and
    //    rofi's own matching does the selecting.
    const rows = await selectorRows();
    if (rows.length === 0) return;
    const needleLower = needle.toLowerCase();
    const titleCarriesNeedle = (title: string): boolean =>
        title.toLowerCase().includes(needleLower);
    const needleInATitle = rows.some((r) => r.kind === WINDOW
        && titleCarriesNeedle(r.entry.title));
    if (!needleInATitle) return await createTag(needle);
    await selectorLoop(rows, needle, await focusedPreselection(rows));
}
