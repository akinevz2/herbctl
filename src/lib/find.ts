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
// selected window (jumpto — carries the tag switch), scroll
// up/down focuses the PREVIOUS/NEXT window in the list and reopens
// the selector on it, Escape closes.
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
import { rofiMenu } from "./rofi.js";

/** Usage line, thrown by the verb (the collapsed-verb convention). */
export const USAGE = "Usage: herbctl find [string]";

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
    const title = e.title.replace(/ \(focus\)$/, "");
    const states = [
        e.tag,
        ...(e.min ? ["minimized"] : []),
        ...(e.floating ? ["floating"] : []),
    ];
    return [title, ...states].join(" · ");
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
    const tagOrder = new Map((await listTags()).map((n, i) => [n, i]));
    const Unknown = Number.MAX_SAFE_INTEGER;
    entries.sort((a, b) => (tagOrder.get(a.tag) ?? Unknown) - (tagOrder.get(b.tag) ?? Unknown));
    return entries;
}

/** Resolve a rofi selection back to its wid: an exact match against
 *  the RENDERED entry lines (the same rendering the menu showed —
 *  wid-suffixed when titles collide). Null when the selection is
 *  typed text with no exact entry (refusal — the loop just closes;
 *  the search string is the interface, not free text). */
export function selectionWid(
    selection: string,
    entries: FindEntry[],
): string | null {
    const idx = entryLines(entries).indexOf(selection);
    return idx === -1 ? null : entries[idx].wid;
}

/** Duplicate titles are wid-suffixed so every entry resolves
 *  uniquely; singles stay clean. */
export function entryLines(entries: FindEntry[]): string[] {
    const seen = new Map<string, number>(); // title → occurrence count
    for (const e of entries) seen.set(e.title, (seen.get(e.title) ?? 0) + 1);
    return entries.map((e) => {
        const text = entryText(e);
        return (seen.get(e.title) ?? 0) > 1 ? `${text} (${e.wid})` : text;
    });
}

/** `jumpto` — focus a window, carrying the tag switch. Fail-soft. */
async function jumpto(wid: string): Promise<void> {
    await hc("jumpto", wid);
}

/** a selector row: a WINDOW (the wid jumps) or a TAG (use enters it) */
export type SelectorEntry =
    | { kind: "client"; entry: FindEntry }
    | { kind: "tag"; tag: string };

/** the selector loop over CLIENTS (tag-sorted) followed by TAGS;
 *  `filter` pre-types the needle; `initial` preselects the focused
 *  client's row — or the focused TAG's row when the tag holds no
 *  windows. The CREATE RULE: submitting the EMPTY selection with a
 *  non-empty filter creates and focuses the filter text as a new tag.
 *  The scroll (Control+Up/Down) previews the neighbouring WINDOW and
 *  reopens on it; scrolling over a tag previews nothing (a tag switch
 *  is not a preview). */
async function selectorLoop(
    rows: SelectorEntry[],
    filter: string,
    initial = 0,
): Promise<void> {
    // the texts are UNIQUE (duplicate titles get the wid suffix) and
    // REBUILT on every reopen: the TUIs rewrite their titles with the
    // focus state ((focus) <-> the wid decorations) — a list captured
    // once desynced the preview (the scroll-iterator wedged between
    // the two renderings of the same window)
    const render = (rs: SelectorEntry[]): string[] => {
        const seen = new Map<string, number>();
        return rs.map((r) => {
            const base = r.kind === "client" ? entryText(r.entry) : r.tag;
            const n = seen.get(base) ?? 0;
            seen.set(base, n + 1);
            return n === 0 ? base
                : r.kind === "client" ? `${base} (${r.entry.wid})` : `${base} (tag)`;
        });
    };
    let idx = Math.min(initial, Math.max(rows.length - 1, 0));
    for (;;) {
        const texts = render(rows);
        const { rc, selection } = await rofiMenu({
            prompt: "find",
            entries: texts,
            filter,
            selectedRow: idx,
            scroll: "exit",
        });
        if (rc === 0) {
            // Return: focus the selected window or enter the tag; the
            // empty selection over a non-empty filter CREATES the tag.
            if (selection === "") {
                if (filter !== "") await createTag(filter);
                return;
            }
            // the selection resolves to the row INDEX (the texts are
            // this reopen's rendering — the index is the identity)
            const pickedAt = texts.indexOf(selection);
            const picked = pickedAt === -1 ? undefined : rows[pickedAt];
            if (picked?.kind === "client") await jumpto(picked.entry.wid);
            else if (picked?.kind === "tag") await hc("use", picked.tag);
            return;
        }
        if (rc === 10 || rc === 11) {
            // Scroll: preview the neighbour WINDOW (wraparound) and
            // reopen on it; a TAG row previews nothing.
            idx = (idx + (rc === 10 ? -1 : 1) + rows.length) % rows.length;
            const neighbour = rows[idx];
            if (neighbour.kind === "client") await jumpto(neighbour.entry.wid);
            continue;
        }
        return; // Escape / spawn failure / anything else: done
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
        .map((entry) => ({ kind: "client" as const, entry }));
    for (const tag of await listTags()) {
        rows.push({ kind: "tag" as const, tag });
    }
    return rows;
}

/** the selector's initial index: the FOCUSED client's entry, or the
 *  FOCUSED TAG's row (the tag holds no windows — the user is looking
 *  at an empty workspace and gets their own tag highlighted). */
async function focusedPreselection(rows: SelectorEntry[]): Promise<number> {
    const focusedWid = await attrValue<string>("clients.focus.winid");
    if (focusedWid !== null) {
        const idx = rows.findIndex((r) => r.kind === "client" && r.entry.wid === focusedWid);
        if (idx !== -1) return idx;
    }
    const focusedTag = await attrValue<string>("tags.focus.name");
    if (focusedTag !== null) {
        const idx = rows.findIndex((r) => r.kind === "tag" && r.tag === focusedTag);
        if (idx !== -1) return idx;
    }
    return 0;
}

/** The full find machine. See the file head. */
export async function findMachine(needle: string): Promise<void> {
    // BARE: the global window selector — the clients (tag-sorted)
    // followed by the tags; the FOCUSED client's entry is the
    // preselected row, else the focused TAG's row.
    if (needle === "") {
        const rows = await selectorRows();
        if (rows.length === 0) return;
        await selectorLoop(rows, "", await focusedPreselection(rows));
        return;
    }

    // 1. the tag shortcut: `use` succeeds exactly when the tag exists
    //    (and switches to it in the same call).
    if ((await hc("use", needle)) !== null) return;

    // 2. the needle names no tag: a needle that also matches NO
    //    window title is a tag intent — CREATE and focus it (the
    //    single-press flow from the palette); otherwise the selector
    //    opens with the needle as the pre-filled rofi filter and
    //    rofi's own matching does the selecting.
    const rows = await selectorRows();
    if (rows.length === 0) return;
    const lower = needle.toLowerCase();
    const titleMatch = rows.some((r) => r.kind === "client"
        && r.entry.title.toLowerCase().includes(lower));
    if (!titleMatch) return await createTag(needle);
    await selectorLoop(rows, needle, await focusedPreselection(rows));
}
