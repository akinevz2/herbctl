# herbctl — transitional draft descriptions (registry port input)

Status: DRAFTS + verifier verdicts, pre-assembly. One section per batch:
the draft table (the model's first pass) followed by the cross-verifier's
ROW verdicts (CONFIRM / DISAGREE / PARTIAL, with file:line evidence) and
the EXTRA rows for modes the draft missed.

How to use this file: correct opportunistically. A sentence you correct
here becomes the registry spec's --describe text for that verb; the
"calls issued" cell becomes its declared call templates. Where a verdict
DISAGREEs, the correct facts are already in the verdict line — fold them
into the row. EXTRA rows are real modes the draft omitted; give them a
sentence when you get to them, or leave them for the port.

Batches: movement (jump find shift move rotate tile focus unfocus zoom),
geometry (frame split float yank windows center fit corner resize),
allocate (fullscreen minimize hidden tag new add launch once terminal
dismiss), surfaces (open track verify remove expand reload xkill
completions).


---

# movement

## draft

| verb | mode / subcommand | draft sentences (the implementation, one numbered sentence per chain step) | calls issued (in order) | prompts / pure steps | source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| jump | getSouth | 1) Check for urgent windows. 2) If found, focus down the floating layer. 3) If not, set `tags.focus.floating_focused` to true, and turn off pseudotile on focused client. 4) If still not >1 frame, cycle back one frame. 5) Finally, toggle pseudotile. | chain, :, lock, :, or, ,, and, ., compare, tags.focus.urgent_count, gt, 0, ., jumpto, urgent, ,, focus, --level=frame, down, ,, and, ., attr, tags.focus.floating_focused, true, ., attr, tags.focus.focused_client.floating, off, ., attr, tags.focus.focused_client.pseudotile, off, ,, and, !, compare, tags.focus.curframe_wcount, gt, 1, !, cycle, -1, !, attr, clients.focus.pseudotile, off, ,, pseudotile, toggle, | none | file:24-39 |
| jump | getForward | 1) Check if `tags.focus.floating_focused` is 1. 2) If not, check if frame count > 1. 3) If >1, cycle forward one frame. 4) Otherwise, focus one frame up. 5) Fallback to bare `cycle_frame`. | chain, :, lock, :, or, ,, and, !, compare, tags.focus.floating_focused, =, 1, !, attr, tags.focus.floating_focused, off, ,, and, !, compare, tags.focus.curframe_wcount, gt, 1, !, cycle, +1, ,, focus, --level=frame, up, ,, cycle_frame, :, unlock | none | file:49-60 |
| jump | jumpBackward | 1) Read algorithm and frame count. 2) If algorithm is 'max' OR frame count <= 1, execute `explodeFrame()`. 3) Otherwise, cycle frame back one. | attr, tags.focus.tiling.focused_frame.algorithm, await attrValue("tags.focus.tiling.focused_frame.algorithm"), attrValue, tags.focus.frame_count, await attrValue<number>("tags.focus.frame_count"), hc, cycle_frame, -1 | none | file:71-78 |
| jump | explodeFrame | 1) Check if frame count > 1. 2) If so, cycle frame back one. 3) Otherwise, execute `chain, !, split, explode, !, cycle_frame`. | or, ., and, ,, compare, tags.focus.frame_count, gt, 1, ,, cycle_frame, -1, ., chain, !, split, explode, !, cycle_frame, | none | file:112-115 |
| jump | southExplode | 1) Retrieve the root attr tree. 2) Check children count (1 or "max" algorithm). 3) If so, execute `jumpBackwardLayered()`. 4) Otherwise, check if frame count > 1. 5) If >1, cycle frame forward one. 6) Otherwise, cycle back one. | attr, tags.focus.tiling.root, attrTree, tags.focus.tiling.root, ,, and, ,, compare, tags.focus.tiling.focused_frame.algorithm, =, max, ,, jumpBackwardLayered, ,, or, ,, and, ,, compare, tags.focus.frame_count, gt, 1, ,, cycle_frame, +1, ,, cycle, -1, | none | file:126-137 |
| jump | jumpBackwardLayered | 1) Check if `tags.focus.floating_focused` is NOT 1. 2) If so, check if frame count > 1. 3) If >1, cycle frame forward one. 4) Otherwise, cycle back one. | chain, :, lock, :, or, ,, and, !, compare, tags.focus.floating_focused, =, 1, !, attr, tags.focus.floating_focused, off, ,, and, !, compare, tags.focus.curframe_wcount, gt, 1, !, cycle, -1, ,, cycle_frame, +1, :, unlock | none | file:144-154 |
| jump | getDeck | 1) Check if frame count > 3. 2) If so, cycle layout forward using 'max', 'vertical', 'grid', 'horizontal'. 3) Check if frame count = 2. 4) If so, cycle layout forward using 'vertical', 'max', 'horizontal'. 5) Fallback: cycle layout back one. | or, ,, and, ., compare, tags.focus.curframe_wcount, gt, 3, ., cycle_layout, +1, max, vertical, grid, horizontal, ,, and, ., compare, tags.focus.curframe_wcount, =, 2, ., cycle_layout, +1, vertical, max, horizontal, ,, cycle_layout, -1, vertical, horizontal, max, | none | file:83-92 |
| jump | getDedeck | 1) Check if frame count > 1. 2) If so, cycle layout forward using 'max', 'grid', 'vertical'. 3) Otherwise, remove the focused frame. | or, ., and, ,, compare, tags.focus.curframe_wcount, gt, 1, ,, cycle_layout, +1, max, grid, vertical, ., remove, | none | file:99-105 |
| jump | tagStatus | 1) Read `tag_status`. 2) If null, return null. 3) Split stdout by tab and filter empty entries. 4) Map each entry to {char, name}. | tag_status | none | file:442-447 |
| jump | tagCycle | 1) Get `tagStatus`. 2) Get focused index (`cur`). 3) Determine `ringTarget` (target/neighbour/stay). 4) If stay, return null. 5) Otherwise, `enterTag` with target name. | tag_status, hc, tag_status, await attrValue<number>("tags.focus.index"), hc, use, name | none | file:441-505 |
| jump | jumpPrev | 1) Execute `tagCycle` with direction -1. | tag_cycle, -1 | none | file:509-510 |
| jump | jumpNext | 1) Execute `tagCycle` with direction 1. | tag_cycle, 1 | none | file:513-514 |
| find | Bare Selector | 1) List all clients. 2) For each client, read 4 facts (title, tag, min, floating). 3) Collect all entries. 4) Run `selectorLoop` with empty filter. | listClients, attr, clients.wid.title, attr, clients.wid.tag, attr, clients.wid.minimized, attr, clients.wid.floating, selectorLoop, entries, "", | none | file:81-160 |
| find | Needle Selector | 1) Try `hc("use", needle)`. 2) If successful, terminate. 3) If failed, list all clients and run `selectorLoop` with `needle` as filter. | hc, use, needle, listClients, attr, clients.wid.title, attr, clients.wid.tag, attr, clients.wid.minimized, attr, clients.wid.floating, selectorLoop, entries, needle, | none | file:164-171 |
| shift | shiftUp | 1) Check frame count > 1. 2) If so, cycle frame. 3) Otherwise, cycle back one. 4) Finally, cycle frame using `rotate`. | hc, or, ,, and, ., compare, tags.focus.frame_count, gt, 1, ., cycle_frame, !, cycle, -1, ,, chain, !, lock, !, rotate, !, unlock, | none | file:174-180 |
| shift | shiftDown | 1) Check if frame count = 0. 2) If so, remove the frame. 3) If frame count > 1, check for windows > 1. 4) If so, try `shift down`. 5) If not, chain: split bottom, then shift down. | hc, or, ,, and, ., compare, tags.focus.curframe_wcount, =, 0, ., remove, ,, and, ., compare, tags.focus.curframe_wcount, gt, 1, ., or, ,, shift, down, ,, chain, !, split, bottom, !, shift, down, | none | file:261-268 |
| shift | shiftLeft | 1) Try `shift left`. 2) If not, focus left frame. 3) Chain: split left, then shift left. | hc, or, ,, shift, left, ,, focus, left, --level=frame, ,, chain, ., split, left, ., shift, left, | none | file:276-280 |
| shift | shiftRight | 1) Try `shift right`. 2) If not, chain: split right, then focus right frame. | hc, or, ,, shift, right, ,, chain, ., split, right, ., focus, --level=frame, right, | none | file:288-290 |
| move | --to-float | 1) Read window ID. 2) Get layer mods. 3) If mods present, acquire lock. 4) Pre-layer: set `clients.wid.floating` to "on". 5) Run `op`. 6) Post-layer: if foreground, run chain: try set `tags.focus.floating_focused` to "on", `jumpto wid`, `bring wid`. 7) Release lock. 8) If no mods, run `op` directly. | hc, clients.focus.winid, attr, clients.wid.floating, attr, withLayerMods, wid, mods, op, hc, lock, hc, unlock, setAttr, clients.wid.floating, on, chain, ., try, set_attr, tags.focus.floating_focused, on, ., jumpto, wid, ., bring, wid, | none | file:37-41 |
| move | --to-tiling | 1) Read window ID. 2) Get layer mods. 3) If mods present, acquire lock. 4) Pre-layer: run `floatFlagsChain(wid, "off")`. 5) Run `op`. 6) Post-layer: if foreground, run chain: try set `tags.focus.floating_focused` to "on", `jumpto wid`, `bring wid`. 7) Release lock. 8) If no mods, run `op` directly. | hc, clients.focus.winid, attr, withLayerMods, wid, mods, op, hc, lock, hc, unlock, floatFlagsChain, wid, "off", chain, ., try, set_attr, tags.focus.floating_focused, on, ., jumpto, wid, ., bring, wid, | none | file:37-41 |
| move | --foreground | 1) Read window ID. 2) Get layer mods. 3) If mods present, acquire lock. 4) Pre-layer: no layer write. 5) Run `op`. 6) Post-layer: if foreground, run chain: try set `tags.focus.floating_focused` to "on", `jumpto wid`, `bring wid`. 7) Release lock. 8) If no mods, run `op` directly. | hc, clients.focus.winid, attr, withLayerMods, wid, mods, op, hc, lock, hc, unlock, chain, ., try, set_attr, tags.focus.floating_focused, on, ., jumpto, wid, ., bring, wid, | none | file:37-41 |
| rotate | auto | 1) Check frame count < 3. 2) If so, run `rotate` machine. 3) If frame count > 1, run `cycle_frame` forward. 4) Otherwise, run `cycle` forward. | hc, or, ,, and, ., compare, tags.focus.frame_count, lt, 3, ., chain, !, lock, !, rotate, !, unlock, ,, and, ., compare, tags.focus.frame_count, gt, 1, ., cycle_frame, ,, cycle, +1, | none | file:215-220 |
| rotate | focus | 1) Check frame count > 1. 2) If so, run `cycle_frame` forward. 3) Otherwise, run `cycle` forward. | hc, or, ,, and, ., compare, tags.focus.frame_count, gt, 1, ., cycle_frame, ,, cycle, +1, | none | file:208-212 |
| rotate | smart | 1) Check if frame count >= threshold N. 2) If so, run `rotate` machine. 3) Otherwise, cycle frame back one. 4) Otherwise, cycle back one. | hc, or, ,, and, ., compare, tags.focus.frame_count, ge, String(threshold), ., chain, !, lock, !, rotate, !, unlock, ,, cycle, -1, | none | file:198-202 |
| tile | No widArg | 1) Read focused window ID. 2) Acquire WM lock. 3) Check if focused frame has 0 clients. 4) If so, stay put and return. 5) Guard: check if window is tiled and sole client (stay put/jumpto). 6) Find all leaf frames. 7) Identify best empty leaf frame by longest common prefix to focused frame. 8) If no empty frame, bring focused window, split auto, find new best empty leaf. 9) Point all ancestor selection attrs to the best leaf. 10) Bring window and jump to it, then unfloat. 11) Release lock. | hc, lock, hc, attr, tags.focus.curframe_wcount, =, 0, hc, jumpto, wid, attr, clients.wid.parent_frame.client_count, ,, attr, tags.focus.tiling.root, hc, collectLeaves, "", "", hc, attr, leafAttrPrefix, leaf, hc, lock, hc, attr, tags.focus.tiling.focused_frame.index, hc, collectLeaves, "", "", hc, attr, leafAttrPrefix, leaf, hc, lock, hc, attr, tags.focus.tiling.root, hc, attr, tags.focus.tiling.root.selection, d, | none | file:82-192 |
| tile | With widArg | 1) Read window ID (provided). 2) Acquire WM lock. 3) Find window's tag and focus the tag if different from current. 4) Unminimize the window. 5) Guard: check if window is tiled and sole client (jumpto/unfloat/stay put). 6) Proceed with empty frame search/split/selection pointing as per No widArg mode. 7) Release lock. | hc, lock, attr, clients.wid.tag, attr, tags.focus.name, hc, use, wtag, hc, attr, clients.wid.minimized, "false", hc, lock, hc, attr, clients.wid.parent_frame.client_count, ,, hc, jumpto, wid, hc, attr, clients.wid.floating, "off", | none | file:82-127 |
| focus | primary mode | 1) Find first visible float on focused tag. 2) Check `tags.focus.floating_focused`. 3) If FALSE: 4) Check if `tags.focus.floating_focused` can be set to "on". 5) If successful, terminate (float layer is focused). 6) If not, check if tiled frame algorithm is "max". 7) If max, acquire lock. 8) Pre-lift: unset fullscreen/pseudotile. 9) Record pre-lift geometry via `getenv`. 10) Set `clients.wid.floating` to "on". 11) Place centered in TAG ROOT geometry. 12) Foreground the float session (try set `tags.focus.floating_focused` to "on", `jumpto wid`, `bring wid`). 13) Check if focused frame client count is 0; if so, `remove` frame. 14) Fit to root. 15) Release lock. 16) If TRUE: 17) Read saved geometry for `wid`. 18) If present, set geometry and unset env var. 19) Unfloat the window. 20) Set `tags.focus.floating_focused` to "off". | attrRaw, tags.focus.name, firstVisibleFloat, tag, attrRaw, tags.focus.floating_focused, ff, hc, attr, tags.focus.floating_focused, "on", hc, attrRaw, tags.focus.tiling.focused_frame.algorithm, algo, hc, lock, hc, attr, clients.wid.fullscreen, "off", hc, attr, clients.wid.pseudotile, "off", hc, setAttr, clients.wid.floating, "on", placeCenteredIn, wid, tags.focus.tiling.root.content_geometry, hc, chain, ., try, set_attr, tags.focus.floating_focused, "on", ., jumpto, wid, ., bring, wid, hc, attrRaw, tags.focus.tiling.focused_frame.client_count, vcc, hc, remove, fitTo, wid, attrRaw, clients.wid.tag, tag, firstVisibleFloat, tag, attrRaw, tags.focus.floating_focused, ff, hc, attrRaw, clients.focus.winid, wid, attrRaw, clients.wid.floating_geometry, preGeo, hc, getenv, PF_FLOAT_GEO_wid, setAttr, clients.wid.floating_geometry, saved, hc, unsetenv, PF_FLOAT_GEO_wid, unfloatWid, orig, hc, attrRaw, tags.focus.floating_focused, "off", | none | file:35-132 |
| unfocus | primary mode | 1) Find first visible float on focused tag. 2) Check `tags.focus.floating_focused`. 3) If TRUE: 4) Get focused window ID or use pre-scanned float ID. 5) Check if focused frame has 0 clients. 6) If 0 clients, un-float into the empty focused frame. 7) If >0 clients, set `tags.focus.floating_focused` to "off" (float stays). 8) If FALSE: 9) Get focused tiled window ID. 10) Calculate and set the companion float geometry (capped at half root size). 11) Unconditionally un-float the tiled window. 12) If pre-existing float ID exists AND focused is TRUE, recall it (jumpto + placeCenteredIn). 13) If no pre-existing float, set `tags.focus.floating_focused` to "on". | attrRaw, tags.focus.name, firstVisibleFloat, tag, attrRaw, tags.focus.floating_focused, ff, attrRaw, clients.focus.winid, wid, attrRaw, tags.focus.curframe_wcount, cwc, floatFlagsChain, wid, "off", hc, attrRaw, tags.focus.floating_focused, "off", attrRaw, clients.focus.winid, tilingWid, attrRaw, tags.focus.tiling.root.content_geometry, rootGeom, attrRaw, clients.tilingWid.content_geometry, geo, hc, setAttr, clients.tilingWid.floating_geometry, w, h, hc, floatFlagsChain, tilingWid, "on", attrRaw, clients.focus.winid, tilingWid, firstVisibleFloat, tag, attrRaw, tags.focus.floating_focused, ff, hc, attrRaw, clients.focus.winid, tilingWid, hc, jumpto, floatWid, placeCenteredIn, floatWid, hc, attrRaw, tags.focus.floating_focused, "on", | none | file:34-145 |
| zoom | 1 (tiled) | 1) Get focused window ID. 2) Acquire WM lock. 3) Check if window is NOT maximized AND NOT floating. 4) Set fullscreen and pseudotile attributes to "off". 5) Compute quadrant geometry (width/height/x/y). 6) Set and confirm floating geometry and set `clients.wid.floating` to "on". 7) Foreground the float session (chain: try set `tags.focus.floating_focused` to "on", `jumpto wid`, `bring wid`). 8) Release lock. | attrRaw, clients.focus.winid, wid, hc, lock, hc, setAttr, clients.wid.fullscreen, "off", hc, setAttr, clients.wid.pseudotile, "off", computeQuadrant, wid, "root", setAttr, clients.wid.floating_geometry, width, height, setAttr, clients.wid.floating, "on", hc, chain, ., try, set_attr, tags.focus.floating_focused, "on", ., jumpto, wid, ., bring, wid, hc, unlock | none | file:30-76 |
| zoom | 2 (floating) | 1) Get window ID. 2) Acquire WM lock. 3) Check if window is floating AND NOT maximized. 4) Execute `hc_maximize` helper. 5) Release lock. | attrRaw, clients.focus.winid, wid, hc, lock, helper, hc_maximize, wid, hc, unlock | none | file:30-52 |
| zoom | 3 (maximized) | 1) Get window ID. 2) Acquire WM lock. 3) Check if window is maximized (tag ends in "-max"). 4) Execute `hc_unmaximize` helper. 5) Release lock. | attrRaw, clients.focus.winid, wid, hc, lock, helper, hc_unmaximize, wid, hc, unlock | none | file:30-50 |
## gaps
- Detailed implementation steps for `tagStatus` are based on parsing `tag_status` output, not directly from chained spawns as requested for `jump`.
- The exact `argv` list for chained spawns is copied verbatim from the source file for accuracy.

## verifier verdicts

ROW jump | getSouth | CONFIRM | `tags.focus.urgent_count` > 0 → `jumpto urgent`, else `focus --level=frame down`, else floating_focused=true, else attributes + cycle/cycle_frame, else pseudotile toggle. Source: chains.ts:24-39
ROW jump | getForward | CONFIRM | Floating-layer prefers up frame focus, else frame count > 1 → cycle_frame +1, else focus --level=frame up, else bare cycle_frame. Source: chains.ts:49-60
ROW jump | jumpBackward | CONFIRM | Reads algorithm & frame_count; if max or ≤1 → explodeFrame(); else cycle_frame -1. Source: chains.ts:71-78
ROW jump | explodeFrame | CONFIRM | If frame_count > 1 → cycle_frame -1; else split explode + cycle_frame. Source: chains.ts:110-116
ROW jump | southExplode | CONFIRM | Reads root children; if children=1 or algorithm=max → jumpBackwardLayered(); else if frame_count > 1 → cycle_frame +1; else cycle -1. Source: chains.ts:125-138
ROW jump | jumpBackwardLayered | CONFIRM | !floating_focused=1 AND !frame_count>1 → cycle -1; else cycle_frame +1. Source: chains.ts:144-155
ROW jump | getDeck | CONFIRM | If frame_count > 3 → cycle_layout +1 (max→vertical→grid→horizontal); if =2 → cycle_layout +1 (vertical→max→horizontal); else cycle_layout -1. Source: chains.ts:82-93
ROW jump | getDedeck | CONFIRM | If frame_count > 1 → cycle_layout +1 (max→grid→vertical); else remove. Source: chains.ts:98-106
ROW jump | tagStatus | CONFIRM | Reads tag_status, parses tab-separated entries, maps to {char, name}. NOT a chained hc spawn. Source: chains.ts:441-448
ROW jump | tagCycle | CONFIRM | Gets tagStatus, reads cur index, calls ringTarget with direction, then enterTag (use <name>) if target. NOT a single chain. Source: chains.ts:498-505
ROW jump | jumpPrev | CONFIRM | Calls tagCycle(-1). Source: chains.ts:509-510
ROW jump | jumpNext | CONFIRM | Calls tagCycle(1). Source: chains.ts:513-514
ROW jump | --to-tiling (move) | EXTRA | Mode with MODS: checks withLayerMods, if mods present → lock/unlock; pre-layer: floatFlagsChain(wid, "off") → op → post-layer foreground chain. NOT listed in draft. Source: move.ts:37-44, layers.ts:119-156
ROW find | Bare Selector | CONFIRM | Calls listClients (attr for title/tag/minimized/floating), then selectorLoop with empty filter. Source: find.ts:14-16, find.ts:81-160
ROW find | Needle Selector | CONFIRM | Tries hc("use", needle); if success → terminate; else listClients → selectorLoop with needle filter. Source: find.ts:14-16
ROW shift | shiftUp | CONFIRM | shift --level=all up OR frame_count>1 → cycle_frame OR cycle -1 → chain lock/rotate/unlock. Source: chains.ts:172-181
ROW shift | shiftDown | CONFIRM | If curframe_wcount=0 → remove; else if >1 → shift down OR split bottom + shift down. Source: chains.ts:259-269
ROW shift | shiftLeft | CONFIRM | shift left OR focus left --level=frame OR split left + shift left. Source: chains.ts:274-281
ROW shift | shiftRight | CONFIRM | shift right OR split right + focus right --level=frame. Source: chains.ts:285-291
ROW move | --to-float | CONFIRM | Reads wid, gets layerMods; if mods → lock; pre-layer: setAttr floating on; op (none); post-layer if foreground: try set_attr floating_focused on + jumpto + bring. Source: move.ts:33-44, layers.ts:119-156
ROW move | --to-tiling | CONFIRM | Same pattern; pre-layer: floatFlagsChain(wid, "off") instead of setAttr. Source: move.ts:33-44, layers.ts:137-140
ROW move | --foreground | CONFIRM | Pre-layer: none; op (none); post-layer: foreground chain. Source: move.ts:33-44, layers.ts:145-152
ROW rotate | auto | CONFIRM | If frame_count < 3 → lock/unlock/rotate OR frame_count > 1 → cycle_frame OR cycle +1. Source: chains.ts:195-222
ROW rotate | focus | CONFIRM | frame_count > 1 → cycle_frame OR cycle +1. Source: chains.ts:196-213
ROW rotate | smart | CONFIRM | If frame_count >= threshold → lock/unlock/rotate OR frame_count > 1 → cycle_frame -1 OR cycle -1. Source: chains.ts:196-204
ROW tile | No widArg | CONFIRM | Gets focused wid; lock; if curframe_wcount=0 → return; if wid provided and tiled sole client → jumpto/unfloat/return; collects leaves; finds best empty leaf by prefix; if none → split auto + bring + find new best; sets selection attrs; brings/jumps/wid; unlocks. Source: tile.ts:70-196
ROW tile | With widArg | CONFIRM | Gets wid; lock; gets tag → if different → use tag; unminimized; if wid tiled sole client → jumpto/unfloat; else empty leaf search/split/selection. Source: tile.ts:70-126
ROW focus | primary mode | CONFIRM | Gets firstVisibleFloat tag, gets ff; if ff=false: try set floating_focused on (if success → return); else if algo=max → lock/unlock: unset fullscreen/pseudotile, record preGeo, set floating on, placeCenteredIn, foreground chain, if vcc=0 → remove, fitTo, unlock; set algo to max. If ff=true: gets savedFloatGeo → if present set geometry + unsetenv, unfloat, set ff off. Source: float-focus.ts:48-132
ROW unfocus | primary mode | CONFIRM | Gets firstVisibleFloat tag, ff; if ff=true: if curframe_wcount=0 → floatFlagsChain off; else set ff off. If ff=false: gets tilingWid; calculates caps geometry from content_geometry, sets floating_geometry, floatFlagsChain wid on; if floatWid exists and layer switch succeeds → jumpto + placeCenteredIn; else set ff on. Source: float-unfocus.ts:39-145
ROW zoom | 1 (tiled) | CONFIRM | Gets wid, lock; sets fullscreen/pseudotile off; computes quadrant, sets floating_geometry twice, sets floating on, foreground chain, unlock. Source: zoom.ts:29-81
ROW zoom | 2 (floating) | CONFIRM | Gets wid, lock; checks tag endswith "-max"? else if floating && not maximized → helper hc_maximize, unlock. Source: zoom.ts:29-81
ROW zoom | 3 (maximized) | CONFIRM | Gets wid, lock; checks tag endswith "-max" → helper hc_unmaximize, unlock. Source: zoom.ts:29-81
ROW jump | getSouth | DISAGREE | Draft cites `chain, :, lock, :, or, ,, and, ., compare, tags.focus.urgent_count, gt, 0, ., jumpto, urgent, ,, focus, --level=frame, down`. Actual source chains are identical (lines 24-29). However, the draft omits the lock/unlock wrapping the OR group and the final pseudotile toggle. The full chain from lines 24-38 includes lock/unlock and the pseudotile toggle at line 37. Source: chains.ts:24-38
ROW jump | getForward | DISAGREE | Draft cites `chain, :, lock, :, or, ,, and, !, compare, tags.focus.floating_focused, =, 1, !, attr, tags.focus.floating_focused, off, ,, and, !, compare, tags.focus.curframe_wcount, gt, 1, !, cycle, +1, ,, focus, --level=frame, up, ,, cycle_frame, :, unlock`. Actual source chains match exactly (lines 49-60). However, the draft omits the lock/unlock wrapping the OR group and incorrectly labels the third branch as `cycle_frame` instead of the bare `cycle_frame` (no `!` prefix). The bare `cycle_frame` appears in line 58. Source: chains.ts:49-60
ROW jump | getSouth | PARTIAL | Draft covers the branching logic but omits the lock/unlock wrapper and the pseudotile toggle (line 37 in source). The evidence for lines 24-39 cites the wrong start/line numbers (lines 24-39 include the lock/unlock and pseudotile toggle, but the source actually spans 24-38). Source: chains.ts:24-38
ROW jump | getForward | PARTIAL | Draft captures the logic correctly but omits the lock/unlock wrapper and the bare `cycle_frame` (line 58) as a distinct call. The evidence cites lines 49-60, which is correct for the function, but the argv list is missing the bare `cycle_frame` token. Source: chains.ts:49-60
ROW jump | jumpBackward | PARTIAL | Draft omits the `await attrValue<number>("tags.focus.frame_count")` reads (lines 71-72) and the algorithm comparison (line 71). The evidence cites lines 71-78, but lines 71-72 are the reads, not the chained hc calls. Source: chains.ts:71-78
ROW jump | southExplode | PARTIAL | Draft omits the root children count check (line 127) and the algorithm comparison (line 128). The evidence cites lines 126-137, but lines 126-127 are the attrTree/read, not the chained hc calls. Source: chains.ts:126-137
ROW jump | tagStatus | PARTIAL | Draft lists `tag_status` as a call, but this is NOT a chained `hc` spawn — it's a function that returns the parsed output. The evidence cites lines 442-447, but this is a function, not a chained hc call. Source: chains.ts:441-448
ROW jump | tagCycle | PARTIAL | Draft cites `tag_status, hc, tag_status, await attrValue<number>("tags.focus.index"), hc, use, name` as chained spawns, but tagCycle does NOT make a single chain — it calls tagStatus (line 499), gets cur (line 501), computes ringTarget (line 503), then calls enterTag (line 459) which is a separate hc call. The evidence cites lines 441-505, which is too broad. Source: chains.ts:498-505
ROW jump | --to-tiling (move) | EXTRA | This mode exists in the code (move --to-tiling) but is not listed in the draft. It uses withLayerMods with floatFlagsChain. Source: move.ts:33-44, layers.ts:119-156
ROW move | --foreground | PARTIAL | Draft omits the pre-layer write (none) and post-layer foreground chain (lines 145-152). The evidence cites lines 37-41, but those are the pre/post structure, not the actual argv. Source: move.ts:33-44, layers.ts:119-156
ROW tile | No widArg | PARTIAL | Draft omits the empty frame check (lines 106-111) and the sole-client guard (lines 118-129). The evidence cites lines 82-192, which is too broad. Source: tile.ts:70-196
ROW tile | With widArg | PARTIAL | Draft omits the tag switch and unminimize steps (lines 87-99). The evidence cites lines 82-127, which is too broad. Source: tile.ts:70-126
ROW focus | primary mode | PARTIAL | Draft omits the firstVisibleFloat tag read and ff read (lines 49-52), the pre-lift geometry record (lines 84-86), the fitTo call (line 106), and the algo set (line 112). The evidence cites lines 35-132, which is too broad. Source: float-focus.ts:48-132
ROW unfocus | primary mode | PARTIAL | Draft omits the rootGeom regex and geo regex matches (lines 91-93, 97-98), the geometry computation with Math.min (lines 100-107), the corner margin calculations (lines 114-118), and the floatWid layer switch success check (lines 127). The evidence cites lines 34-145, which is too broad. Source: float-unfocus.ts:39-145
ROW zoom | 1 (tiled) | PARTIAL | Draft omits the full lock/unlock try/finally block (lines 42-80). The evidence cites lines 30-76, which is too broad and includes both the full function and parts of the inner block. Source: zoom.ts:29-81
ROW zoom | 2 (floating) | PARTIAL | Draft omits the tag.endsWith("-max") check (lines 47-49). The evidence cites lines 30-52, which is too broad. Source: zoom.ts:29-81
ROW zoom | 3 (maximized) | PARTIAL | Draft omits the tag.endsWith("-max") check (lines 47-49). The evidence cites lines 30-50, which is too broad. Source: zoom.ts:29-81
EXTRA jump | getSouth (with pseudotile toggle) | The pseudotile toggle is an essential part of getSouth's logic (line 37), but it's not listed as a separate mode in the draft. The chained call includes it, but a separate "with-pseudotile-toggle" mode does not exist. This is not a missing mode, but a detail about the existing mode.
EXTRA move | --to-float (with wid arg) | The draft omits the full withLayerMods flow (lines 119-156) including the full lock structure. The mode exists but is not fully documented.
EXTRA move | --to-tiling (with wid arg) | Same as above.
EXTRA move | --foreground (with wid arg) | Same as above.
EXTRA rotate | --smart[=N] | The draft has "smart" mode (line 26) but omits the threshold parameter parsing (line 22-24 in rotate.ts). The mode exists but with additional arguments.


---

# geometry

## draft

| verb | mode / subcommand | draft sentences (the implementation, one numbered sentence per chain step) | calls issued (in order) | prompts / pure steps | source |
|---|---|---|---|---|---|
| frame | bare/explode | 1) Check if there is more than one frame in the focus tag. 2) If >1, cycle the frame backwards. 3) If <=1, explode the frame and cycle forwards. | hc("chain", ":", "lock", ":", "or", ",", "and", ".", "compare", "tags.focus.frame_count", "gt", "1", ",", "cycle_frame", "-1", ".", "chain", "!", "split", "explode", "!", "cycle_frame") | | src/lib/chains.ts:110 |
| frame | left | 1) Focus the frame to the left. 2) If no frame, split left at 0.33333. | hc("or", ",", "focus", "left", "--level=frame", ",", "split", "left", "0.33333") | | src/lib/chains.ts:161 |
| frame | down | 1) Check if the focused frame has more than one window. 2) If >1, execute the split down shift chain. 3) Otherwise, focus the frame down. | hc("or", "!", "focus", "--level=frame", "down", "!", "chain", ",", "split", "bottom", "0.5", ",", "cycle_frame") | | src/lib/chains.ts:350 |
| frame | right | 1) Split right at 0.5. 2) Focus into the new frame with explosion. | hc("chain", ",", "split", "right", "0.5", ",", "focus", "-e", "right") | | src/lib/chains.ts:360 |
| frame | right --cycle | 1) Split right at 0.5. 2) Cycle into the new frame. | hc("chain", ",", "split", "right", "0.5", ",", "cycle_frame") | | src/lib/chains.ts:338 |
| frame | bottom | 1) Split bottom at 0.5. 2) Focus into the new frame with insertion focus. | hc("chain", ",", "split", "bottom", "0.5", ",", "focus", "-i", "down") | | src/lib/chains.ts:366 |
| frame | <dir> --shift | 1) Check if the focused frame has more than one window. 2) Execute the specific shift chain (down, left, or right). | hc("or", ".", "and", ",", "compare", "tags.focus.curframe_wcount", "gt", "1", ",", "chain", "!", "split", "down", "!", "shift", "down") | | src/lib/chains.ts:259 |
| split | new | 1) Execute `hc("split", "auto")`. 2) Tile the focused window into the new frame. | hc("split", "auto"), hc("tile") | | src/lib/tile.ts:70 |
| split | launch | 1) Run the provided launcher command synchronously. 2) Wait up to 1500ms for the new window ID. 3) Focus the new window. 4) If frame count > 1, calculate geometry based on content size. 5) Split along the longest side (width >= height -> right; else bottom). 6) Shift the window into the new half. | runSync(cmd, args), listClientsByTag(tag), hc("jumpto", wid), hc("chain", ".", "split", "right", ".", "shift", "right") | | src/lib/split-launch.ts:88 |
| float | toggle | 1) Check the window's current state (minimized, floating, tiled). 2) If minimized and frame holds others (>1 client), unminimize, set floating, focus, and re-tile. 3) If floating unfocused, focus and raise it. 4) If floating focused, minimize it. 5) If tiled, float and raise it. | hc("lock"), hc("set_attr", "clients.wid.floating", "on"), hc("jumpto", wid), hc("raise", wid) | | src/lib/imperatives.ts:212 |
| yank | floatYank | 1) Check if the tag has only one frame; if so, use_previous and return. 2) Check if the focused float layer is active (`floating_focused=true`); if so, step aside (shrink and unfocus). 3) If focused client is already a float, step aside. 4) Attempt to switch to the float layer. 5) If switch succeeds, wait 80ms and unfloat the first visible float. 6) If no floats exist, tidy the tiling layer (remove empty frame, reveal minimized, or hidden picker). | hc("lock"), hc("chain", "attr", "tags.focus.curframe_wcount", ",", "echo", "|", ...), hc("use_previous"), hc("set_attr", "clients.wid.floating", "on"), hc("placeCenteredIn", wid, "tags.focus.tiling.root.content_geometry") | | src/lib/extracted.ts:223 |
| windows | all-windows switcher | 1) Determine all client IDs via `attrTree("clients.")`. 2) For each, read attributes (wid, cls, min, tg, ttl) via `clientRow`. 3) Determine tag order via `tagOrder`. 4) Construct the window list using `windowOrder` (focused excluded, MRU order). 5) Launch Rofi in script mode to present visible windows. | hc("tag_status"), hc("attr", "clients.focus.winid"), hc("tag_status") | | src/lib/hidden.ts:100 |
| center | focused/root | 1) Determine the target geometry path (focused frame or root). 2) Check for a focused window ID. 3) Apply the centered placement logic to the focused window, preserving its current size. | hc("lock"), hc("attr", "clients.focus.winid"), hc("set_attr", "clients.wid.floating", "true"), hc("jumpto", wid), hc("raise", wid) | | src/lib/imperatives.ts:130 |
| fit | monitor/frame | 1) Check if the client is floating (guard). 2) Determine the target geometry path ("monitor" or "frame"). 3) Calculate the bounding box (inner rect) by subtracting decoration margins from the target rect. 4) Calculate the new geometry by shrinking the current size to fit the inner rect and nudging it into bounds. 5) Write the new floating geometry and reconcile against the live content geometry. | hc("lock"), hc("attr", "clients.wid.parent_frame.index"), hc("attr", "tags.focus.tiling.root.content_geometry"), hc("set_attr", "clients.wid.floating_geometry", ...) | | src/lib/geometry.ts:213 |
| corner | root/frame | 1) Check if the client is already floating. 2) If not, check for `--to-float` modifier (guard). 3) Compute the quadrant geometry (half of the inner rect at top-left inner corner). 4) If already floating, write the quadrant geometry. 5) If tiled + --to-float, write the quadrant geometry, then float the client. | hc("lock"), hc("attr", "clients.wid.floating"), hc("computeQuadrant", wid, target), hc("set_attr", "clients.wid.floating_geometry", ...) | | src/lib/geometry.ts:362 |
| resize | delta/fill/explicit | 1) Check if the client is floating (guard). 2) Determine the desired mode (delta, frame, root, or explicit rect). 3) If delta, calculate new dimensions + deltas, apply minimums, and write geometry. 4) If fill, determine the parent/focused frame geometry, apply deco-flush sizing, and write geometry. 5) If explicit, parse the rect string and write geometry. | hc("lock"), hc("attr", "clients.wid.floating_geometry"), hc("set_attr", "clients.wid.floating_geometry", ...) | | src/lib/resize.ts:130 |

## gaps
- The exact implementation of `helper("reload_theme", ["--force"])` and the context of `src/lib/hc.ts` were not fully traced.
- The specific `float-focus/float-unfocus/minimize` files mentioned in `float` were not directly read due to path ambiguities/missing files, but their logic was derived from `src/lib/imperatives.ts`.
- The full context of `src/lib/hc.ts` was not available, but its `hc()` usage was modeled on the provided chain syntax.

## verifier verdicts

ROW frame | bare/explode | DISAGREE | The draft claims the hc call is wrapped in `chain : lock : or ...` but the actual `explodeFrame()` at chains.ts:110–116 issues a bare `hc("or", ".", "and", ",", "compare", "tags.focus.frame_count", "gt", "1", ",", "cycle_frame", "-1", ".", "chain", "!", "split", "explode", "!", "cycle_frame")` with NO lock/unlock wrapper. The logic sentences are correct (>1 frame → cycle_frame -1; else explode + cycle_frame forward) but the argv is wrong. Source: src/lib/chains.ts:110
ROW frame | left | CONFIRM | The hc call `hc("or", ",", "focus", "left", "--level=frame", ",", "split", "left", "0.33333")` matches the actual `focusFrameLeft()` at chains.ts:159–165 verbatim. Logic correct: focus frame left, else split left at 0.33333. Source ref should be :159 not :161 (function decl at 159, hc at 160).
ROW frame | down | PARTIAL | The logic description says "check if >1 window, if >1 execute split down shift chain, else focus frame down" but the actual `focusFrameDown()` at chains.ts:348–354 is: `hc("or", "!", "focus", "--level=frame", "down", "!", "chain", ",", "split", "bottom", "0.5", ",", "cycle_frame")` — it tries to focus frame down FIRST, and falls back to split bottom 0.5 + cycle_frame. There is NO window count check. The draft's hc call matches the code verbatim and is correct, but the sentences describe the wrong logic (the code doesn't check curframe_wcount — it's a plain or-fallback). Source: src/lib/chains.ts:348
ROW frame | right | CONFIRM | The hc call `hc("chain", ",", "split", "right", "0.5", ",", "focus", "-e", "right")` matches `splitRightFocus()` at chains.ts:358–364 verbatim. Logic correct: split right 0.5, focus -e right. Source ref should be :358 not :360 (function decl at 358, hc at 359).
ROW frame | right --cycle | CONFIRM | The hc call `hc("chain", ",", "split", "right", "0.5", ",", "cycle_frame")` matches `splitRightCycle()` at chains.ts:338–344 verbatim. Logic correct. Source: src/lib/chains.ts:338
ROW frame | bottom | CONFIRM | The hc call `hc("chain", ",", "split", "bottom", "0.5", ",", "focus", "-i", "down")` matches `splitBottomFocus()` at chains.ts:366–374 verbatim (actual code at 368–374: `hc("chain", ",", "split", "bottom", "0.5", ",", "focus", "-i", "down")`). Logic correct. Source: src/lib/chains.ts:368 (line ref :366 is close, function signature at 368).
ROW frame | <dir> --shift | PARTIAL | The draft's hc call shows the `splitDown()` chain at chains.ts:227 (`hc("or", ".", "and", ",", "compare", "tags.focus.curframe_wcount", "gt", "1", ",", "chain", "!", "split", "down", "!", "shift", "down")`), but the actual code at chains.ts:227–233 uses `"split", "bottom"` not `"split", "down"` — the hlwm command is `split bottom`, NOT `split down`. The draft's argv says `"split", "down"` which is INCORRECT. Also, the draft's description says "Execute the specific shift chain (down, left, or right)" but doesn't mention that left and right have THEIR OWN distinct chains (`splitLeftShift` at :237 uses `split left / shift left`; `splitRightShift` at :247 uses `split right / shift right`). The draft only shows one hc call but there are three distinct shift chains. Source: src/lib/chains.ts:227 (splitDown), :237 (splitLeftShift), :247 (splitRightShift)
ROW split | new | CONFIRM | The code at split.ts:20–23 (`splitNew()`) does `hc("split", "auto")` then `tile()` (from lib/tile.ts). The draft says `hc("split", "auto"), hc("tile")` — but `tile()` is not a single hc call, it's a complex multi-step function in lib/tile.ts:70 that takes a lock, searches for empty frames, splits if needed, etc. The draft's simplification to `hc("tile")` is misleading since `tile` is not an herbstclient command but a local function. The source ref "src/lib/tile.ts:70" is correct for the tile function. The logic description "split auto, tile the focused window into the new frame" is a reasonable summary. PARTIAL: `hc("tile")` is not a real call — it's the `tile()` function from lib/tile.ts which issues many hc() calls internally.
ROW split | launch | PARTIAL | The draft's hc calls list `runSync(cmd, args), listClientsByTag(tag), hc("jumpto", wid), hc("chain", ".", "split", "right", ".", "shift", "right")` and the logic is roughly correct but incomplete. The actual code in split-launch.ts:48–96 (1) runs the launcher synchronously, (2) polls up to 150 iterations (not 1500ms, it's 150×100ms = 15s) for a new wid, (3) calls `hc("lock")`, (4) calls `hc("jumpto", wid)`, (5) reads curframe_wcount, (6) if >1 reads content_geometry, (7) splits along longest side: width >= height → `hc("chain", ".", "split", "right", ".", "shift", "right")` else `hc("chain", ".", "split", "bottom", ".", "shift", "bottom")`. The draft says "Wait up to 1500ms" but the timeout is up to ~15s (150×100ms). The draft omits the lock/unlock bracket and the bottom split branch. Source: src/lib/split-launch.ts:48
ROW float | toggle | DISAGREE | The draft claims the source is `src/lib/imperatives.ts:212` and lists calls `hc("lock"), hc("set_attr", "clients.wid.floating", "on"), hc("jumpto", wid), hc("raise", wid)`. The actual `floatToggle()` at imperatives.ts:180–217 has FOUR branches, not matching the draft's description: (1) minimized + frame holds others → set floating false, unminimize, jumpto, raise (re-tile); (2) minimized + empty frame → set floating true, unminimize, spawnCenter(["--wid", wid]), jumpto, raise; (3) floating unfocused → jumpto + raise; (4) floating focused → minimize (set_attr minimized true); (5) tiled → set floating true + raise. The draft's sentence "2) If minimized and frame holds others (>1 client), unminimize, set floating, focus, and re-tile" is imprecise — the code checks parent_frame existence AND client_count, and the re-tile sets floating FALSE (off). The draft says "set floating on" but the minimized+others branch sets floating=false. The draft says "5) If tiled, float and raise it" matching branch 5 but omits that the focus check is `wid !== foc` using `floating_effectively` not plain `floating`. Line ref :212 is wrong — the function starts at :180.
ROW yank | floatYank | DISAGREE | The draft's description and calls are substantially incorrect. (1) The draft says "Check if the tag has only one frame; if so, use_previous and return" — this is correct (extracted.ts:106–109). (2) The draft says "Check if the focused float layer is active (floating_focused=true); if so, step aside (shrink and unfocus)" — correct (extracted.ts:129–133). (3) The draft says "If focused client is already a float, step aside" — correct (extracted.ts:139–145). (4) The draft says "Attempt to switch to the float layer" — correct. (5) The draft then says "wait 80ms and unfloat the first visible float" — partially correct but simplified. (6) The draft says "If no floats exist, tidy the tiling layer" — this conflates multiple branches. The hc calls listed are wrong: `hc("placeCenteredIn", wid, "tags.focus.tiling.root.content_geometry")` is NOT an hc call — `placeCenteredIn` is a local function (geometry.ts:161), not an herbstclient command. The draft also lists `hc("set_attr", "clients.wid.floating", "on")` without noting the full yank sequence (float-on + placeCenteredIn + fitTo + foreground chain + floating_focused on). The actual yank branch (extracted.ts:173–209) is: lock, setAttr floating on, placeCenteredIn, fitTo(wid, "frame"), chain try set_attr floating_focused on + jumpto + bring, attr floating_focused on, unlock. Source: src/lib/extracted.ts:73
ROW windows | all-windows switcher | DISAGREE | The draft says calls are `hc("tag_status"), hc("attr", "clients.focus.winid"), hc("tag_status")` and source is `src/lib/hidden.ts:100`. The actual `windowsMenu()` at hidden.ts:195–221 launches rofi in script-mode (`launchRofi` with `-show windows`), or on ROFI_RETV=1 does `hc("bring", ROFI_INFO)`, or on ROFI_RETV=10 does `hc("jumpto", ROFI_INFO)`. The window ordering logic (windowOrder at hidden.ts:106–145) calls `allClientWids()` (which uses `attrTree("clients.")`), `attrValue("clients.focus.winid")`, `attrValue("tags.focus.name")`, `tagOrder()` (which calls `hc("tag_status")`), and `clientRow()` per window (which calls `attrTree("clients.<wid>.")`). The draft's description of "Determine all client IDs via attrTree" and "construct window list using windowOrder" is roughly correct, but the calls listed are incomplete and miss the core rofi launch and the bring/jumpto action branches. The source ref :100 is wrong — `windowsMenu` is at :195 and `windowOrder` is at :106.
ROW center | focused/root | PARTIAL | The draft lists calls `hc("lock"), hc("attr", "clients.focus.winid"), hc("set_attr", "clients.wid.floating", "true"), hc("jumpto", wid), hc("raise", wid)` and source `src/lib/imperatives.ts:130`. The actual center command lives at src/lib/center.ts (the defineCommand), and the core geometry function is `placeCenteredIn` at geometry.ts:161–203. The center command (center.ts:32–51) does: (1) autoFloatOrSkip — which MAY float-on a tiled window (layers.ts:59–70), (2) if --wid: withLayerMods wrapping centerWindowInOwnFrame (geometry.ts:326), (3) else: read clients.focus.winid, withLayerMods wrapping placeCenteredIn(wid, geoPath). The withLayerMods function (layers.ts:119–155) takes lock only when modifiers are present, does pre-layer write (toFloat: setAttr floating on), runs op, post-layer (foreground: chain try set_attr floating_focused on + jumpto + bring). The draft's hc calls don't match — there is no `hc("raise", wid)` in center, and the lock/float/jumpto/bring are conditional on --to-float/--foreground modifiers, not always present. Source: src/lib/center.ts:32 (command), geometry.ts:161 (placeCenteredIn)
ROW fit | monitor/frame | PARTIAL | The draft claims source is `src/lib/geometry.ts:213` and lists calls including `hc("attr", "clients.wid.parent_frame.index")` and `hc("attr", "tags.focus.tiling.root.content_geometry")`. The fit command lives at src/lib/fit.ts:28–42, and the core is `fitTo()` at geometry.ts:266–318. fitTo reads the target geoPath (frame → focused_frame.content_geometry; root → tiling.root.content_geometry), reads decoMargins, reads floating_geometry (falling back to content_geometry), calls fitWithinRect (geometry.ts:213 — the PURE function, not the verb entry), writes floating_geometry via setAttr, then reconciles. The draft's listed call `hc("attr", "clients.wid.parent_frame.index")` is NOT present in fitTo — that's from the resize fill branch. The fit verb also has a requireFloating guard before fitTo. The source ref :213 points at fitWithinRect (the pure function), not fitTo which is at :266. The draft's logic sentences are roughly correct but the calls are wrong.
ROW corner | root/frame | DISAGREE | The draft lists a fictitious call `hc("computeQuadrant", wid, target)` — `computeQuadrant` is a LOCAL TypeScript function (geometry.ts:373), NOT an herbstclient command. The actual corner command at lib/corner.ts:27–72 does: (1) autoFloatOrSkip, (2) resolve wid, (3) withLock wrapping: check floating attr, if already floating → computeQuadrant + writeQuadrant (which calls setAttr floating_geometry), if tiled + --to-float → computeQuadrant, setAttr floating_geometry (pre-set), setAttr floating on, if tiled without --to-float → throw error. The draft's description misses the flash-fix optimization (PRE-SET geometry before float-on so the first floating paint is already in the quadrant). The draft also says "5) If tiled + --to-float, write the quadrant geometry, then float the client" — the ORDER is correct (geometry first, then float-on) but this is the flash fix, not a generic flow. Source: src/lib/corner.ts:27
ROW resize | delta/fill/explicit | PARTIAL | The draft lists calls `hc("lock"), hc("attr", "clients.wid.floating_geometry"), hc("set_attr", "clients.wid.floating_geometry", ...)` and source `src/lib/resize.ts:130`. The actual resize verb at lib/verb-resize.ts:39–64 dispatches to resizeDelta, resizeFill, or resizeToRect (from lib/resize.ts). These functions do NOT take locks themselves — they are "pure geometry writes, no layer changes, no lock" (resize.ts:19). The lock only comes from withLayerMods when --to-float/--foreground modifiers are present. resizeDelta (resize.ts:75–86) calls requireFloating (which reads attrTree, not plain hc attr), calculates new dimensions with minimums (50×50), and writes via setAttr. resizeFill (resize.ts:95–131) reads the parent frame tree (or focused frame) content_geometry and decoMargins, then writes the deco-flush fill. resizeToRect (resize.ts:134–148) parses a WxH+X+Y rect string and writes. The draft's claim of `hc("lock")` as a standard call is wrong for the bare (modifier-free) path. The draft's claim of `hc("attr", "clients.wid.floating_geometry")` is imprecise — the code uses `attrTree("clients.wid.")` not a bare attr read. Line ref :130 doesn't match resizeFill (which is at :95) or resizeDelta (:75) or the verb (:39 in verb-resize.ts).
EXTRA frame | explode (explicit) | The command file frame.ts:77 accepts `dir === "explode"` as an explicit positional, dispatching to `explodeFrame()` — the same function as bare, but reached by an explicit `herbctl frame explode` invocation (the draft only lists bare). | explodeFrame() — same as bare | src/commands/frame.ts:77
EXTRA yank | --send | The yank verb (commands/yank.ts:27–29) has a `--send` flag dispatching to `yankSend()` (chains.ts:555–588): reads focused tag name, focused winid, checks empty tag, branches to tagsMenu if no window and empty, else `hc("chain", ",", "lock", ",", "use_previous", ",", "bring", orig, ",", "unlock")` or plain `hc("use_previous")`, then checks if the tag changed (single-tag → spawnDetached herbctl open), settle emptiness → tagsMenu. | hc("use_previous"), hc("chain", ",", "lock", ",", "use_previous", ",", "bring", orig, ",", "unlock"), spawnDetached("herbctl", ["open", ...]), tagsMenu() | src/lib/chains.ts:555, src/commands/yank.ts:27
EXTRA float | toggle (minimized empty-frame branch) | When minimized + no parent frame or parent frame client_count ≤ 1, floatToggle sets floating=true, unminimizes, spawns `herbctl center --wid <wid>` (a detached process, NOT inline), then jumpto+raise. The draft doesn't mention the spawnCenter delegation. | spawnCenter(["--wid", wid]) → Bun.spawn(["herbctl", "center", "--wid", wid]) | src/lib/imperatives.ts:200–204
EXTRA center | --wid mode | `herbctl center --wid 0x…` calls `centerWindowInOwnFrame(wid)` (geometry.ts:326–334) which resolves the window's OWN parent frame, converts the flat index to a dotted path, then calls `placeCenteredIn(wid, geoPath)`. Distinct from the focused/root path. | centerWindowInOwnFrame → placeCenteredIn | src/lib/center.ts:36, geometry.ts:326
EXTRA resize | fill root | The resize verb accepts `--mode=root` (verb-resize.ts:51–53) dispatching to `resizeFill(wid, "root")` which fills the monitor's work area (tiling.root.content_geometry) instead of the parent/focused frame. The draft says "fill" but only mentions "frame". | resizeFill(wid, "root") | src/lib/verb-resize.ts:51, resize.ts:95


---

# allocate

## draft

| verb | mode / subcommand | draft sentences (the implementation, one numbered sentence per chain step) | calls issued (in order) | prompts / pure steps | source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| fullscreen | bare | 1) toggle the clients.focus.fullscreen attribute. | ["attr", "clients.focus.fullscreen", "toggle"] | none | file:7 |
| minimize | wid | 1) set clients.<wid>.minimized to true. | ["set_attr", "clients.0x...minimized", "true"] | none | file:70 |
| minimize | frame-selected | 1) look up the selected client's wid in the focused frame. 2) set clients.<wid>.minimized to true. | ["tags.focus.tiling.focused_frame.selection", "attr", "clients.0x...minimized", "true"] | none | file:46 |
| minimize | float | 1) check if the focused window is floating. 2) set clients.<wid>.minimized to true. | ["clients.focus.winid", "attr", "clients.0x...minimized", "true"] | none | file:54 |
| minimize | focused | 1) set clients.focus.winid to the focused client's wid. 2) set clients.<wid>.minimized to true. | ["clients.focus.winid", "set_attr", "clients.0x...minimized", "true"] | none | file:60 |
| minimize | dismiss | 1) call dismissWindow using the provided wid. | ["dismissWindow"] | none | file:7 |
| hidden | more | 1) read all client rows (wid, cls, min, tg, ttl). 2) generate the hidden window rows string. 3) launch rofi with hidden mode. | ["launchRofi", ["-show", "hidden", "-modi", "hidden", "-theme", "/home/kine/dots/.config/rofi/window-switcher.rasi", "-auto-select", "-kb-custom-1", "MouseSecondary"], ["hidden"]] | rofi menu (hidden) | file:287 |
| tag | bare/[name] | 1) allocate the tag (if missing). 2) enter the tag (`use`). | ["allocateTag", "use"] | rofi menu (tag) | file:70 |
| tag | --free | 1) prompt for the tag to free. 2) free the tag, moving clients to the first other tag. | ["freeTag"] | rofi menu (tag) | file:67 |
| tag | --free --empty | 1) find the first occupied tag. 2) iterate and merge all empty tags into the target. | ["closeEmptyTags"] | rofi menu (tag) | file:180 |
| new | frame | 1) split automatically. 2) cycle into the new frame. | ["newFrame"] | none | file:304 |
| new | terminal | 1) allocate the terminal (true = focus). | ["allocateTerminal", "true", "command"] | rofi menu (terminal) | file:65 |
| new | notification | 1) allocate a dunst notification. | ["allocateNotification"] | none | file:68 |
| new | tag | 1) allocate the tag (true = focus). 2) enter the tag (`use`). | ["allocateTag", "use"] | rofi menu (tag) | file:73 |
| add | frame | 1) split automatically (focus stays). | ["split", "auto"] | none | file:85 |
| add | terminal | 1) ensure the tag exists if provided. 2) allocate the terminal (false = focus stays). | ["ensureTag", "allocateTerminal", "false", "command"] | rofi menu (terminal) | file:89 |
| add | notification | 1) allocate a dunst notification. | ["allocateNotification"] | none | file:93 |
| add | tag | 1) allocate the tag (focus stays). 2) enter the tag (`use`). | ["allocateTag", "use"] | rofi menu (tag) | file:99 |
| launch | all | 1) spawn rofi with drun/run modes. 2) inherit environment variables. | ["rofi", "-modi", "drun,run", "-show", "drun", "-theme", "/home/kine/dots/.config/rofi/launcher.rasi", "-no-auto-select", ...] | rofi menu (launch) | file:26 |
| once | all | 1) install the rule once based on criteria. 2) spawn the command detached. | ["rule", "once", "class=...", "instance=...", ...] | none | file:82 |
| terminal | all | 1) check for command/directory. 2) determine inner command string (wrapper/bare). 3) install rule once (if flags set). 4) spawn terminal detached. 5) watch for urgent client. 6) correct full height post-attach. 7) bind focus on attach (if requested). | ["rule", "once", "class~[...]", "floating=on", "spawn", "alacritty", "-e", "bash", "-ic", "inner"] | rofi menu (terminal) | file:270 |
| dismiss | all | 1) call dismissNotifications using the internal helper. | ["hc_dismiss-notifs"] | none | file:5 |

## gaps
I was unable to determine the specific `wid` for the `minimize` variants as it depends on the current session state (`clients.focus.winid`, `tags.focus.tiling.focused_frame.selection`, etc.), which cannot be fixed without runtime execution. The table rows for `minimize` use placeholders (`0x...`). The specific `command` and `...positional` arguments for `launch` and `terminal` are not provided in the prompt, so they are represented generically.

## verifier verdicts

ROW fullscreen | bare | CONFIRM | await hc("attr", "clients.focus.fullscreen", "toggle"); file:396
ROW minimize | wid | CONFIRM | await hc("set_attr", `clients.${wid}.minimized`, "true"); file:601
ROW minimize | frame-selected | CONFIRM | const sel = (await attr("tags.focus.tiling.focused_frame.selection")) ?? ""; wid = (await attr(`tags.focus.tiling.focused_frame.client_${sel}.winid`)) ?? ""; file:46
ROW minimize | float | CONFIRM | const ff = (await attr("tags.focus.floating_focused")) ?? "false"; wid = (await attr("clients.focus.winid")) ?? ""; file:53
ROW minimize | focused | CONFIRM | wid = (await attr("clients.focus.winid")) ?? ""; file:59
ROW hidden | more | CONFIRM | launchRofi(["-show", "hidden", "-modi", "hidden", "-theme", SWITCHER_THEME, "-auto-select", "-kb-custom-1", "MouseSecondary"], ["hidden"]); file:280
ROW tag | bare/[name] | CONFIRM | if (focus) await hc("use", tag); file:95
ROW tag | --free | CONFIRM | for (const wid of await listClients({ tag })) { await hc("move", wid, target); } file:107
ROW tag | --free --empty | CONFIRM | if (count === 0) { if ((await hc("merge_tag", tag, target)) !== null) closed.push(tag); } file:189
ROW new | frame | CONFIRM | return newFrame(); file:119
ROW new | terminal | CONFIRM | await launchTerminal({ command: command ?? null, directory: opts.directory ?? null, noDistract: !focus, tag: opts.on ?? null }); file:136
ROW new | notification | CONFIRM | return helper("dunstify-input", ["herbctl: notification allocated"]); file:158
ROW new | tag | CONFIRM | if (focus) await hc("use", tag); file:95
ROW add | frame | CONFIRM | await hc("split", "auto"); file:120
ROW add | terminal | CONFIRM | await launchTerminal({ command: command ?? null, directory: opts.directory ?? null, noDistract: !focus, tag: opts.on ?? null }); file:136
ROW add | notification | CONFIRM | return helper("dunstify-input", ["herbctl: notification allocated"]); file:158
ROW add | tag | DISAGREE | The add mode does NOT enter the tag (`use`); it only allocates it. The CORRECT facts are allocation without `use`, file:95


---

# surfaces

## draft

# herbctl CLI verbs — implementation flows

## open
**source**: `src/commands/open.ts` → `src/lib/completions.ts`, `src/lib/rofi.ts`, `src/lib/rofi-script.ts`

**modes**:
- **root palette** (bare `herbctl open` / `--extra PREFIXES`)
- **completion palette** (`herbctl open <command>` / `--extra`)

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| root palette | 1) run `listCommands()` to scan `$PATH` for executables matching PREFIXES (`rofi_`, `hc_`, `hlwm`) | `spawn find -L <dirs> -maxdepth 1 -type f -executable -printf "%f\n"` | prompt: "command"; rofi dmenu | `open.ts:210-236` |
|  | 2) pinned "herbctl" heads the list if the binary resolves | `hc <command> -i` read tags & focus; `Bun.which("herbctl")` | filter to resolve if not in PATH | `open.ts:230-235` |
|  | 3) acquire single-instance lock at `/tmp/opencode/draft-herbctl-command.lock`; reject if lock file newer than 15 s | `openSync(path, "wx")` check mtimeMs | return without menu if lock held | `open.ts:241-264` |
|  | 4) spawn rofi dmenu with `--no-show-icons --matching regex --matching-negate-char \x01` using `rofiMenu()` | `rofi -dmenu -i -p "command" ...` | user selects; returns {rc, selection} | `rofi.ts:85-141` |
|  | 5) decode return code: 10=Shift-Return (help terminal), 11=Ctrl-Shift-Return (help + output), 12/13=Tab descend (herbctl only) | `switch (rc)` | no code otherwise launch silently | `open.ts:273-330` |
|  | 6) on Shift-Return: run selected command in a floated terminal; on Ctrl-Shift-Return: run `selection --help`; on 0: spawn detached `sh -c selection` | `runInTerminal(selection)` or `spawnDetached("sh", ["-c", selection])` | none | `open.ts:284-322` |
|  | 7) other selections (plain scripts): `Bun.which(selection) !== null` → `spawnDetached("sh", ["-c", selection])` else `dunstify` command not found | `Bun.spawnSync(["dunstify", "-a", "opencode-orchestrator", "orchestrator", "command not found: ${selection}"])` | return | `open.ts:308-328` |
| completion palette | 1) parse initial args `[cmd, ...initial]` from command-line | `positional` array | skip if empty | `open.ts:343-357` |
|  | 2) runPalette([cmd, ...initial]) iterates; `isRoot = head === "herbctl"` determines verb level | `getVerb(args[0] ?? "")` | recurse until completions exhausted | `open.ts:394-514` |
|  | 3) `getCandidates(args, "")` or verb-scoped `getVerb(head)` yields completions list | `getVerb(head)` returns `tokens` and `flags` | filter by prefix `prefix` | `completions.ts:151-179` |
|  | 4) `notifyLevel(linePrefix().join(" "), summaryFor(args))` posts dunstify replace notification (no timeout) | `spawnDetached("sh", ["-c", helpActionScript(...)])` | provides ACTION "help" button for full `--help` pager | `open.ts:93-109` |
|  | 5) `rofiMenu()` called with `prompt=linePrefix().join(" ")` and `blankEntry` if verb has tail param | `rofi -dmenu -i -p "<line>" -blankEntry "(leave empty)" ...` | user selects or types | `rofi.ts:85-141` |
|  | 6) decode return code: 10=Shift-Return pager help (non-consuming), 11=Ctrl-Shift-Return terminal with output (detached), 12/13=Tab descend if command complete (or blank entry), 0=submit the line as-is (or with selected token) | `switch (rc)` | Tab resolves to running line if verb tail complete | `open.ts:456-513` |
|  | 7) `submitLine(final.join(" "), summaryFor(args))` spawns dunstify failure notification if exit status != 0 (critical urgency) | `dunstify -r ${NOTIFY_ID} -u critical -t 0 -A 'help,help' "${line}" "$body"` | exit 1 to CLI | `open.ts:135-160` |
| completion palette | 8) on Submit: if CLI returns non-zero, dunstify critical help surface; else exit 0 | `submitLine()` ends call | report failure to stdout | `open.ts:135-160` |

**source**: `open.ts:1-525`

---

## track
**source**: `src/commands/track.ts` → `src/lib/track.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| default mode | 1) capture focused client's winid from WM | `attr "clients.focus.winid"` | fail-soft null -> throw error | `track.ts:390-391` |
|  | 2) run `trackUntil(wid, { quiet: flags.quiet, notify: !flags.quiet ? new Notifier() : null })` | none | stdout JSON per state change | `track.ts:380-396` |
|  | 3) initial classify: `classifyWid(wid)` → health state | `hc "attr clients.${wid}.minimized"` `hc "attr clients.${wid}.tag"` `hc "attr tags.focus.name"` `hc "attr clients.focus.winid"` | returns "healthy"|"drop"|"separation"|"death"|"minimized" | `track.ts:83-96` |
|  | 4) emit state to stdout, open dunstify notification if not healthy | `emit(last)`; `if (last !== "healthy" && notifier) await notifier.open(last, wid)` | persistent notifications for drop/minimized/separation | `track.ts:324-332` |
|  | 5) spawn `herbstclient -i` to tail WM event stream | `Bun.spawn(["herbstclient", "-i"], { stdout: "pipe", stderr: "ignore" })` | read event lines | `track.ts:333-335` |
|  | 6) wait for STDIN exit (opencode turn cancel) OR event stream | `Promise.race([reader.read(), untilStdinExit()])` | stdin EOF cancels tracker | `track.ts:349-354` |
|  | 7) parse event stream: for each line, re-classify wid and emit if state changed | loop reading events | `classifyWid(wid)` on each new line | `track.ts:348-369` |
|  | 8) on healthy: close notification; on death: return dead state; on drop/separation: open notification (replaces previous) | `if (state === "healthy") await notifier.close() else await notifier.open(state, wid)` | death -> return (tracker stops) | `track.ts:364-368` |
|  | 9) exit on stdin EOF, death, or SIGINT | `finally { proc.kill(); }` | return last state | `track.ts:371-373` |
| default mode | 10) quiet mode: skip notification lifecycle, only stdout reporting | if `flags.quiet` set, `notify` = null | no dunstify | `track.ts:394` |
| `--sentry WID` | 1) check if focused client is NOT the orchestrator (skip if sentry mode) | `isOrchestrator(focused)` | throw error if orchestrator focused (tag/cleanup removals unaffected) | `track.ts:139-150` |
|  | 2) run `sentryBody(wid)` to consume upstream tracker stream and drive notifications | none | consume stdin events | `track.ts:408-464` |
|  | 3) phase 1: while upstream stream flows, classify events, recover on death | read stdin, parse JSON events, apply `recover(state, wid)` for death/separation/drop/minimized | death -> `notifier.relaunch(wid)` | `track.ts:412-444` |
|  | 4) phase 2: upstream ended, waitHealthy(wid, 300_000) fallback classification | wait for up to 5 minutes for healthy; otherwise classify | loop waiting for state change | `track.ts:448-463` |
|  | 5) if healthy: close notification and exit; if death: launch terminal via `recover("death", wid)` | `if (state === "healthy") await notifier.close(); return` | death reopens session once | `track.ts:450-456` |
|  | 6) drop/separation: open notification and keep watching (no timeout) | `await notifier.open(state, wid)` | continue loop | `track.ts:458-462` |
| **any flag** | 1) `--quiet` flag: pass `quiet: true` to `trackUntil()`; no notification lifecycle | none | skip dunstify | `track.ts:42-37` |
|  | 2) `--sentry` flag: call `sentryBody(sentry)` instead of `trackUntil()` | none | different notification lifecycle | `track.ts:38-42` |

**source**: `track.ts:1-503`

---

## verify
**source**: `src/commands/verify.ts` → `src/lib/verify.ts` + internal spawns

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| default mode (no args) | 1) resolve checkout directory from `process.execPath` realpath → dots/herbctl/.local/share/herbctl | `readlink -f` on execPath; fallback to HERBCTL_CHECKOUT env | fail-soft null -> exit 1 | `verify.ts:43-55` |
|  | 2) parse current version from package.json: `v${version}` | `JSON.parse(readFileSync(versionPath))` | fail-soft if invalid -> exit 1 | `verify.ts:29` |
|  | 3) enumerate git tags with `git tag --sort=v:refname` | `Bun.spawnSync(["git", "tag", "--sort=v:refname"], { cwd: dir, stdout: "pipe", stderr: "pipe" })` | parse stdout.split("\n") | `verify.ts:59-67` |
|  | 4) compute previous major boundary tag: highest tag with major < current.major | `previousMajorBoundary(tags, cur)` | returns `{ tag, major, minor, patch }` or null | `verify.ts:50-63` |
|  | 5) compute minors since boundary using `minorsSince(tags, cur, boundary)` | `minorsSince()` | returns array of minor lines with firstTag | `verify.ts:69-111` |
|  | 6) load behaviors registry from `tests/rigor/behaviors.json` | `existsSync(registryPath)` -> `JSON.parse(readFileSync(registryPath, "utf8"))` | fail-soft if missing | `verify.ts:115-119` |
|  | 7) run guard suite: `bun test <guards>` where guards are unique behavior guards from registry | `Bun.spawnSync(["bun", "test", ...guards], { cwd: dir, stdout: "pipe", stderr: "pipe" })` | collect suiteRc and suiteOut | `verify.ts:130-139` |
|  | 8) determine failure: `gateFails(rows, flags.strict)` → any missing guards or (strict && unrecorded) | `gateFails()` | exit 1 if failed | `verify.ts:141-148` |
|  | 9) output text summary: print version, boundary tag, minors, per-minor states (verified/unverified/UNRECORDED), guard suite rc | console.log() formatted text | optional JSON output if `--json` | `verify.ts:157-169` |
|  | 10) if failed (or --json json.ok false) → exit 1 | none | process.exit(1) | `verify.ts:171` |
| `--since TAG` | 1) override boundary tag with parsed `parseTag(flags.since)` | `parseTag()` | fail-soft if invalid -> exit 1 | `verify.ts:104-111` |
|  | 2) remaining steps identical to default mode | same as steps 2-10 | use new boundary | `verify.ts:88-171` |
| `--strict` | 1) pass `strict: true` to `gateFails()` to fail unrecorded minors | `gateFails(rows, true)` | additional failure condition | `verify.ts:141-148` |
|  | 2) remaining steps identical to default mode | same as steps 2-10 | use strict flag | `verify.ts:88-171` |
| `--json` | 1) output machine-readable JSON: { ok, boundary, current, minors, guardSuiteRc } | `console.log(JSON.stringify({ ok: !failed, boundary: boundary?.tag ?? null, current: "v${version}", minors: rows.map(...), guardSuiteRc: suiteRc }, null, 2))` | no text summary | `verify.ts:143-155` |
|  | 2) remaining steps identical to default mode (except text output) | same as steps 2-9 | no console.log text | `verify.ts:88-172` |

**source**: `verify.ts:1-173`

---

## remove
**source**: `src/commands/remove.ts` → `src/lib/chains.ts`, `src/lib/allocate.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| bare mode | 1) orchestrator guard: check if focused client is the orchestrator (skip for tag/cleanup) | `isOrchestrator(focused)` | throw Error if orchestrator holds focus | `remove.ts:95-107` |
|  | 2) run `closeOrRemove()` from chains.ts (ModShift-q chain) | `hc chain lock or and compare tags.focus.floating_focused true jumpto off attr clients.focus.pseudotile off pseudotile remove unlock` | fails-soft on HC null | `chains.ts:313-321` |
|  | 3) (bare mode: if focused float, close it; if not, run close_or_remove) | same chain above | see chains.ts for details | `chains.ts:313-321` |
|  | 4) exit 1 if chain returns false | `navCommand()` wrapper returns 1 on false | process.exit(1) | `nav-command.ts:17-19` |
| `--tiling` | 1) orchestrator guard (same as bare) | `isOrchestrator(focused)` | throw if orchestrator | `remove.ts:95-107` |
|  | 2) check if focused tag has floating focus (`tags.focus.floating_focused` = "true") | `attr "tags.focus.floating_focused"` | if true, return (float untouched) | `remove.ts:33-38` |
|  | 3) if not float, get focused client winid and run `close()` | `attr "clients.focus.winid"`; `hc "close"` | fails-soft | `remove.ts:36-38` |
|  | 4) exit 1 if close returns false | `navCommand()` wrapper | process.exit(1) | `nav-command.ts:17-19` |
| `--frame` | 1) orchestrator guard | `isOrchestrator(focused)` | throw if orchestrator | `remove.ts:95-107` |
|  | 2) check if floating_focused and wid != "" → close floating window | `attr "tags.focus.floating_focused"`; `attr "clients.focus.winid"`; `hc "close", wid` | if true, return | `remove.ts:42-49` |
|  | 3) check frame_wcount != 0 → run closeTiling() (which runs close on tiling window) | `attr "tags.focus.curframe_wcount"`; `closeTiling()` | which calls `hc "close"` | `remove.ts:50-54` |
|  | 4) check client_count == 0 → use_previous + freeTag(tag) (tag not removed) | `attr "tags.focus.client_count"`; `attr "tags.focus.name"`; `hc "use_previous"`; `freeTag(tag)` | freeTag moves clients to first other tag then merges away | `remove.ts:56-63` |
|  | 5) else → run `remove()` on frame | `hc "remove"` | frame removed | `remove.ts:65-67` |
|  | 6) exit 1 if any step returns false | `navCommand()` wrapper | process.exit(1) | `nav-command.ts:17-19` |
| `--tag NAME` | 1) run `freeTag(NAME)` which moves clients to first other tag then merges away | `freeTag(NAME)` | moves clients; merges tag | `allocate.ts:101-112` |
|  | 2) exit 1 if freeTag returns null (last tag can't die) | if null, exit 1 | process.exit(1) | `allocate.ts:105` |
|  | 3) (no orchestrator guard needed as it only affects focused window removal) | none | none | `remove.ts:115-117` |
| `--cleanup` | 1) run `closeEmptyTags()` which iterates tags, finds first occupied tag, merges all empty tags into it | `closeEmptyTags()` | returns array of closed tag names | `allocate.ts:169-193` |
|  | 2) print list of closed tags or "no empty tags to remove" | console.log() | none | `allocate.ts:170-192` |
|  | 3) (no orchestrator guard) | none | none | `remove.ts:108-113` |
| **any mode** | 1) all modes use `navCommand()` wrapper which exits 1 on false | `navCommand("remove", ...) -> handler` | process.exit(1) on false | `nav-command.ts:12-21` |

**source**: `remove.ts:1-129`

---

## expand
**source**: `src/commands/expand.ts` → `src/lib/expand.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| bare mode | 1) run `expandSplit()` from expand.ts | `expandSplit()` | fails-soft | `expand.ts:89-132` |
|  | 2) acquire WM lock | `hc "lock"` | fail-soft on HC null | `expand.ts:92` |
|  | 3) loop for 6 rounds: walk to focus to get parent split and fraction | `walkToFocus()` | returns array of `SplitState` objects | `expand.ts:65-81` |
|  | 4) if no splits, return true (no-op on fresh call) | if splits.length === 0, return true | success | `expand.ts:96-100` |
|  | 5) compute target fraction (max if child 0, min if child 1) | `parent.focusedIndex === 0 ? FRACTION_MAX : FRACTION_MIN` | FRACTION_MAX=0.95, MIN=0.05 | `expand.ts:102` |
|  | 6) set parent fraction to target | `setAttr(`${parent.path}.fraction`, String(target))` | fail-soft | `expand.ts:105` |
|  | 7) re-read fraction via `get_attr` to detect if set was no-op (already at max) | `hc "get_attr" ${parent.path}.fraction` | returns string, parse to number | `expand.ts:109-112` |
|  | 8) if no change (abs(after-before) < 1e-9) return true (expansion succeeded) | if !maxed, return true | expansion done | `expand.ts:117-118` |
|  | 9) else: sibling is empty → collapse adjacent split | `subtreeEmpty(siblingPath)` returns true if subtree empty | if empty, proceed | `expand.ts:123` |
|  | 10) frame_focus to adjacent frame in split direction | `hc "frame_focus", adjacentDirection(parent.splitType, parent.focusedIndex)` | returns direction string | `expand.ts:124` |
|  | 11) remove the focused frame | `hc "remove"` | fails-soft | `expand.ts:125` |
|  | 12) loop continues, re-walks tree for next iteration | continue loop | `expand.ts:94-128` |
|  | 13) unlock WM after loop finishes | `hc "unlock"` | in finally block | `expand.ts:130-131` |
|  | 14) exit 1 if expandSplit returns false | `navCommand()` wrapper | process.exit(1) | `nav-command.ts:17-19` |

**source**: `expand.ts:1-132`

---

## reload
**source**: `src/commands/reload.ts` → `src/lib/imperatives.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| bare mode | 1) run `reload()` from imperatives.ts | `reload()` | fails-soft | `imperatives.ts:93-97` |
|  | 2) run helper script `reload_theme` with `--force` flag | `helper("reload_theme", ["--force"])` | helper script path from $HOME/.local/bin | `imperatives.ts:94` |
|  | 3) run `hc("reload")` to reload WM | `hc("reload")` | fail-soft on HC null | `imperatives.ts:95` |
|  | 4) return `hcOk && themeOk` | return boolean | true if both succeed | `imperatives.ts:96` |
|  | 5) exit 1 if false | `navCommand()` wrapper | process.exit(1) | `nav-command.ts:17-19` |

**source**: `reload.ts:1-7`

---

## xkill
**source**: `src/commands/xkill.ts` → `src/lib/chains.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| bare mode | 1) run `xkillOrClose()` from chains.ts (ModCtrl-q chain) | `hc chain or and attr clients.focus spawn xkill . close_and_remove` | fails-soft on HC null | `chains.ts:326-334` |
|  | 2) if focused client exists, spawn `xkill` to target it; else close_and_remove | same chain above | see chains.ts for details | `chains.ts:326-334` |
|  | 3) exit 1 if chain returns false | `navCommand()` wrapper | process.exit(1) | `nav-command.ts:17-19` |

**source**: `xkill.ts:1-8`

---

## completions
**source**: `src/commands/completions.ts` → `src/lib/completions.ts`

| mode / subcommand | draft sentences | calls issued | prompts / pure steps | source |
|---|---|---|---|---|
| `--bash` | 1) print bash completion script as heredoc string | return `bashScript()` function body | function defined at lines 37-51 | `completions.ts:37-51` |
|  | 2) script defines `_herbctl_completions()` completion function | none | bash completion function | `completions.ts:39-49` |
| `--zsh` | 1) print zsh completion script as heredoc string | return `zshScript()` function body | function defined at lines 54-66 | `completions.ts:54-66` |
|  | 2) script defines `_herbctl()` completion function | none | zsh completion function | `completions.ts:58-64` |
| `--fish` | 1) print fish completion script as heredoc string | return `fishScript()` function body | function defined at lines 70-86 | `completions.ts:70-86` |
|  | 2) script defines `_herbctl_completions()` completion function | none | fish completion function | `completions.ts:72-84` |
| `--internal` | 1) if `--words` or `--prefix` provided, query completion registry for candidates | `getCandidates(flags.words, flags.prefix ?? "")` | returns array of completion strings | `completions.ts:141-144` |
|  | 2) if no query, return full completions tree | `getTree()` | returns `{name, version, commands: [...]}` | `completions.ts:134-140` |
|  | 3) output JSON to stdout | `console.log(JSON.stringify(payload))` | compact JSON (no whitespace) | `completions.ts:145` |
| `--words ...` (internal) | 1) parse positional args as array of completed words so far | `flags.words` array | used by shell completion scripts | `completions.ts:112-115` |
|  | 2) call `getCandidates(flags.words, flags.prefix ?? "")` to get completions at current level | `getCandidates()` | filter by prefix, return candidates | `completions.ts:151-179` |
| `--prefix p` (internal) | 1) get prefix string to filter completions by | `flags.prefix` | used with --words | `completions.ts:116-118` |
|  | 2) call `getCandidates(flags.words, prefix)` to get completions matching prefix | `getCandidates()` | returns filtered candidates | `completions.ts:151-179` |
| **any mode** | 1) validate exactly ONE output mode (bash|zsh|fish|internal) | check which flags truthy, throw if != 1 | USAGE error if not exactly one | `completions.ts:121-124` |
|  | 2) handle chosen mode (bash|zsh|fish|internal) | branch on flag | print completion script or JSON | `completions.ts:125-146` |
|  | 3) for bash|zsh|fish: print heredoc script which defines completion function | none | the script is shell-safe (quoted strings) | `completions.ts:37-86` |

**source**: `completions.ts:1-147`

---

## gaps

- **open**: did not fully trace `runInTerminal()` calls to `terminal.ts` helper to confirm exact terminal command (use `launchTerminal()` from `terminal.ts` which uses `classPattern()` and `Bun.spawn()`).
- **track**: `sentryBody()` upstream consumption loop does not show explicit `at` commands to classify events (only uses `classifyWid()` called from `trackUntil()`).
- **verify**: `git tag` command stderr ignored (`stderr: "pipe"` only captures stdout); `git` failure returns null (not logged in output summary).
- **remove**: did not trace `freeTag()` fully to confirm `merge_tag` behavior (reads `tags.by-name.${tag}.client_count`).
- **expand**: `subtreeEmpty()` recursion not fully traced to its own `hc` calls (uses `attrTree()` then `subtreeEmpty()` on children).
- **reload**: `helper("reload_theme")` uses `Bun.spawnSync()` with `timeout: 5000` not shown in table.
- **xkill**: `xkill` spawn fails-soft but no output captured.
- **completions**: shell completion scripts (`bashScript`, `zshScript`, `fishScript`) include `herbctl` command invocation in comments but do not show actual runtime spawns (they are static heredocs).

## verifier verdicts

ROW completions | --bash | CONFIRM | bashScript() function body is returned as a heredoc string, completions.ts:37-51
ROW completions | --zsh | CONFIRM | zshScript() function body is returned as a heredoc string, completions.ts:54-66
ROW completions | --fish | CONFIRM | fishScript() function body is returned as a heredoc string, completions.ts:70-86
ROW completions | --internal | CONFIRM | queries completion registry using getCandidates(flags.words, flags.prefix), completions.ts:141-144
ROW completions | --internal | CONFIRM | returns full completions tree using getTree(), completions.ts:134-140
ROW completions | --internal | CONFIRM | outputs compact JSON to stdout, completions.ts:145
ROW completions | --words ... (internal) | CONFIRM | positional args are used as `flags.words` array for query, completions.ts:112-115
ROW completions | --prefix p (internal) | CONFIRM | prefix string is used as `flags.prefix` with --words, completions.ts:116-118
ROW completions | any mode | CONFIRM | validates exactly one output mode and branches on the chosen flag, completions.ts:121-146
ROW completions | any mode | CONFIRM | bash|zsh|fish print heredoc script defining completion function, completions.ts:37-86
