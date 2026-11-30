# Local changes (윤아 + Claude) — tell Shajay / redo after git pull

## 11/26 position-aware sockets
- File: TOPOGEN_FDM_Foundry/ui/tabs/tab1_tiles.js, function detectTileSocketsFromGraph
- Before: each face socket = 0/1 (any vertex touching the face), position ignored.
- After: each face is split 3x3; socket = which cells the leg ends land in. Centre cell only = 1 (same as built-in tiles), other patterns = text like "3+5", closed = 0. Socket button fills adjacency with equal codes only.
- Backup: ui/tabs/tab1_tiles_before_socketpatch_1126.js
- Prompt version (for Antigravity / documentation): "Modify detectTileSocketsFromGraph so each face is split into a 3x3 grid and the socket is the set of cells where leg ends touch the face; keep centre-only as 1 so built-in tiles still match."

## 11/26 15:30 — 3dm curve import fix (Claude)
- ui/tabs/tab1_tiles.js (curve import loop): `lastImportedId = tile.id` was an undeclared variable (Shajay original bug) → "Import error: Can't find variable: lastImportedId", and the loop stopped after the first .3dm file. Changed to `lastImportedTile = tile` (+ edge count). Backup: tab1_tiles_before_importfix_1126.js

## 11/26 23:25 (Claude) ③ seam labels in UNROLL .SVG
- core/unroll_patterns.mjs: computeSeamLabels() + hook before verifyUnrolledPatterns + <text class="seam-label"> in SVG.
- Yellow letter = same tube side seam / orange H+letter = hub seam with other bar in same cell / pink N+letter or N>i,j,k = end touching neighbour cell.
- Backups before this edit: TOPOGEN_FDM_Foundry/backups_claude_1126/*.after_antigravity_2312

## 11/26 23:50 (Claude) ④ laser SVG
- Unroll .SVG now also downloads <name>.laser.svg: white, no fills, CUT red #FF0000, SCORE blue #0000FF, ENGRAVE black text (groups CUT/SCORE/ENGRAVE), stroke 0.1mm, 1 unit = 1 mm.
- Folds flatter than "skip folds <" (default 5°, 3D angle between the two quads) get no score line.
- PQ panel: "Laser: engrave labels" checkbox + "skip folds <" number. Files: core/unroll_patterns.mjs (buildUnrolledPatternsLaserSVG, bar.foldDeg), core/index.mjs, ui/tabs/tab4_pq_mesh.js, ui/tabs/tab6_io.js.
- Backups: backups_claude_1126/*.before_laser_2335

## 11/26 23:50 (Claude) ⑤ end caps in .laser.svg
- computeEndCaps(): for each exported bar, open-end edge loops (N = meets bar of another cell, FOOT = leaf cap, END = open) -> flat cap polygon (Newell plane), unrolledJson.endCaps.
- Laser SVG: caps laid out in a row above the strips, red cut, engrave label "CAP i,j,k-B# N>i,j,k|FOOT". Hub ends inside the same cell get no cap. No tape flaps on caps.
- Backup: backups_claude_1126/unroll_patterns.mjs.before_caps_2342

## 11/27 00:40 Claude — bent end caps (fan caps)
- core/unroll_patterns.mjs computeEndCaps: if a cap opening is not flat (> 1 mm off plane, e.g. L-shaped/stepped cell boundary), the cap is a fan of triangles from the opening centroid, unrolled exactly (edge lengths = hole edges). Split into pieces so each piece < 300°. Blue score lines between triangles (same "skip folds < N°" rule). Label adds "k/n bentXXmm". Neighbour cell gets the identical cap surface (same loop, same centroid) → the two units meet face to face.
- Flat openings keep the old single flat polygon.
- Backup: backups_claude_1126/unroll_patterns.mjs.before_fancap_0035

## 11/27 00:45 Claude — closure check
- core/unroll_patterns.mjs computeClosureReport: per cell, counts every 3D edge of exported strips + cap loops; each must be used exactly twice → "closed". Also counts mesh quads that belong to no bar. Result in unrolledJson.closure, laser SVG comment "CLOSURE: …".
- ui/tabs/tab4_pq_mesh.js Laser button status: "Laser saved · N caps · 0,0,1 closed ✓" (green) or "… OPEN n" (yellow). Full report in console [laser closure].
- Backups: *.before_closure_0045

## 11/27 00:40 Claude — L-fold caps + one-piece cones
- Fan caps: cone-like (<360°) = 1 piece with a slit; only saddle-like (>360°) split.
- capTwoPlanes(): bent opening is first tried as two planes (L = two cube faces) — best split of the loop into 2 planar arcs (tol max(1.5mm, 10% of bend)); cap = one piece, two flat faces hinged on the chord (blue fold). Label "... L-fold". Falls back to fan if not two-planar.
- Backups: *.before_onepiece_0036, *.before_twoplane_0040

## 11/27 00:50 Claude — caps per cell + 3-plane caps
- computeEndCaps now works per CELL (all exported bars of the cell together): an opening at a branching node that spans several bars of the same cell = one closed loop (before: half loops per bar, closed by a fake chord → fan caps). Label "CAP cell-B41+B42 N>…".
- capThreePlanes(): opening on 3 planes → central triangle + 3 hinged flat faces in one piece ("Y-fold"). Tested: edge lengths exact.
- Order: flat → L-fold (2 planes) → Y-fold (3 planes) → fan.
- Backup: *.before_percell_0045

## 11/27 00:55 Claude — 3-face caps fold to a point (no central triangle)
- Y-fold with a flat central triangle was wrong (that triangle touches no neighbour). Now: the 3 planar arcs are the real joint planes (one per neighbour cell); they meet at one apex (3-plane intersection). Cap = fan from that apex = 3 flat faces, 2 blue folds + 1 slit cut along the 3rd fold line (tape it). One piece. Label "3-face (fold to a point)". Each face lies exactly on the plane shared with one neighbour.
- Backup: *.before_apex_0050

## 11/27 01:00 Claude — fold positions from neighbour labels
- Bent cap: fold vertices = where the neighbour cell (N> tag) changes along the opening. 2 neighbours → L-fold forced at those 2 points; 3 → 3-face pyramid forced; 1 neighbour bent → free L / 3-face search (each face ≥ 2 edges), else fan. Fixes B20 (2 neighbours) coming out as a sliver 3-face.
- Backup: *.before_tagsplit_0100

## 11/27 11:50 Claude — 3-face cap apex guard
- capThreePlanes: if the 3 joint planes are nearly parallel the apex flies far away -> huge sliver "fold to a point" cap. Now rejected when apex is farther from the opening centroid than the opening radius -> falls back to the fan cap from the centroid (edge lengths still exact).
- Backup: backups_claude_1126/unroll_patterns.mjs.before_apexguard_1127

## 11/27 12:20 Claude — Module View (V2 page only)
- New file ui/display/module_view.js + panel "Module View (strips + caps)" in index_TOPOGEN_PQM_ELASTICA_FDM_V2.html (left panel, above Camera Views).
- Checkbox shows ONE module (voxel cell) = its strips + its end caps in 3D (caps coloured by type: orange flat / yellow ㄱ 2-face / red 3-face / magenta bent fan, labels C1, C2…), legend lists each cap's neighbour (N>i,j,k / FOOT) and closed ✓ check. ◀ ▶ step through modules (also sets the Cell Picker, so Laser .SVG exports that module).
- "All modules (exploded)" + gap slider: every module with its caps, pulled apart; the selected one in colour, others grey.
- "2D unroll (this module)": floating panel with that module's laser SVG (strips + caps), + / − zoom.
- core/unroll_patterns.mjs: caps now also carry tris3D / loop3D (3D cap surface) for display. Backup: backups_claude_1126/unroll_patterns.mjs.before_tris3d_1127, index_V2.before_moduleview_1127.html

## 11/27 13:10 Claude — Laser sheet packing (A4 / A3 / custom)
- PQ panel under "Laser: engrave labels": Sheet dropdown (Free (old) / A4 297×210 / A3 420×297 default / Custom W×H), margin (10), gap (5) mm.
- core/unroll_patterns.mjs: packLaserItemsMM + buildPackedLaserSVG. Each strip piece and each cap = one item, turned to its smallest bounding box (5° steps), MaxRects packing (0/90°), largest first; modules never share a sheet; corner engrave "module i,j,k · sheet 1/3". Seam letters and labels move with their piece. Piece bigger than the sheet = own sheet marked OVERSIZE + warning in the status line. Sheet outlines grey (do not cut).
- Module View 2D panel uses the same sheet setting.
- Backups: backups_before_gpt_1127/ (unroll_patterns.mjs, tab4_pq_mesh.js), backups_claude_1126/module_view.before_pack_1127.js

## 11/27 13:20 Claude — Laser .3DM (Rhino)
- PQ panel: "Laser .3DM" button next to Laser .SVG. Same packed sheet layout (uses the Sheet setting; Free → A3) as a Rhino file in millimetres.
- Layers: CUT (red, closed polylines per piece/cap), SCORE (blue lines), LABEL (black TextDots: piece names, seam letters a-a, cap labels), SHEET (grey sheet outlines + "module · sheet n/m" dot). One Rhino group per module (SelGroup / object name "module i,j,k").
- Note: TextDots do not engrave; for engraving labels use the SVG or convert in Rhino.
- core/unroll_patterns.mjs buildPackedLaserSVG fills options.geom; ui/tabs/tab4_pq_mesh.js handler. Backups: backups_claude_1126/*.before_3dm_1127

## 11/27 13:30 Claude — engravable labels in Laser .3DM
- Labels are now single-stroke line text (strokeTextLines in core/unroll_patterns.mjs), not TextDots → can be engraved.
- Layers: CUT (red) / SCORE (blue fold lines) / PIECE_NAME (black: strip piece names + cap labels) / SEAM_LABEL (green: seam letters a-a, Ha, Nb) / SHEET (grey outlines + sheet label). Each layer can get its own laser power.
- Laser .SVG: text split into groups ENGRAVE_NAME and ENGRAVE_SEAM (still SVG <text>).
- Curves are PolylineCurves (smaller file). Backups: backups_claude_1126/*.before_font_1127

## 11/27 22:00 Claude — seam labels on end caps
- core/unroll_patterns.mjs computeCapSeamLabels(): every cap edge run glued to one strip piece gets "C<cap>.<n>" (cap number = C1, C2… in Module View, per module), engraved on the SAME 3D edge of the strip and of the cap. Placed at the edge middle, or 1/4 / 3/4 along it if another seam letter (e.g. N-letter) is already there.
- Caps carry edge2D (loop edge -> 2D edge per cap piece; flat / L-fold / fan / 3-face) and seams[]. Shown in Laser .SVG (ENGRAVE_SEAM, green), Laser .3DM (SEAM_LABEL layer), Module View 2D, and the free-layout laser SVG.
- Note found while testing: L-fold caps can be ~10% off in edge length when the opening is bent ~10 mm (the 2-plane split is projected, not exact). Flat and fan caps are exact.
- Backup: backups_claude_1126/unroll_patterns.mjs.before_capseam_1127

## 11/28 15:15 Claude — symmetric leaf caps (subdivision kept symmetric)
- Problem: symmetric layout -> after Catmull-Clark (+PQ) the model was ~10 mm off-symmetric and W != D. Cause: core/pq_solidifier.mjs appendPureQuadLeafCap fans the 8-gon end cap into 4 quads starting from ring index 0; mirrored tubes start at a different vertex, so their caps were fanned the other way -> CC smoothed them differently.
- Fix: the cap picks its quad corners (even or odd ring vertices) by a score that is unchanged by X / Y / Z mirrors and X<->Y swap. Tested with my_tiles X/Y tiles stacked 2x2x3: CC+PQ, CC x2, longitudinal, ring subdiv all symmetric to < 0.1 mm (was ~10 mm), mesh still watertight.
- Backup: backups_claude_1126/pq_solidifier.mjs.before_symcap_1128

## 11/28 15:40 Claude — Mold Check (V2 page, Module View panel)
- New ui/display/mold_check.js (computeMoldGroups) + "Mold Check" block under Module View: tol (mm, default 1) + button.
- Each module's tube surface (vertices of its strip quads, relative to its voxel centre) is compared with every mold found so far, trying the 24 cube rotations (no mirror: a mold casts one handedness). Same within tol -> same mold. Result: "N modules -> K molds", per mold the count, max deviation (mm) and cell list. Click a mold = selects those cells (Cell Picker highlight, so Laser export takes them) and jumps Module View there; "All modules (exploded)" colours the other modules by mold.
- Test (my_tiles, Y legs + 3 X layers, 2x2): 16 modules -> 4 molds (one per layer, x4 each), max 0.3 mm coarse / 0.2 mm after Catmull-Clark+PQ.
- Backups: backups_claude_1126/index_V2.before_mold_1128.html, module_view.before_mold_1128.js
- 11/28 16:10: Mold Check diagnostics: each mold that stands alone shows its nearest other mold and how far off (mm), or "MIRROR" when it is only a mirror image of another one; checkbox "count mirror images as same". module_view / mold_check imports are versioned (?v=) so browsers load the new code.

## 11/29 13:45 Claude — tape tabs + piece names inside the piece (laser sheets)
- PQ panel, under Sheet: "Tape tabs" checkbox + len (20) / space (15) / depth (8) mm. Works with a Sheet size (A4/A3/Custom), in Laser .SVG, Laser .3DM and Module View 2D.
- Tabs go on ONE side of every glued edge only: strip-strip seams (same bar or same module) -> the lower bar number / piece / quad gets it; strip-cap edges -> the cap gets the tab, the strip none. Joins to another module (N) are closed by caps, so no strip tab there.
- Short trapezoid tabs spread evenly along each edge run, 2 mm clear of the ends. A run is split at every blue fold (score) line end and at corners > 30 deg -> a tab never crosses a fold, it folds with its piece. Gaps between tabs stay red cut.
- New layers: TAB_CUT (magenta #FF00FF, cut) and TAB_FOLD (cyan, fold/score the hinge). SVG groups with the same names.
- Piece names + cap labels are now placed INSIDE the piece: turned along the piece's long axis, moved/shrunk until the whole label fits inside, not over a fold line or a seam letter (engrave layer PIECE_NAME / ENGRAVE_NAME). .3DM stroke text rotates too.
- Code: core/unroll_patterns.mjs computeSeamLabels (bar.tabEdges), addTapeTabs(), fitLabelInside(), buildPackedLaserSVG; ui/tabs/tab4_pq_mesh.js UI + readLaserSheetOptions().tabs + .3DM layers.
- Backups: backups_claude_1126/unroll_patterns.mjs.before_tabs_1129, tab4_pq_mesh.js.before_tabs_1129
- 11/29 13:55: label fit tries a grid of spots + 45° turns + down to 35% size (3-face cap labels now fit too). Check on 4 test models: every glued seam tab on one side only, 0 tabs crossing a fold, all names inside. Geom text carries fitted flag.
- 11/29 14:10: seam letters (green) also fitted INSIDE their piece, near their edge spot, never overlapping another label (were overlapping / sticking out at slanted strip ends). Seam letters placed first, then the piece name. Check 4 models: all labels inside, 0 overlaps.
- 11/29 14:35: cap name on the laser sheet shortened to 'C<no> cell-B<bars> <kind>' (e.g. 'C1 0,0,0-B0 3-face'; same C-number as the green C1.x seam letters and Module View). Label placement now also rejects any box that crosses the piece outline (missed before: the thin slit of 3-face / fan caps fell between the point probes, so the long CAP name ran over the cut lines). New independent check on the exported geometry (label strokes vs every cut/tab/fold line + label vs label) on 4 test models incl. a 3-face corner node: 0 crossings, 0 overlaps; the old version fails it (4 caps). Checker kept in project files: topogen_tabs_1129/check_labels.mjs

## 11/30 11:10 Claude — engraved text size inputs
- PQ panel under Tape tabs: "Text mm: name 4.5 / seam 4 / cap 3" (font size; letter height 0.75x). Defaults raised from 4 / 3.5 / 3. Labels still shrink to fit small pieces. Used by Laser .SVG, .3DM, Module View.
- Backups: backups_claude_1126/*.before_textsize_1130

## 11/30 22:45 Claude — export modules as 3D objects (Module View)
- V2 Module View: buttons "Modules .3DM" and "Modules .OBJ" (under 2D unroll / Refresh). Every module = its strip pieces + its end caps (closed unit, checked: 0 open edges per module on a 4-module test). Units mm.
- Positions: exploded with the current gap when "All modules (exploded)" is on, else in place.
- .3DM: layers STRIPS / CAPS, one Rhino group per module ("module i,j,k"), each piece/cap its own mesh named "module i,j,k · <piece>" / "module i,j,k · C<n> <kind>". .OBJ: one o per piece/cap, g module_i_j_k.
- module_view import versioned ?v=1130a. Backups: backups_claude_1126/module_view.before_export_1130.js, index_V2.before_export_1130.html
- 11/30 23:05: Modules .3DM now has one layer per module "MODULE i,j,k" (own colour; hide/lock/recolour e.g. cast vs not yet) + LABELS layer with a TextDot "i,j,k" 40 mm above each module (in its group). Caps named "module i,j,k · cap C<n> ...". Checked with rhino3dm 8.4 in node: layers / group / TextDot read back OK. Import ?v=1130b.
