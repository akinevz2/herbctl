// src/registry/verbs/jump.ts — the FIRST ported verb: the seven jump
// machines as steps. `prev`/`next` are FINE-GRAINED (the ring walk is
// four sentences, each paired with its call); the other five are still
// the compat machines — one sentence per machine, the whole hlwm chain
// spelled out as the call (the coarse adaptor level; their refinement
// is batch work).
//
// The machines live in lib/chains.ts; ringTarget (the degrade) is
// shared by tagCycle and the steps here — ONE implementation, two
// surfaces.

import type { VerbSpec } from "../spec.js";
import {
    hc,
    pure,
    step,
    steps,
    type Steps,
    whenPure,
} from "../steps.js";
import { verb } from "../spec.js";
import { attrValue, hc as spawnHc } from "../../lib/hc.js";
import {
    getDeck,
    getDedeck,
    getForward,
    jumpBackward,
    ringTarget,
    southExplode,
    tagStatus,
    type RingTarget,
    type TagStatusEntry,
} from "../../lib/chains.js";
import type { RunContext } from "../trace.js";

const BACKWARD_LAYERED_CHAIN: string[] = [
    "chain", ":", "lock", ":", "or",
    ",", "and",
    "!", "compare", "tags.focus.floating_focused", "=", "1",
    "!", "attr", "tags.focus.floating_focused", "off",
    ",", "and",
    "!", "compare", "tags.focus.curframe_wcount", "gt", "1",
    "!", "cycle", "-1",
    ",", "cycle_frame", "+1",
    ":", "unlock",
];

const SOUTH_CHAIN: string[] = [
    "chain", ":", "lock",
    ":",
    "or",
    ",", "and", ".", "compare", "tags.focus.urgent_count", "gt", "0", ".", "jumpto", "urgent",
    ",", "focus", "--level=frame", "down",
    ",", "and",
    ".", "attr", "tags.focus.floating_focused", "true",
    ".", "attr", "tags.focus.focused_client.floating", "off",
    ".", "attr", "tags.focus.focused_client.pseudotile", "off",
    ",", "and",
    "!", "compare", "tags.focus.curframe_wcount", "gt", "1",
    "!", "cycle", "-1",
    "!", "attr", "clients.focus.pseudotile", "off",
    ",", "pseudotile", "toggle",
    ":", "unlock",
];

const FORWARD_CHAIN: string[] = [
    "chain", ":", "lock", ":", "or",
    ",", "and",
    "!", "compare", "tags.focus.floating_focused", "=", "1",
    "!", "attr", "tags.focus.floating_focused", "off",
    ",", "and",
    "!", "compare", "tags.focus.curframe_wcount", "gt", "1",
    "!",
    "cycle", "-1",
    ",", "focus", "--level=frame", "up",
    ",", "cycle_frame",
    ":", "unlock",
];

const EXPLODE_CHAIN: string[] = [
    "or", ".",
    "and", ",", "compare", "tags.focus.frame_count", "gt", "1", ",", "cycle_frame", "-1",
    ".", "chain", "!", "split", "explode", "!", "cycle_frame",
];

const DECK_CHAIN: string[] = [
    "or",
    ",", "and",
    ".", "compare", "tags.focus.curframe_wcount", "gt", "3",
    ".", "cycle_layout", "+1", "max", "vertical", "grid", "horizontal",
    ",", "and",
    ".", "compare", "tags.focus.curframe_wcount", "=", "2",
    ".", "cycle_layout", "+1", "vertical", "max", "horizontal",
    ",", "cycle_layout", "-1", "vertical", "horizontal", "max",
];

const DEDECK_CHAIN: string[] = [
    "or",
    ".", "and",
    ",", "compare", "tags.focus.curframe_wcount", "gt", "1",
    ",", "cycle_layout", "+1", "max", "grid", "vertical",
    ".", "remove",
];

const SOUTH_ELSE_CHAIN: string[] = [
    "or",
    ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ".", "cycle_frame", "+1",
    ",", "cycle", "-1",
];

/** the ring walk for one direction (fine-grained: the degrade lives
 *  here, sentence by sentence) */
function ringWalk(dir: -1 | 1): Steps {
    const enter = (target: (ctx: RunContext) => RingTarget) =>
        async (ctx: RunContext) => {
            const t = target(ctx);
            if (t.kind !== "stay") await spawnHc("use", t.name);
        };
    return steps(
        step(
            "Read the tag ring once: one status char and name per tag, in index order.",
            [hc("tag_status")],
            async (ctx) => { ctx.values.ring = await tagStatus(); },
        ),
        step(
            "Read the focused tag's index.",
            [hc("attr", "tags.focus.index")],
            async (ctx) => { ctx.values.cur = await attrValue<number>("tags.focus.index"); },
        ),
        pure(
            "Walk the ring in the chosen direction: the first occupied (:) or urgent (!) tag is the target; empty (.) and monitor-visible (*) tags are passed over; when ONLY empty tags are passed over, the neighbour one step in the direction is the fallback (the degrade); otherwise the walker stays put.",
            "pure over the ring and index read before",
            async (ctx) => {
                const ring = ctx.values.ring as TagStatusEntry[] | undefined;
                const cur = ctx.values.cur as number | null | undefined;
                ctx.values.target = ring === undefined || ring === null || cur === undefined || cur === null
                    ? ({ kind: "stay" } as RingTarget)
                    : ringTarget(ring, cur, dir);
            },
        ),
        whenPure(
            "If the walk found an occupied or urgent tag, enter it.",
            "pure over the walk before",
            (ctx) => (ctx.values.target as RingTarget | undefined)?.kind === "target",
            step(
                "Enter the tag (hlwm focus follows the tag).",
                [hc("use", "<name>")],
                enter((ctx) => ctx.values.target as RingTarget),
            ),
            whenPure(
                "Otherwise, if the walk degraded (every other tag is empty), enter the neighbouring empty tag; if it stayed put, nothing is entered.",
                "pure over the walk before",
                (ctx) => (ctx.values.target as RingTarget | undefined)?.kind === "neighbour",
                step(
                    "Enter the neighbouring empty tag (the empty-tag cycle).",
                    [hc("use", "<name>")],
                    enter((ctx) => ctx.values.target as RingTarget),
                ),
            ),
        ),
    );
}

const DIRECTIONS: ReadonlyArray<{ name: string; help: string; steps?: Steps }> = [
    {
        name: "south",
        help: "single root child / max frame: cycle first; else cycle_frame first",
        steps: steps(
            step(
                "Read the focused tag's root layout and the focused frame's algorithm; when the root has a single child or the frame is max, leave the floating layer and cycle -1 within the frame when it holds more than one client (cycle_frame +1 at the edge); otherwise cycle_frame +1 across frames when there are several, else cycle -1 within the frame.",
                [
                    hc("attr", "tags.focus.tiling.root"),
                    hc("attr", "tags.focus.tiling.focused_frame.algorithm"),
                    hc(...SOUTH_CHAIN),
                    hc(...BACKWARD_LAYERED_CHAIN),
                    hc(...SOUTH_ELSE_CHAIN),
                ],
                async () => { await southExplode(); },
            ),
        ),
    },
    {
        name: "forward",
        help: "contravariant forward cycle (cycle -1 within the frame / cycle_frame fallback)",
        steps: steps(
            step(
                "Leave the floating layer, cycle -1 (leftwards) within the frame when it holds more than one client, focus the frame above, and cycle_frame as the last fallback.",
                [hc(...FORWARD_CHAIN)],
                async () => { await getForward(); },
            ),
        ),
    },
    {
        name: "backward",
        help: "contravariant backward cycle (cycle -1 / cycle_frame -1)",
        steps: steps(
            step(
                "Read the focused frame's algorithm and the tag's frame count; on a non-max frame, an unreadable count or a solo frame, explode (cycle_frame -1 when there are several frames, else split explode and cycle_frame); on a max tag with several frames, cycle_frame -1.",
                [
                    hc("attr", "tags.focus.tiling.focused_frame.algorithm"),
                    hc("attr", "tags.focus.frame_count"),
                    hc(...EXPLODE_CHAIN),
                    hc("cycle_frame", "-1"),
                ],
                async () => { await jumpBackward(); },
            ),
        ),
    },
    {
        name: "deck",
        help: "count-gated cycling",
        steps: steps(
            step(
                "Cycle the layout +1 over max/vertical/grid/horizontal when the frame holds more than three windows, over vertical/max/horizontal at exactly two, else cycle_layout -1 over vertical/horizontal/max.",
                [hc(...DECK_CHAIN)],
                async () => { await getDeck(); },
            ),
        ),
    },
    {
        name: "dedeck",
        help: "count-gated mix",
        steps: steps(
            step(
                "Mix in the max/grid/vertical layouts when the frame holds more than one window, else remove the focused frame.",
                [hc(...DEDECK_CHAIN)],
                async () => { await getDedeck(); },
            ),
        ),
    },
    {
        name: "prev",
        help: "the previous populated tag (empty skipped; all-empty ring: the previous tag)",
        steps: ringWalk(-1),
    },
    {
        name: "next",
        help: "the next populated tag (empty skipped; all-empty ring: the next tag)",
        steps: ringWalk(1),
    },
];

const jumpSpec: VerbSpec = verb({
    name: "jump",
    summary: "jump <south|forward|backward|deck|dedeck|prev|next>",
    modes: DIRECTIONS,
    args: [
        {
            name: "direction",
            description: "the jump machine",
            required: true,
            promptTitle: "jump direction",
            entries: DIRECTIONS.map((d) => d.name),
            validate: (v) =>
                DIRECTIONS.some((d) => d.name === v) ? undefined : `unknown direction '${v}'`,
        },
    ],
    steps: steps(),
    ported: true,
});

export default jumpSpec;
