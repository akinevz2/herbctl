// src/lib/hlwm.ts — THE TYPED HERBSTLUFTWM DOMAIN MODEL. The
// reference types for hlwm's windows (clients), tags and tiling
// frames, resolved through lib/hc's attr-tree and dump readers —
// ONE parse, ONE shape, the whole repo's consumers (herbctl verbs,
// the engage plugin) read these instead of re-parsing raw dumps.
//
// The dump parser is the faithful port of the engage plugin's
// registry/placement.ts parseDump (the submodule's de-facto
// duplicate — this file is now the upstream reference; engage keeps
// a runtime copy until a package dependency links them).

import { attrTree, attrValue, hc, num } from "./hc.js";
import type { AttrNode as HcAttrNode, Client as HcClient, Tag as HcTag } from "hlwmlib";

// ── clients (windows) ────────────────────────────────────────────────
//
// hlwmlib is the sole-owner depot home for the Kinds: Tag, Client,
// AttrNode re-export here (the Hlwm* wire shapes stay — they carry
// this repo's read contracts) with the canonical mapper below.

export type {
    AttrNode as HlwmlibAttrNode,
    Client as HlwmlibClient,
    Tag as HlwmlibTag,
} from "hlwmlib";

/** One hlwm client — one managed window. The `title` is the window's
 *  WM title (opencode TUIs render `OC | <session-title>…`); `tag`
 *  names the workspace tag the client lives on (read-only in this
 *  hlwm build); the booleans are NATIVE booleans (herbstutil's
 *  parseAttr types them — never compare against "true" strings). */
export interface HlwmClient {
    readonly wid: string;
    readonly title: string;
    readonly tag: string;
    readonly pid: number;
    readonly minimized: boolean;
    readonly floating: boolean;
    readonly cls: string;
}

/** Map the repo's wire shape onto the CANONICAL hlwmlib Client (the
 *  depot contract; polyframes' `cls`-named field and hlwmi's `winid`
 *  mapper mirror this term). */
export function asClient(c: HlwmClient): HcClient {
    return {
        wid: c.wid,
        cls: c.cls,
        min: c.minimized,
        title: c.title,
        tag: c.tag,
        pid: c.pid || undefined,
        minimized: c.minimized,
        floating: c.floating,
    };
}

/** Map an hlwmlib Tag onto HlwmTag (the repo's read contract). */
export function fromHlwmlibTag(t: HcTag, focused: boolean): HlwmTag {
    return { index: t.index, name: t.name, focused };
}

/** All managed clients (the `clients.` attr subtree, every tag). */
export async function clients(): Promise<HlwmClient[]> {
    const root = await attrTree("clients.");
    const wids = root?.children ?? [];
    const out: HlwmClient[] = [];
    for (const wid of wids) {
        const c = await client(wid);
        if (c) out.push(c);
    }
    return out;
}

/** One client by wid, or null (vanished / unreachable WM). */
export async function client(wid: string): Promise<HlwmClient | null> {
    if (!/^0x[0-9a-fA-F]+$/.test(wid)) return null;
    const root = await attrTree(`clients.${wid}`);
    if (root === null) return null;
    const a = root.attributes;
    const pick = (key: string): string => String(a[key] ?? "");
    return {
        wid: pick("winid") || wid,
        title: pick("title"),
        tag: pick("tag"),
        pid: num(a["pid"], 0),
        minimized: a["minimized"] === true || a["minimized"] === "true",
        floating: a["floating"] === true || a["floating"] === "true",
        cls: pick("class"),
    };
}

/** The focused client, or null (no client holds focus). The focus
 *  node IS the client's node — built directly from its attributes
 *  (no second round trip). */
export async function focusedClient(): Promise<HlwmClient | null> {
    const t = await attrTree("clients.focus");
    if (t === null) return null;
    const wid = String(t.attributes["winid"] ?? "").match(/0x[0-9a-fA-F]+/)?.[0] ?? "";
    if (wid === "") return null;
    const a = t.attributes;
    const pick = (key: string): string => String(a[key] ?? "");
    return {
        wid: pick("winid") || wid,
        title: pick("title"),
        tag: pick("tag"),
        pid: num(a["pid"], 0),
        minimized: a["minimized"] === true || a["minimized"] === "true",
        floating: a["floating"] === true || a["floating"] === "true",
        cls: pick("class"),
    };
}

// ── tags (workspaces) ────────────────────────────────────────────────

/** One hlwm tag — one workspace. `index` is the 1-based attr slot;
 *  `focused` is true when the tag is the currently VIEWED one. */
export interface HlwmTag {
    readonly index: number;
    readonly name: string;
    readonly focused: boolean;
}

/** All tags, in attr order (the registry contract stops at the first
 *  unset slot — the same enumeration every verb already follows). */
export async function tags(): Promise<HlwmTag[]> {
    const out: HlwmTag[] = [];
    for (let i = 1; i <= 30; i++) {
        const name = await attrValue<string>(`tags.${i}.name`);
        if (name === null || name === undefined) break;
        out.push({ index: i, name, focused: false });
    }
    const view = await attrValue<string>("tags.focus.name");
    return out.map((t) => ({ ...t, focused: t.name === view }));
}

/** The viewed tag, or null. */
export async function focusedTag(): Promise<HlwmTag | null> {
    const name = await attrValue<string>("tags.focus.name");
    return name === null || name === undefined
        ? null
        : { index: 0, name: String(name), focused: true };
}

// ── the tiling tree (frames + layouts) ───────────────────────────────

/** One node of the hlwm tiling tree: a `split` (two children, a
 *  layout spec) or a `clients` frame (leaf, holds the wids). */
export interface FrameNode {
    type: "split" | "clients";
    /** the frame's layout spec ("horizontal:0.5:0", …) or null */
    layout: string | null;
    children: FrameNode[];
    /** the client wids directly inside (only for `clients` frames) */
    clients: string[];
}

/** The tiling tree of ONE tag: `herbstclient dump <tag>`, parsed. */
export async function frameTree(tag: string): Promise<FrameNode | null> {
    return parseDump((await hc("dump", tag))?.stdout ?? "");
}

/** The VIEWED tag's tiling tree (`herbstclient dump`). */
export async function focusedFrameTree(): Promise<FrameNode | null> {
    return parseDump((await hc("dump"))?.stdout ?? "");
}

/** Parses one hlwm dump s-expression:
 *  `(clients horizontal:0 0x1 0x2)` / `(split horizontal:0.5:0 …)`. */
export function parseDump(text: string): FrameNode | null {
    const tokens = text.match(/\(|\)|[^\s()]+/g) ?? [];
    let pos = 0;
    const parseNode = (): FrameNode | null => {
        if (tokens[pos] !== "(") return null;
        pos++;
        const head = tokens[pos++] ?? "";
        const type: FrameNode["type"] = head === "clients" || head === "split" ? head : "clients";
        const node: FrameNode = { type, layout: null, children: [], clients: [] };
        // the first argument of both frame kinds is the layout spec
        if (tokens[pos] && !tokens[pos].startsWith("(")) node.layout = tokens[pos++];
        if (type === "clients") {
            while (pos < tokens.length && tokens[pos] !== ")") {
                const t = tokens[pos++];
                if (t?.startsWith("0x")) node.clients.push(t);
            }
        } else {
            while (pos < tokens.length && tokens[pos] !== ")") {
                const child = parseNode();
                if (!child) break;
                node.children.push(child);
            }
        }
        if (tokens[pos] === ")") pos++;
        return node;
    };
    const root = parseNode();
    return root?.type === "clients" || root?.type === "split" ? root : null;
}

/** The frame path ("root", "root.0", "root.1.0", …) holding a wid.
 *  The index chain is split-order (hlwm's child indexing). */
export function findFramePath(root: FrameNode, winid: string): string | null {
    const walk = (node: FrameNode, path: string): string | null => {
        if (node.clients.includes(winid)) return path || "root";
        for (let i = 0; i < node.children.length; i++) {
            const found = walk(node.children[i], path ? `${path}.${i}` : String(i));
            if (found) return found;
        }
        return null;
    };
    return walk(root, "");
}
