/**
 * WFC-FDM Foundry — Tab 4: All-Quad PQ Tubular Mesh Solidifier & Unroll (ui/tabs/tab4_pq_mesh.js)
 *
 * Student Quick-Map:
 *   - Edit Tab 4 sliders, checkboxes & subdiv buttons     -> mountTab4PqMesh()
 *   - Edit 3D tubular mesh shading, wireframe & inner bore -> renderTubularMesh()
 *   - Edit 2D PQ strip preview canvas (PCA-aligned)        -> drawUnrolledLoopCanvas()
 *   - Edit 3D ground-plane laser sheet unroll preview      -> renderUnrolledStrips3D()
 *   - Edit Solidify / Longitudinal / CC / Ring / PQ ops    -> solidifyActiveGraph(), apply*FromUI()
 */

import * as THREE from 'three';
import {
    appState,
    actions,
    CORE,
    TUBE_DEFAULTS,
    UI_LOOP_PALETTE,
    $,
    $$,
    setTxt,
    bindSlider,
    downloadBlob
} from '../state/workbench_state.js';
import {
    viewport,
    sharedMaterials,
    sharedGeometries,
    clearGroup,
    recomputeModelBox
} from '../display/viewport_scene.js';
import { applyOutlinerVisibility, refreshOutliner } from '../display/display_hud.js';

let unrollStripMats = null;
function getUnrollStripMats() {
    if (!unrollStripMats) {
        unrollStripMats = UI_LOOP_PALETTE.map(hex => new THREE.MeshBasicMaterial({
            color: hex, transparent: true, opacity: 0.88, side: THREE.DoubleSide
        }));
    }
    return unrollStripMats;
}

export function mountTab4PqMesh() {
    const pane = $('tab-pq');
    if (!pane) return;
    pane.innerHTML = `
        <div class="bg-gray-900/90 border border-gray-700 rounded p-2 space-y-1.5 text-[10px] font-mono">
            <div class="flex items-center justify-between font-sans">
                <span class="text-[10px] font-semibold uppercase tracking-wider text-pink-400">PQ Tubular Mesh Solidifier</span>
                <span id="tube-manifold-badge" class="text-[9px] font-mono text-gray-400">Not Built</span>
            </div>

            <div class="flex items-center space-x-2 min-w-0">
                <span class="w-16 text-gray-400 flex-shrink-0">Outer R</span>
                <input type="range" id="rng-tube-radius" min="0.040" max="0.200" step="0.001" value="0.0600" class="min-w-0 flex-1 h-1.5 bg-gray-700 rounded-lg cursor-pointer accent-pink-500">
                <span id="val-tube-radius" class="w-12 text-right text-gray-200 flex-shrink-0">0.06m</span>
            </div>

            <div class="flex items-center space-x-2 min-w-0">
                <span class="w-16 text-gray-400 flex-shrink-0">Inner R</span>
                <input type="range" id="rng-tube-inner-radius" min="0.000" max="0.199" step="0.001" value="0.0300" class="min-w-0 flex-1 h-1.5 bg-gray-700 rounded-lg cursor-pointer accent-cyan-400">
                <span id="val-tube-inner-radius" class="w-12 text-right text-gray-200 flex-shrink-0">0.03m</span>
            </div>

            <div id="tube-status-badge" class="bg-gray-950/75 border border-gray-800 rounded px-1.5 py-0.5 text-[8.5px] font-mono text-cyan-300 flex items-center justify-between">
                <span>t = 30.0 mm (Ro 60.0 · Ri 30.0 mm)</span>
                <span class="text-gray-400">Miter Clamp: ON</span>
            </div>

            <div class="flex items-center space-x-2 min-w-0">
                <span class="w-16 text-gray-400 flex-shrink-0">Sides (N)</span>
                <input type="range" id="rng-tube-sides" min="4" max="16" step="2" value="8" class="min-w-0 flex-1 h-1.5 bg-gray-700 rounded-lg cursor-pointer accent-pink-500">
                <span id="val-tube-sides" class="w-12 text-right text-gray-200 flex-shrink-0">8</span>
            </div>

            <div class="flex items-center space-x-2 min-w-0">
                <span class="w-16 text-gray-400 flex-shrink-0">Subdiv (L)</span>
                <input type="range" id="rng-tube-subdiv" min="0" max="4" step="1" value="1" class="min-w-0 flex-1 h-1.5 bg-gray-700 rounded-lg cursor-pointer accent-cyan-400">
                <span id="val-tube-subdiv" class="w-12 text-right text-gray-200 flex-shrink-0">1</span>
            </div>
            <input type="range" id="rng-tube-offset" min="0.02" max="0.40" step="0.01" value="0.04" class="hidden">
            <span id="val-tube-offset" class="hidden">0.04m</span>

            <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[9px] font-sans text-gray-300">
                <label class="flex items-center space-x-1 cursor-pointer" title="Stitch tube rings along exact bisector planes at junctions">
                    <input type="checkbox" id="chk-tube-bisector" checked class="accent-pink-500 rounded">
                    <span>Bisector</span>
                </label>
                <label class="flex items-center space-x-1 cursor-pointer" title="Per-node acute-angle radius clamping r_node(v) <= Outer R so short/acute struts never miter-overlap; uncheck for uniform constant Outer R">
                    <input type="checkbox" id="chk-tube-miter-clamp" checked class="accent-amber-400 rounded">
                    <span>Miter Clamp</span>
                </label>
                <label class="flex items-center space-x-1 cursor-pointer" title="Negotiated face-loop Planar Quad (PQ) optimization">
                    <input type="checkbox" id="chk-tube-pq" checked class="accent-cyan-400 rounded">
                    <span>PQ Planarize</span>
                </label>
                <label class="flex items-center space-x-1 cursor-pointer" title="Close degree-1 leaf ends with pure-quad caps (uncheck to inspect open hollow pipe wall thickness)">
                    <input type="checkbox" id="chk-tube-cap-leaves" checked class="accent-pink-500 rounded">
                    <span>Caps</span>
                </label>
                <label class="flex items-center space-x-1 cursor-pointer" title="Toggle 3D tubular mesh visibility in viewport">
                    <input type="checkbox" id="chk-tube-show" checked class="accent-pink-500 rounded">
                    <span>Show</span>
                </label>
            </div>

            <button id="btn-solidify-tubes" class="cad-btn on w-full py-1.5">⚡ Solidify → All-Quad PQ</button>

            <div class="grid grid-cols-2 gap-1 pt-0.5 font-sans">
                <button id="btn-reset-pq-default" class="cad-btn text-[9px] py-1" title="Reset all PQ tube parameters to default values and rebuild default tube on active graph">↺ Reset Tube Default</button>
                <button id="btn-reset-pq-graph" class="cad-btn text-[9px] py-1" title="Clear solidified PQ mesh and revert viewport to centerline graph">↺ Reset to Graph</button>
            </div>

            <div class="grid grid-cols-2 gap-1 pt-0.5 font-sans">
                <button id="btn-long-subdiv-pq" class="cad-btn cyan text-[9px] py-1" title="Apply 1 level of 1D Cubic B-Spline Longitudinal Subdivision + Negotiated PQ Planarization">═ Longitudinal Subdiv + PQ</button>
                <button id="btn-cc-subdiv-pq" class="cad-btn accent text-[9px] py-1" title="Apply 1 level of Catmull-Clark Subdivision + Negotiated PQ Planarization">⊞ Catmull-Clark + PQ</button>
                <button id="btn-ring-subdiv-pq" class="cad-btn cyan text-[9px] py-1" title="Apply 1 level of Circumferential Ring Subdivision + Negotiated PQ Planarization">◎ Ring Subdiv + PQ</button>
                <button id="btn-only-pq-opt" class="cad-btn accent text-[9px] py-1" title="Run Negotiated Face-Loop PQ Planarization Only without changing mesh topology">✦ Only PQ Optimisation</button>
            </div>

            <div class="pt-1 border-t border-gray-800 space-y-1 font-sans">
                <div class="flex items-center justify-between text-[9px] text-gray-400">
                    <span class="uppercase font-semibold tracking-wider">Coloring Mode</span>
                    <span id="tube-loop-count-badge" class="font-mono text-pink-400">0 loops</span>
                </div>
                <div class="grid grid-cols-2 gap-1">
                    <button data-tube-color="solid"        class="tube-color-btn cad-btn text-[9px] py-0.5">Solid</button>
                    <button data-tube-color="longitudinal" class="tube-color-btn cad-btn seg-on text-[9px] py-0.5">Longitudinal Strips</button>
                    <button data-tube-color="ring"         class="tube-color-btn cad-btn text-[9px] py-0.5">Ring Loops</button>
                    <button data-tube-color="heatmap"      class="tube-color-btn cad-btn text-[9px] py-0.5">Planarity Heatmap</button>
                    <button data-tube-color="unroll_pieces" class="tube-color-btn cad-btn text-[9px] py-0.5 col-span-2">Unroll Pieces</button>
                </div>
            </div>

            <div class="pt-1 border-t border-gray-800 space-y-1 font-sans">
                <button id="btn-toggle-unroll-3d" class="cad-btn cyan w-full py-1 flex items-center justify-between text-[9.5px]" title="Render flat 2D unrolled PQ face-loop strips on the ground plane alongside the 3D structure">
                    <span>Toggle 3D Unrolled PQ Strips</span>
                    <span id="unroll-3d-state" class="font-mono text-[9px] opacity-90">OFF</span>
                </button>

                <!-- Group unroll by cell & Cell Picker -->
                <div class="bg-gray-950/70 border border-gray-800 rounded p-1.5 space-y-1">
                    <div class="flex items-center justify-between">
                        <label class="flex items-center space-x-1.5 cursor-pointer text-[9px] text-gray-200" title="Put each voxel cell's bars on their own sheet(s) labeled 'cell i,j,k'">
                            <input type="checkbox" id="chk-unroll-group-cell" class="accent-pink-500 rounded">
                            <span class="font-semibold text-pink-300">Group unroll by cell</span>
                        </label>
                        <span id="unroll-cell-count-badge" class="text-[8.5px] font-mono text-gray-400">0 cells</span>
                    </div>

                    <div class="space-y-0.5">
                        <div class="flex items-center justify-between text-[8.5px] text-gray-400">
                            <span>Cell Picker (Unroll .SVG export filter):</span>
                            <div class="flex space-x-1">
                                <button id="btn-unroll-cell-all" class="text-[8px] text-cyan-400 hover:underline">All</button>
                                <span class="text-gray-600">·</span>
                                <button id="btn-unroll-cell-clear" class="text-[8px] text-gray-400 hover:underline">Clear</button>
                            </div>
                        </div>
                        <select id="sel-unroll-cells" multiple size="3" class="w-full bg-gray-900 border border-gray-700 rounded text-[9px] text-gray-200 font-mono px-1 py-0.5 focus:border-pink-500 focus:outline-none" title="Hold Ctrl/Cmd to select multiple cells for unroll export">
                            <option value="all" selected>All Cells</option>
                        </select>
                    </div>

                    <div class="flex items-center justify-between text-[8.5px] text-gray-300 pt-0.5" title="Unroll .SVG also downloads a .laser.svg: red cut, blue score, black engrave text">
                        <label class="flex items-center space-x-1 cursor-pointer"><input type="checkbox" id="chk-laser-labels" class="accent-pink-500 rounded" checked><span>Laser: engrave labels</span></label>
                        <label class="flex items-center space-x-1">skip folds &lt;<input type="number" id="num-laser-min-fold" value="5" min="0" max="90" step="1" class="w-9 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5 mx-0.5">°</label>
                    </div>
                    <div class="flex items-center flex-wrap gap-1 text-[8.5px] text-gray-300 pt-0.5" title="Laser sheet: pieces are turned flat and packed per module (Claude 11/27)">
                        <span>Sheet</span>
                        <select id="sel-laser-sheet" class="bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                            <option value="free">Free (old)</option><option value="297x210">A4 297×210</option><option value="420x297" selected>A3 420×297</option><option value="custom">Custom</option>
                        </select>
                        <input type="number" id="num-laser-sw" value="600" min="50" step="10" title="custom width mm" class="w-11 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">×<input type="number" id="num-laser-sh" value="400" min="50" step="10" title="custom height mm" class="w-11 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>margin</span><input type="number" id="num-laser-margin" value="10" min="0" step="1" class="w-8 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>gap</span><input type="number" id="num-laser-gap" value="5" min="0" step="1" class="w-8 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                    </div>
                    <div class="flex items-center flex-wrap gap-1 text-[8.5px] text-gray-300 pt-0.5" title="Tape tabs (Claude 11/29): short flaps on ONE side of every glued edge (caps get the tab, strips not, on cap edges). Split at every blue fold line so tabs fold with the piece. Magenta = cut, cyan = fold. Needs a Sheet size (not Free).">
                        <label class="flex items-center space-x-1 cursor-pointer"><input type="checkbox" id="chk-laser-tabs" class="accent-pink-500 rounded"><span>Tape tabs</span></label>
                        <span>len</span><input type="number" id="num-tab-len" value="20" min="3" step="1" title="tab length along the edge, mm" class="w-8 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>space</span><input type="number" id="num-tab-gap" value="15" min="0" step="1" title="min. empty space between tabs, mm" class="w-8 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>depth</span><input type="number" id="num-tab-depth" value="8" min="2" step="1" title="how far the tab sticks out, mm" class="w-8 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                    </div>
                    <div class="flex items-center flex-wrap gap-1 text-[8.5px] text-gray-300 pt-0.5" title="Engraved text size in mm (font size; letter height = 0.75 x). Labels still shrink to fit small pieces (Claude 11/30)">
                        <span>Text mm: name</span><input type="number" id="num-txt-name" value="4.5" min="1" step="0.5" class="w-9 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>seam</span><input type="number" id="num-txt-seam" value="4" min="1" step="0.5" class="w-9 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                        <span>cap</span><input type="number" id="num-txt-cap" value="3" min="1" step="0.5" class="w-9 bg-gray-900 border border-gray-700 rounded text-[8.5px] text-gray-200 px-0.5">
                    </div>
                    <div class="flex items-center justify-between pt-0.5">
                        <span id="unroll-cell-status" class="text-[8px] font-mono text-gray-400 truncate">All cells selected</span>
                        <div class="flex space-x-1"><button id="btn-pq-export-laser-svg" class="cad-btn text-[8.5px] py-0.5 px-2" style="color:#f87171;border-color:#f87171" title="Laser file only: red cut, blue score, black engrave, end caps">Laser .SVG</button><button id="btn-pq-export-laser-3dm" class="cad-btn text-[8.5px] py-0.5 px-2" style="color:#fbbf24;border-color:#fbbf24" title="Same laser layout as a Rhino file (mm), layers CUT / SCORE / PIECE_NAME / SEAM_LABEL / SHEET, one group per module">Laser .3DM</button><button id="btn-pq-export-unrolled-svg" class="cad-btn text-[8.5px] py-0.5 px-2" title="Export 2D unrolled PQ strip patterns for selected cells (.svg + .unrolled.json)">Unroll .SVG</button></div>
                    </div>
                </div>

                <div class="flex items-center justify-between text-[8.5px] font-mono text-gray-400">
                    <span id="unroll-loop-label" class="text-cyan-400 truncate">2D PQ Strip Preview (click to cycle)</span>
                </div>
                <canvas id="unroll-canvas" width="308" height="82" class="w-full bg-gray-950 border border-gray-800 rounded cursor-pointer" title="Click to cycle through unrolled PQ face loops"></canvas>
            </div>

            <div id="tube-readout" class="bg-gray-950/80 border border-gray-800 rounded px-1.5 py-1 text-[9px] text-gray-300 leading-snug">
                V: 0 · Quads: 0 · Tris: 0 · Manifold: —
            </div>
        </div>
    `;
}

function buildQuadDominantWireframeGeometry(vertices, quads, triangles) {
    const uniqueEdges = new Set();
    const addEdge = (a, b) => uniqueEdges.add(a < b ? `${a},${b}` : `${b},${a}`);
    for (const q of quads) { addEdge(q[0], q[1]); addEdge(q[1], q[2]); addEdge(q[2], q[3]); addEdge(q[3], q[0]); }
    for (const t of triangles) { addEdge(t[0], t[1]); addEdge(t[1], t[2]); addEdge(t[2], t[0]); }
    const wireframePositions = new Float32Array(uniqueEdges.size * 6);
    let ptr = 0;
    for (const edgeStr of uniqueEdges) {
        const comma = edgeStr.indexOf(',');
        const a = parseInt(edgeStr.slice(0, comma), 10);
        const b = parseInt(edgeStr.slice(comma + 1), 10);
        const va = vertices[a], vb = vertices[b];
        if (!va || !vb) continue;
        wireframePositions[ptr++] = va.x; wireframePositions[ptr++] = va.y; wireframePositions[ptr++] = va.z;
        wireframePositions[ptr++] = vb.x; wireframePositions[ptr++] = vb.y; wireframePositions[ptr++] = vb.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(wireframePositions.subarray(0, ptr), 3));
    return geo;
}

function localQuadRelPlanarity(vertices, q) {
    const p0 = vertices[q[0]], p1 = vertices[q[1]], p2 = vertices[q[2]], p3 = vertices[q[3]];
    if (!p0 || !p1 || !p2 || !p3) return 0;
    const d1x = p2.x - p0.x, d1y = p2.y - p0.y, d1z = p2.z - p0.z;
    const d2x = p3.x - p1.x, d2y = p3.y - p1.y, d2z = p3.z - p1.z;
    const nx = d1y * d2z - d1z * d2y, ny = d1z * d2x - d1x * d2z, nz = d1x * d2y - d1y * d2x;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen < 1e-10) return 0;
    const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y, sz = p0.z - p1.z + p2.z - p3.z;
    const skewDist = Math.abs(sx * nx + sy * ny + sz * nz) / (2 * nLen);
    const avgDiag = 0.5 * (Math.hypot(d1x, d1y, d1z) + Math.hypot(d2x, d2y, d2z));
    return skewDist / Math.max(avgDiag, 1e-6);
}

export function walkAndRefreshFaceLoops(solid) {
    const { faceLoopState, tubeState } = appState;
    if (!solid || !solid.vertices || !solid.quads || solid.quads.length === 0) {
        faceLoopState.loops = [];
        faceLoopState.quadToLoopId = [];
        drawUnrolledLoopCanvas();
        return;
    }
    const dir = tubeState.colorMode === 'ring' ? 'ring' : 'longitudinal';
    const res = CORE.walkMeshFaceLoops(solid.vertices, solid.quads, dir, {
        inheritedQuadColors: faceLoopState.quadInheritedColors ? faceLoopState.quadInheritedColors[dir] : null,
        quadParentLoopIds: faceLoopState.quadParentLoopIds ? faceLoopState.quadParentLoopIds[dir] : null
    });
    faceLoopState.loops = res.loops || [];
    faceLoopState.quadToLoopId = res.quadToLoopId || new Int32Array(solid.quads.length).fill(-1);
    if (res.quadInheritedColors) faceLoopState.quadInheritedColors = res.quadInheritedColors;
    if (res.quadParentLoopIds) faceLoopState.quadParentLoopIds = res.quadParentLoopIds;
    if (res.parentLoopAdjacency) faceLoopState.parentLoopAdjacency = res.parentLoopAdjacency;
    if (res.pqStats) faceLoopState.pqStats = res.pqStats;

    for (const lp of faceLoopState.loops) {
        if (!lp.unrolled2D) lp.unrolled2D = CORE.unrollFaceLoop2D(solid.vertices, solid.quads, lp);
    }
    if (faceLoopState.selectedLoopIdx >= faceLoopState.loops.length) faceLoopState.selectedLoopIdx = 0;
    setTxt('tube-loop-count-badge', `${faceLoopState.loops.length} loops`);
    drawUnrolledLoopCanvas();
}

export function drawUnrolledLoopCanvas() {
    const unrollCanvas = $('unroll-canvas');
    const unrollLabel = $('unroll-loop-label');
    if (!unrollCanvas) return;
    const ctx = unrollCanvas.getContext('2d');
    const W = unrollCanvas.width, H = unrollCanvas.height;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, W, H);

    const loops = appState.faceLoopState.loops;
    if (!loops || loops.length === 0) {
        if (unrollLabel) unrollLabel.textContent = '2D PQ Strip Preview (solidify first)';
        return;
    }
    const selIdx = Math.max(0, Math.min(loops.length - 1, appState.faceLoopState.selectedLoopIdx));
    const loop = loops[selIdx];
    const u2d = loop.unrolled2D;
    if (!u2d || !u2d.quads2D || u2d.quads2D.length === 0) return;

    const hexVal = (loop.colorHex !== undefined ? loop.colorHex : 0x38bdf8);
    const hexStr = '#' + hexVal.toString(16).padStart(6, '0');
    if (unrollLabel) {
        const errPct = ((loop.maxPlanarityErr || 0) * 100).toFixed(2);
        unrollLabel.textContent = `Loop #${loop.id + 1}/${loops.length} (${loop.steps.length}Q · warp ${errPct}%) · click cycle`;
        unrollLabel.style.color = hexStr;
    }

    let cx2 = 0, cy2 = 0, nPts = 0;
    u2d.quads2D.forEach(q2 => q2.pts.forEach(p => { cx2 += p.x; cy2 += p.y; nPts++; }));
    cx2 /= Math.max(nPts, 1); cy2 /= Math.max(nPts, 1);
    let covXX = 0, covYY = 0, covXY = 0;
    u2d.quads2D.forEach(q2 => q2.pts.forEach(p => {
        const dx = p.x - cx2, dy = p.y - cy2;
        covXX += dx * dx; covYY += dy * dy; covXY += dx * dy;
    }));
    const ang = -0.5 * Math.atan2(2 * covXY, covXX - covYY);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const rotQuads = u2d.quads2D.map(q2 => q2.pts.map(p => {
        const dx = p.x - cx2, dy = p.y - cy2;
        const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca;
        if (rx < minX) minX = rx; if (rx > maxX) maxX = rx;
        if (ry < minY) minY = ry; if (ry > maxY) maxY = ry;
        return { x: rx, y: ry };
    }));

    const pad = 10;
    const scale = Math.min((W - pad * 2) / Math.max(maxX - minX, 1e-4), (H - pad * 2) / Math.max(maxY - minY, 1e-4));
    const ox = W * 0.5 - ((minX + maxX) * 0.5) * scale;
    const oy = H * 0.5 + ((minY + maxY) * 0.5) * scale;

    rotQuads.forEach((pts, idx) => {
        const sp = pts.map(p => ({ x: ox + p.x * scale, y: oy - p.y * scale }));
        ctx.fillStyle = hexStr + '44';
        ctx.strokeStyle = hexStr;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(sp[0].x, sp[0].y);
        ctx.lineTo(sp[1].x, sp[1].y);
        ctx.lineTo(sp[2].x, sp[2].y);
        ctx.lineTo(sp[3].x, sp[3].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (idx < rotQuads.length - 1) {
            ctx.save();
            ctx.strokeStyle = '#f8fafc';
            ctx.lineWidth = 0.9;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(sp[2].x, sp[2].y);
            ctx.lineTo(sp[3].x, sp[3].y);
            ctx.stroke();
            ctx.restore();
        }
    });
}

export function computeUnrolledSheetGridLayout(sheets, startX, tMinY, tMaxY, gapX = 0.10, gapY = 0.10) {
    const safeSheets = (sheets && sheets.length > 0)
        ? sheets
        : [{ sheetIndex: 0, widthM: 0.60, heightM: 0.90, bbox2D: [0, 0, 0.60, 0.90] }];
    const nSheets = safeSheets.length;
    const nCols = Math.max(1, Math.ceil(Math.sqrt(nSheets)));
    const nRows = Math.ceil(nSheets / nCols);
    const maxSheetW = Math.max(...safeSheets.map(s => s.bbox2D[2] - s.bbox2D[0]), 0.60);
    const maxSheetH = Math.max(...safeSheets.map(s => s.bbox2D[3] - s.bbox2D[1]), 0.90);
    const totalGridH = nRows * maxSheetH + Math.max(0, nRows - 1) * gapY;
    const gridTopY = (tMinY + tMaxY) * 0.5 + totalGridH * 0.5;

    const sheetTransforms = safeSheets.map((sh, sIdx) => {
        const col = sIdx % nCols;
        const row = Math.floor(sIdx / nCols);
        const shW = sh.bbox2D[2] - sh.bbox2D[0];
        const shH = sh.bbox2D[3] - sh.bbox2D[1];
        const targetX0 = startX + col * (maxSheetW + gapX);
        const targetY0 = gridTopY - row * (maxSheetH + gapY) - shH;
        return {
            sheetIndex: sh.sheetIndex ?? sIdx,
            dx: targetX0 - sh.bbox2D[0],
            dy: targetY0 - sh.bbox2D[1],
            minX: targetX0,
            minY: targetY0,
            maxX: targetX0 + shW,
            maxY: targetY0 + shH
        };
    });
    return { nCols, nRows, sheetTransforms };
}

const pieceMatCache = new Map();
function getPieceColorMat(hexStr) {
    if (!pieceMatCache.has(hexStr)) {
        pieceMatCache.set(hexStr, new THREE.MeshBasicMaterial({
            color: hexStr, transparent: true, opacity: 0.88, side: THREE.DoubleSide
        }));
    }
    return pieceMatCache.get(hexStr);
}

function buildTubeCellAndPieceMap(solid) {
    const quads = (solid && solid.quads) ? solid.quads : [];
    const vertices = (solid && solid.vertices) ? solid.vertices : [];
    const quadToCellKey = new Array(quads.length).fill(null);
    const quadToPiece = new Array(quads.length).fill(null);
    const piecesList = [];

    const activeG = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    if (activeG && activeG.edges && activeG.edges.length > 0 && solid && solid.barQuadGrids && solid.barQuadGrids.length > 0) {
        const { unrolledJson } = CORE.buildUnrolledPatterns(activeG, solid, {
            name: 'tube_pieces',
            outerRadiusM: appState.tubeState.radius,
            nSides: appState.tubeState.nSides,
            longitudinalSubdivLevels: appState.tubeState.longitudinalSubdivLevels,
            selectedCells: 'all',
            voxelSize: appState.VOXEL_SIZE,
            gridOrigin: appState.GRID_ORIGIN
        });
        const bars = (unrolledJson && unrolledJson.bars) ? unrolledJson.bars : [];
        for (const bar of bars) {
            const pcs = Array.isArray(bar.pieces) ? bar.pieces : [];
            for (const p of pcs) {
                p.cellKey = bar.cellKey;
                piecesList.push(p);
                const q3d = Array.isArray(p.quadIndices3D) ? p.quadIndices3D : [];
                for (const qi of q3d) {
                    if (qi >= 0 && qi < quads.length) {
                        quadToPiece[qi] = p;
                        quadToCellKey[qi] = bar.cellKey;
                    }
                }
            }
        }
    }

    // Fallback for any unmapped quads (e.g. after Catmull-Clark or Ring subdivision)
    const vs = Math.max(1e-4, Number(appState.VOXEL_SIZE) || 1.0);
    const ox = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.x : 0;
    const oy = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.y : 0;
    const oz = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.z : 0;
    for (let qi = 0; qi < quads.length; qi++) {
        if (!quadToCellKey[qi]) {
            const q = quads[qi];
            const v0 = vertices[q[0]], v1 = vertices[q[1]], v2 = vertices[q[2]], v3 = vertices[q[3]];
            if (v0 && v1 && v2 && v3) {
                const cx = (v0.x + v1.x + v2.x + v3.x) * 0.25;
                const cy = (v0.y + v1.y + v2.y + v3.y) * 0.25;
                const cz = (v0.z + v1.z + v2.z + v3.z) * 0.25;
                quadToCellKey[qi] = `${Math.floor((cx - ox) / vs)},${Math.floor((cy - oy) / vs)},${Math.floor((cz - oz) / vs)}`;
            }
        }
    }

    appState.tubeQuadToCellKey = quadToCellKey;
    appState.tubeQuadToPiece = quadToPiece;
    return { quadToPiece, piecesList };
}

export function renderUnrolledStrips3D() {
    clearGroup(viewport.unroll3DGroup);
    appState.unrollGroundLabels3D = [];
    const { faceLoopState, lastSolidData, tubeState, currentTilePreset, arcticOn } = appState;
    if (!faceLoopState.showUnrolled3D || !lastSolidData || !lastSolidData.vertices || lastSolidData.vertices.length === 0) {
        viewport.unroll3DGroup.visible = false;
        return;
    }

    let tMinX = Infinity, tMaxX = -Infinity, tMinY = Infinity, tMaxY = -Infinity;
    for (const v of lastSolidData.vertices) {
        if (v.x < tMinX) tMinX = v.x; if (v.x > tMaxX) tMaxX = v.x;
        if (v.y < tMinY) tMinY = v.y; if (v.y > tMaxY) tMaxY = v.y;
    }
    if (!Number.isFinite(tMaxX)) { tMinX = -0.5; tMaxX = 0.5; tMinY = -0.5; tMaxY = 0.5; }
    const startX = tMaxX + 0.45;
    const zPlane = 0.006;

    const activeUnrollGraph = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    if (activeUnrollGraph) {
        const { unrolledJson } = CORE.buildUnrolledPatterns(activeUnrollGraph, lastSolidData, {
            name: `unroll3d_${currentTilePreset}`,
            outerRadiusM: tubeState.radius,
            nSides: tubeState.nSides,
            longitudinalSubdivLevels: tubeState.longitudinalSubdivLevels,
            laserBedWidthM: 0.60,
            laserBedHeightM: 0.90,
            laserSheetGapM: 0.08,
            groupByCell: appState.unrollGroupByCell,
            selectedCells: appState.unrollSelectedCells,
            voxelSize: appState.VOXEL_SIZE,
            gridOrigin: appState.GRID_ORIGIN
        });
        faceLoopState.unrolledBedLayout = { unrolledJson, startX, tMinY, tMaxY, zPlane };
        const bars = (unrolledJson && unrolledJson.bars) ? unrolledJson.bars : [];
        const sheets = (unrolledJson && unrolledJson.sheets && unrolledJson.sheets.length > 0)
            ? unrolledJson.sheets : [{ sheetIndex: 0, widthM: 0.60, heightM: 0.90, bbox2D: [0, 0, 0.60, 0.90] }];
        if (bars.length > 0) {
            const { nCols, nRows, sheetTransforms } = computeUnrolledSheetGridLayout(sheets, startX, tMinY, tMaxY);

            faceLoopState.unrolledBedLayout.grid = { nCols, nRows, sheetTransforms };
            const mats = getUnrollStripMats();

            for (const bar of bars) {
                const qs = bar.quads2D || [];
                if (qs.length === 0) continue;
                const st = sheetTransforms[bar.sheetIndex || 0] || sheetTransforms[0];
                const pieces = (Array.isArray(bar.pieces) && bar.pieces.length > 0)
                    ? bar.pieces
                    : [{ quadRange: [0, qs.length], colorHex: null, label: `${bar.cellKey || '0,0,0'}-B${bar.edgeIndex}-0` }];

                for (const p of pieces) {
                    const [r0, r1] = p.quadRange || [0, qs.length];
                    const pos = [], idx = [], wire = [];
                    let cSumX = 0, cSumY = 0, cCnt = 0;
                    for (let qi = r0; qi < r1 && qi < qs.length; qi++) {
                        const q = qs[qi];
                        const base = pos.length / 3;
                        for (let k = 0; k < 4; k++) {
                            const px = q[k][0] + st.dx, py = q[k][1] + st.dy;
                            pos.push(px, py, zPlane);
                            cSumX += px; cSumY += py; cCnt++;
                        }
                        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
                        for (let k = 0; k < 4; k++) {
                            const a = q[k], b = q[(k + 1) % 4];
                            wire.push(a[0] + st.dx, a[1] + st.dy, zPlane + 0.001, b[0] + st.dx, b[1] + st.dy, zPlane + 0.001);
                        }
                    }
                    if (pos.length === 0) continue;
                    const sGeo = new THREE.BufferGeometry();
                    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
                    sGeo.setIndex(idx);
                    sGeo.computeVertexNormals();
                    const sMat = p.colorHex ? getPieceColorMat(p.colorHex) : mats[bar.edgeIndex % mats.length];
                    const sMesh = new THREE.Mesh(sGeo, arcticOn ? sharedMaterials.arctic : sMat);
                    sMesh.userData.baseMaterial = sMat;
                    const labelPos = (p.label && cCnt > 0) ? new THREE.Vector3(cSumX / cCnt, cSumY / cCnt, zPlane + 0.005) : null;
                    if (labelPos) {
                        const lblObj = {
                            pos: labelPos,
                            text: p.label,
                            color: p.colorHex || '#38bdf8',
                            cellKey: bar.cellKey
                        };
                        sMesh.userData.unrollPiece = lblObj;
                        appState.unrollGroundLabels3D.push(lblObj);
                    }
                    viewport.unroll3DGroup.add(sMesh);

                    const wGeo = new THREE.BufferGeometry();
                    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
                    viewport.unroll3DGroup.add(new THREE.LineSegments(wGeo, sharedMaterials.tubeWire));
                }
            }

            const bCoords = [];
            for (const st of sheetTransforms) {
                const { minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY } = st;
                bCoords.push(
                    bMinX, bMinY, zPlane - 0.002,  bMaxX, bMinY, zPlane - 0.002,
                    bMaxX, bMinY, zPlane - 0.002,  bMaxX, bMaxY, zPlane - 0.002,
                    bMaxX, bMaxY, zPlane - 0.002,  bMinX, bMaxY, zPlane - 0.002,
                    bMinX, bMaxY, zPlane - 0.002,  bMinX, bMinY, zPlane - 0.002
                );
            }
            const bGeo = new THREE.BufferGeometry();
            bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bCoords), 3));
            viewport.unroll3DGroup.add(new THREE.LineSegments(bGeo, sharedMaterials.bedBorder));
            viewport.unroll3DGroup.visible = true;
            return;
        }
    }
    viewport.unroll3DGroup.visible = false;
}

export function renderTubularMesh(solid) {
    clearGroup(viewport.tubeGroup);
    appState.unrollTubeLabels3D = [];
    if (!solid || !solid.vertices || solid.vertices.length === 0) return;
    const { tubeState, faceLoopState, arcticOn, wireframeOn } = appState;
    const { vertices, quads, triangles } = solid;
    const totalTris = quads.length * 2 + triangles.length;
    const posArr = new Float32Array(totalTris * 9);
    const colArr = new Float32Array(totalTris * 9);

    const solidIvory = new THREE.Color(0xe2e8f0);
    const triSlate = new THREE.Color(0x94a3b8);
    const heatEmerald = new THREE.Color(0x10b981);
    const heatAmber = new THREE.Color(0xf59e0b);
    const heatCrimson = new THREE.Color(0xf43f5e);
    const tmpC = new THREE.Color();
    let ptr = 0;

    const pushTri = (i0, i1, i2, c) => {
        const v0 = vertices[i0], v1 = vertices[i1], v2 = vertices[i2];
        posArr[ptr]     = v0.x; posArr[ptr + 1] = v0.y; posArr[ptr + 2] = v0.z;
        posArr[ptr + 3] = v1.x; posArr[ptr + 4] = v1.y; posArr[ptr + 5] = v1.z;
        posArr[ptr + 6] = v2.x; posArr[ptr + 7] = v2.y; posArr[ptr + 8] = v2.z;
        colArr[ptr]     = c.r;  colArr[ptr + 1] = c.g;  colArr[ptr + 2] = c.b;
        colArr[ptr + 3] = c.r;  colArr[ptr + 4] = c.g;  colArr[ptr + 5] = c.b;
        colArr[ptr + 6] = c.r;  colArr[ptr + 7] = c.g;  colArr[ptr + 8] = c.b;
        ptr += 9;
    };

    const { quadToPiece, piecesList } = buildTubeCellAndPieceMap(solid);
    const mode = tubeState.colorMode;
    for (let qi = 0; qi < quads.length; qi++) {
        const q = quads[qi];
        if (mode === 'heatmap') {
            const relErr = localQuadRelPlanarity(vertices, q);
            if (relErr <= 0.005) tmpC.copy(heatEmerald).lerp(heatAmber, Math.min(1, relErr / 0.005));
            else tmpC.copy(heatAmber).lerp(heatCrimson, Math.min(1, (relErr - 0.005) / 0.02));
        } else if (mode === 'unroll_pieces' && quadToPiece[qi]) {
            tmpC.set(quadToPiece[qi].colorHex);
        } else if ((mode === 'longitudinal' || mode === 'ring') && faceLoopState.quadToLoopId && faceLoopState.quadToLoopId[qi] >= 0) {
            const lid = faceLoopState.quadToLoopId[qi];
            const lp = faceLoopState.loops[lid];
            tmpC.setHex(lp && lp.colorHex !== undefined ? lp.colorHex : UI_LOOP_PALETTE[lid % UI_LOOP_PALETTE.length]);
            tmpC.lerp(new THREE.Color(0xffffff), 0.22);
        } else {
            tmpC.copy(solidIvory);
        }
        pushTri(q[0], q[1], q[2], tmpC);
        pushTri(q[0], q[2], q[3], tmpC);
    }

    if (piecesList.length > 0) {
        for (const p of piecesList) {
            const q3d = Array.isArray(p.quadIndices3D) ? p.quadIndices3D : [];
            if (q3d.length === 0) continue;
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (const qi of q3d) {
                const q = quads[qi];
                if (!q) continue;
                for (let k = 0; k < 4; k++) {
                    const v = vertices[q[k]];
                    if (v) { sx += v.x; sy += v.y; sz += v.z; cnt++; }
                }
            }
            if (cnt > 0 && p.label) {
                appState.unrollTubeLabels3D.push({
                    pos: new THREE.Vector3(sx / cnt, sy / cnt, sz / cnt),
                    text: p.label,
                    color: p.colorHex,
                    cellKey: p.cellKey || p.label.split('-B')[0]
                });
            }
        }
    }
    for (let ti = 0; ti < triangles.length; ti++) {
        const t = triangles[ti];
        pushTri(t[0], t[1], t[2], mode === 'solid' ? solidIvory : triSlate);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, arcticOn ? sharedMaterials.arctic : sharedMaterials.tubeVertexColored);
    mesh.userData.isTubeSurface = true;
    mesh.userData.baseMaterial = sharedMaterials.tubeVertexColored;
    mesh.visible = !wireframeOn;
    viewport.tubeGroup.add(mesh);

    const wireGeo = buildQuadDominantWireframeGeometry(vertices, quads, triangles);
    viewport.tubeGroup.add(new THREE.LineSegments(wireGeo, sharedMaterials.tubeWire));

    // Viewport-only hollow wall-thickness & inner-bore preview
    const safeOuterR = Math.max(1e-4, Number(tubeState.radius) || 0.018);
    const clampedInnerR = Math.max(0, Math.min(Number(tubeState.innerRadiusM) || 0, Math.max(0, safeOuterR - 0.001)));
    const innerRatio = clampedInnerR > 1e-5 ? Math.min(0.96, clampedInnerR / safeOuterR) : 0;

    if (innerRatio > 0.01) {
        const boreLines = [];
        for (const ms of (Array.isArray(solid.barMidRingSpecs) ? solid.barMidRingSpecs : [])) {
            const N = Math.max(6, ms.nSides || tubeState.nSides || 8);
            const rIn = ms.outerRadiusLocal * innerRatio;
            for (let k = 0; k < N; k++) {
                const a0 = (2 * Math.PI * k) / N, a1 = (2 * Math.PI * ((k + 1) % N)) / N;
                boreLines.push(
                    ms.midPt.x + ms.e1.x * (rIn * Math.cos(a0)) + ms.e2.x * (rIn * Math.sin(a0)),
                    ms.midPt.y + ms.e1.y * (rIn * Math.cos(a0)) + ms.e2.y * (rIn * Math.sin(a0)),
                    ms.midPt.z + ms.e1.z * (rIn * Math.cos(a0)) + ms.e2.z * (rIn * Math.sin(a0)),
                    ms.midPt.x + ms.e1.x * (rIn * Math.cos(a1)) + ms.e2.x * (rIn * Math.sin(a1)),
                    ms.midPt.y + ms.e1.y * (rIn * Math.cos(a1)) + ms.e2.y * (rIn * Math.sin(a1)),
                    ms.midPt.z + ms.e1.z * (rIn * Math.cos(a1)) + ms.e2.z * (rIn * Math.sin(a1))
                );
            }
        }

        const rimPos = [], rimCol = [], rimWire = [];
        const rimColor = new THREE.Color(0x94a3b8);
        const pushRimTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
            rimPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
            rimCol.push(rimColor.r, rimColor.g, rimColor.b, rimColor.r, rimColor.g, rimColor.b, rimColor.r, rimColor.g, rimColor.b);
        };

        for (const ls of (Array.isArray(solid.leafEndSpecs) ? solid.leafEndSpecs : [])) {
            const angs = ls.angles || [];
            const N = angs.length;
            if (N < 3) continue;
            const rOut = ls.outerRadiusLocal, rIn = rOut * innerRatio;
            const sleeveDepth = Math.min(ls.barLength * 0.35, rOut * 1.8);
            const outPts = [], inPts = [], slvPts = [];
            for (let k = 0; k < N; k++) {
                const ca = Math.cos(angs[k]), sa = Math.sin(angs[k]);
                const ix = ls.center.x + ls.e1.x * (rIn * ca) + ls.e2.x * (rIn * sa);
                const iy = ls.center.y + ls.e1.y * (rIn * ca) + ls.e2.y * (rIn * sa);
                const iz = ls.center.z + ls.e1.z * (rIn * ca) + ls.e2.z * (rIn * sa);
                outPts.push([
                    ls.center.x + ls.e1.x * (rOut * ca) + ls.e2.x * (rOut * sa),
                    ls.center.y + ls.e1.y * (rOut * ca) + ls.e2.y * (rOut * sa),
                    ls.center.z + ls.e1.z * (rOut * ca) + ls.e2.z * (rOut * sa)
                ]);
                inPts.push([ix, iy, iz]);
                slvPts.push([ix + ls.inwardDir.x * sleeveDepth, iy + ls.inwardDir.y * sleeveDepth, iz + ls.inwardDir.z * sleeveDepth]);
            }
            for (let k = 0; k < N; k++) {
                const k1 = (k + 1) % N;
                boreLines.push(inPts[k][0], inPts[k][1], inPts[k][2], inPts[k1][0], inPts[k1][1], inPts[k1][2]);
                if (!tubeState.capLeafEnds) {
                    const o0 = outPts[k], o1 = outPts[k1], i0 = inPts[k], i1 = inPts[k1], s0 = slvPts[k], s1 = slvPts[k1];
                    pushRimTri(o0[0], o0[1], o0[2], o1[0], o1[1], o1[2], i1[0], i1[1], i1[2]);
                    pushRimTri(o0[0], o0[1], o0[2], i1[0], i1[1], i1[2], i0[0], i0[1], i0[2]);
                    pushRimTri(i0[0], i0[1], i0[2], i1[0], i1[1], i1[2], s1[0], s1[1], s1[2]);
                    pushRimTri(i0[0], i0[1], i0[2], s1[0], s1[1], s1[2], s0[0], s0[1], s0[2]);
                    rimWire.push(i0[0], i0[1], i0[2], i1[0], i1[1], i1[2], o0[0], o0[1], o0[2], i0[0], i0[1], i0[2]);
                }
            }
        }
        if (rimPos.length > 0) {
            const rGeo = new THREE.BufferGeometry();
            rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
            rGeo.setAttribute('color', new THREE.Float32BufferAttribute(rimCol, 3));
            rGeo.computeVertexNormals();
            const rMesh = new THREE.Mesh(rGeo, arcticOn ? sharedMaterials.arctic : sharedMaterials.tubeVertexColored);
            rMesh.userData.isTubeSurface = true;
            rMesh.userData.baseMaterial = sharedMaterials.tubeVertexColored;
            viewport.tubeGroup.add(rMesh);
            if (rimWire.length > 0) {
                const rwGeo = new THREE.BufferGeometry();
                rwGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimWire, 3));
                viewport.tubeGroup.add(new THREE.LineSegments(rwGeo, sharedMaterials.tubeWire));
            }
        }
        if (boreLines.length > 0 && (wireframeOn || !tubeState.capLeafEnds)) {
            const bGeo = new THREE.BufferGeometry();
            bGeo.setAttribute('position', new THREE.Float32BufferAttribute(boreLines, 3));
            const bSegs = new THREE.LineSegments(bGeo, sharedMaterials.innerBoreWire);
            bSegs.userData.isInnerBorePreview = true;
            bSegs.renderOrder = 14;
            viewport.tubeGroup.add(bSegs);
        }
    }

    renderUnrolledStrips3D();
    applyOutlinerVisibility();
}

export function syncTubeWallRadiiUI() {
    const { tubeState } = appState;
    tubeState.radius = Math.max(0.040, Math.min(0.200, Number(tubeState.radius) || 0.060));
    const maxInner = Math.max(0, Math.round((tubeState.radius - 0.001) * 10000) / 10000);
    tubeState.innerRadiusM = Math.max(0, Math.min(Number(tubeState.innerRadiusM) || 0, maxInner));

    const rEl = $('rng-tube-radius'), irEl = $('rng-tube-inner-radius');
    const fmtM = (val) => `${Number(val).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}m`;
    if (rEl && Math.abs(parseFloat(rEl.value) - tubeState.radius) > 1e-6) rEl.value = String(tubeState.radius);
    setTxt('val-tube-radius', fmtM(tubeState.radius));
    if (irEl) {
        irEl.max = String(Math.max(0.0005, maxInner).toFixed(4));
        if (Math.abs(parseFloat(irEl.value) - tubeState.innerRadiusM) > 1e-6) irEl.value = String(tubeState.innerRadiusM);
    }
    setTxt('val-tube-inner-radius', fmtM(tubeState.innerRadiusM));

    const roMM = (tubeState.radius * 1000).toFixed(1);
    const riMM = (tubeState.innerRadiusM * 1000).toFixed(1);
    const tMM = Math.max(0, (tubeState.radius - tubeState.innerRadiusM) * 1000).toFixed(1);
    const statusEl = $('tube-status-badge');
    if (statusEl) {
        const secKind = tubeState.innerRadiusM > 1e-5 ? `t = ${tMM} mm (Ro ${roMM} · Ri ${riMM} mm)` : `Solid R = ${roMM} mm (t = ${roMM} mm)`;
        const clampTxt = tubeState.miterClamp !== false ? 'Miter Clamp: ON' : 'Uniform R (No Clamp)';
        statusEl.innerHTML = `<span>${secKind}</span><span class="${tubeState.miterClamp !== false ? 'text-gray-400' : 'text-amber-300'}">${clampTxt}</span>`;
    }
}

export function updateSolidTubeReadout(solid) {
    syncTubeWallRadiiUI();
    if (!solid) return;
    const v = solid.verification || { isWatertight: false, isValid: false, boundaryEdges: 0, nonManifoldEdges: 0, genus: 0 };
    const totalFaces = solid.quads.length + solid.triangles.length;
    const quadPct = totalFaces > 0 ? Math.round((100 * solid.quads.length) / totalFaces) : 0;
    if (!solid.planarity) solid.planarity = CORE.computeMeshPlanarityStats(solid.vertices, solid.quads);
    const pqErrMM = ((solid.planarity.maxQuadPlanarityErrorM || 0) * 1000).toFixed(3);
    const tMM = Math.max(0, (appState.tubeState.radius - appState.tubeState.innerRadiusM) * 1000).toFixed(1);

    const badge = $('tube-manifold-badge');
    if (badge) {
        badge.textContent = v.isWatertight
            ? `100% Watertight · ${solid.triangles.length === 0 ? 'Pure Quad' : `${quadPct}%Q`} · PQ ${pqErrMM}mm ✓`
            : (v.isValid ? `Manifold (${v.boundaryEdges} bnd)` : `Non-Manifold (${v.nonManifoldEdges})`);
        badge.className = `text-[9px] font-mono ${v.isWatertight ? 'text-emerald-400' : (v.isValid ? 'text-amber-400' : 'text-rose-400')}`;
    }
    setTxt('tube-readout', `V: ${solid.vertices.length} · Quads: ${solid.quads.length} (${quadPct}%) · t=${tMM}mm · PQ≤${pqErrMM}mm · Bnd: ${v.boundaryEdges} · g=${v.genus}`);
}

export function solidifyActiveGraph() {
    syncTubeWallRadiiUI();
    if (appState.fdmState.triggerOnHost && !appState.lastFDMResult && actions.runFDMOnActiveGraph) {
        actions.runFDMOnActiveGraph({ skipAutoSolidify: true, keepCamera: true });
    }
    const src = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    if (!src || !src.edges || src.edges.length === 0) return null;

    appState.faceLoopState.quadInheritedColors = null;
    appState.faceLoopState.quadParentLoopIds = null;

    const { tubeState } = appState;
    appState.lastSolidData = CORE.solidifyGraph(src.vertices, src.edges, {
        nSides: tubeState.nSides,
        radius: tubeState.radius,
        endOffset: tubeState.endOffset,
        longitudinalSubdivLevels: tubeState.longitudinalSubdivLevels,
        pqOptimization: tubeState.pqOptimization,
        stitchAtBisectors: tubeState.stitchAtBisectors,
        miterClamp: tubeState.miterClamp !== false,
        capLeafEnds: tubeState.capLeafEnds
    });

    walkAndRefreshFaceLoops(appState.lastSolidData);
    if (appState.activeTabId !== 'tab-fea') appState.lastFEAResult = null;
    renderTubularMesh(appState.lastSolidData);
    updateSolidTubeReadout(appState.lastSolidData);
    updateUnrollCellPickerUI();
    recomputeModelBox();
    return appState.lastSolidData;
}

export function resetPQTubeToDefault() {
    Object.assign(appState.tubeState, TUBE_DEFAULTS);
    appState.faceLoopState.showUnrolled3D = false;
    const { tubeState } = appState;

    const setVal = (id, v) => { const el = $(id); if (el) el.value = String(v); };
    const setChk = (id, c) => { const el = $(id); if (el) el.checked = !!c; };

    setVal('rng-tube-radius', tubeState.radius); setTxt('val-tube-radius', `${tubeState.radius}m`);
    setVal('rng-tube-inner-radius', tubeState.innerRadiusM); setTxt('val-tube-inner-radius', `${tubeState.innerRadiusM}m`);
    setVal('rng-tube-sides', tubeState.nSides); setTxt('val-tube-sides', String(tubeState.nSides));
    setVal('rng-tube-offset', tubeState.endOffset); setTxt('val-tube-offset', `${tubeState.endOffset}m`);
    setVal('rng-tube-subdiv', tubeState.longitudinalSubdivLevels); setTxt('val-tube-subdiv', String(tubeState.longitudinalSubdivLevels));

    setChk('chk-tube-bisector', tubeState.stitchAtBisectors);
    setChk('chk-tube-miter-clamp', tubeState.miterClamp);
    setChk('chk-tube-pq', tubeState.pqOptimization);
    setChk('chk-tube-cap-leaves', tubeState.capLeafEnds);
    setChk('chk-tube-show', tubeState.show);

    $$('.tube-color-btn').forEach(b => b.classList.toggle('seg-on', b.dataset.tubeColor === tubeState.colorMode));
    setTxt('unroll-3d-state', 'OFF');
    const btnUnroll = $('btn-toggle-unroll-3d');
    if (btnUnroll) btnUnroll.classList.remove('on');
    clearGroup(viewport.unroll3DGroup);
    viewport.unroll3DGroup.visible = false;

    syncTubeWallRadiiUI();
    appState.unrollGroupByCell = false;
    appState.unrollSelectedCells = 'all';
    solidifyActiveGraph({ keepCamera: true });
    updateUnrollCellPickerUI();
    highlightSelectedCells3D();
    applyOutlinerVisibility();
}

export function resetPQMeshToGraph() {
    appState.lastSolidData = null;
    if (appState.activeTabId !== 'tab-fea') appState.lastFEAResult = null;
    appState.faceLoopState.loops = [];
    appState.faceLoopState.quadToLoopId = [];
    appState.faceLoopState.showUnrolled3D = false;
    clearGroup(viewport.tubeGroup);
    clearGroup(viewport.unroll3DGroup);
    viewport.unroll3DGroup.visible = false;

    setTxt('unroll-3d-state', 'OFF');
    const btnEl = $('btn-toggle-unroll-3d');
    if (btnEl) btnEl.classList.remove('on');
    const badge = $('tube-manifold-badge');
    if (badge) { badge.textContent = 'Graph Only'; badge.className = 'text-[9px] font-mono text-gray-400'; }
    setTxt('tube-loop-count-badge', '0 loops');
    const gSrc = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    setTxt('tube-readout', gSrc ? `Centerline Graph: ${gSrc.vertices.length}V · ${gSrc.edges.length}E (click Solidify to build PQ tubes)` : 'V: 0 · Quads: 0 · Tris: 0 · Manifold: —');
    drawUnrolledLoopCanvas();
    if (appState.fdmState.triggerOnHost && appState.lastFDMResult && actions.renderFDMNetwork) {
        actions.renderFDMNetwork(appState.lastFDMResult);
    } else if (actions.renderHostNetworkInFdmGroup) {
        actions.renderHostNetworkInFdmGroup();
    }
    updateUnrollCellPickerUI();
    highlightSelectedCells3D();
    applyOutlinerVisibility();
    recomputeModelBox();
}

function runSubdivMutation(mutatorFn) {
    if (!appState.lastSolidData || !appState.lastSolidData.vertices || appState.lastSolidData.vertices.length === 0) {
        solidifyActiveGraph({ keepCamera: true });
    }
    if (!appState.lastSolidData) return null;
    const prevLeafSpecs = appState.lastSolidData.leafEndSpecs;
    const prevMidSpecs = appState.lastSolidData.barMidRingSpecs;
    appState.lastSolidData = mutatorFn(appState.lastSolidData);
    if (prevLeafSpecs && !appState.lastSolidData.leafEndSpecs) appState.lastSolidData.leafEndSpecs = prevLeafSpecs;
    if (prevMidSpecs && !appState.lastSolidData.barMidRingSpecs) appState.lastSolidData.barMidRingSpecs = prevMidSpecs;
    walkAndRefreshFaceLoops(appState.lastSolidData);
    if (appState.activeTabId !== 'tab-fea') appState.lastFEAResult = null;
    renderTubularMesh(appState.lastSolidData);
    updateSolidTubeReadout(appState.lastSolidData);
    updateUnrollCellPickerUI();
    recomputeModelBox();
    return appState.lastSolidData;
}

export const applyLongitudinalSubdivPQFromUI = () => runSubdivMutation(s => CORE.applyLongitudinalOnlySubdivisionToPQStrips(s, 1, true));
export const applyCatmullClarkSubdivPQFromUI = () => runSubdivMutation(s => CORE.applyCatmullClarkToPQStrips(s, 1, true));
export const applyRingSubdivPQFromUI = () => runSubdivMutation(s => CORE.applyRingOnlySubdivisionToPQStrips(s, 1, true));
export function applyOnlyPQOptimizationFromUI() {
    if (!appState.lastSolidData || !appState.lastSolidData.vertices || appState.lastSolidData.vertices.length === 0) {
        solidifyActiveGraph({ keepCamera: true });
    }
    if (!appState.lastSolidData) return null;
    CORE.optimizeFaceLoopsToPQ(appState.lastSolidData, 96, 0.65, { targetErrorM: 1e-6, maxQuadPlanarityErrorM: 0.0005 });
    walkAndRefreshFaceLoops(appState.lastSolidData);
    if (appState.activeTabId !== 'tab-fea') appState.lastFEAResult = null;
    renderTubularMesh(appState.lastSolidData);
    updateSolidTubeReadout(appState.lastSolidData);
    updateUnrollCellPickerUI();
    recomputeModelBox();
    return appState.lastSolidData;
}

export function setTubeColorMode(mode) {
    appState.tubeState.colorMode = mode;
    $$('.tube-color-btn').forEach(b => b.classList.toggle('seg-on', b.dataset.tubeColor === mode));
    if (appState.lastSolidData) {
        walkAndRefreshFaceLoops(appState.lastSolidData);
        renderTubularMesh(appState.lastSolidData);
    }
}

export function toggleUnroll3DFromUI(forceState = undefined) {
    if (!appState.lastSolidData || !appState.lastSolidData.vertices || appState.lastSolidData.vertices.length === 0) {
        solidifyActiveGraph({ keepCamera: true });
    }
    appState.faceLoopState.showUnrolled3D = forceState !== undefined ? !!forceState : !appState.faceLoopState.showUnrolled3D;
    setTxt('unroll-3d-state', appState.faceLoopState.showUnrolled3D ? 'ON' : 'OFF');
    const btnEl = $('btn-toggle-unroll-3d');
    if (btnEl) btnEl.classList.toggle('on', appState.faceLoopState.showUnrolled3D);
    renderUnrolledStrips3D();
    applyOutlinerVisibility();
    recomputeModelBox();
    return appState.faceLoopState.showUnrolled3D;
}

export function updateUnrollCellPickerUI() {
    const selEl = $('sel-unroll-cells');
    const badgeEl = $('unroll-cell-count-badge');
    const statusEl = $('unroll-cell-status');
    const chkEl = $('chk-unroll-group-cell');
    if (chkEl) chkEl.checked = !!appState.unrollGroupByCell;
    if (!selEl) return;

    const activeG = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    if (!activeG || !activeG.edges || activeG.edges.length === 0) {
        selEl.innerHTML = '<option value="all" selected>No bars (0 cells)</option>';
        if (badgeEl) badgeEl.textContent = '0 cells';
        if (statusEl) statusEl.textContent = 'No bars';
        return;
    }

    const vs = Math.max(1e-4, Number(appState.VOXEL_SIZE) || 1.0);
    const ox = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.x : 0;
    const oy = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.y : 0;
    const oz = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.z : 0;

    const cellMap = new Map();
    for (let e = 0; e < activeG.edges.length; e++) {
        const [u, v] = activeG.edges[e];
        if (!activeG.vertices[u] || !activeG.vertices[v]) continue;
        const pu = CORE.toArr3 ? CORE.toArr3(activeG.vertices[u]) : [activeG.vertices[u].x, activeG.vertices[u].y, activeG.vertices[u].z];
        const pv = CORE.toArr3 ? CORE.toArr3(activeG.vertices[v]) : [activeG.vertices[v].x, activeG.vertices[v].y, activeG.vertices[v].z];
        const mx = (pu[0] + pv[0]) * 0.5;
        const my = (pu[1] + pv[1]) * 0.5;
        const mz = (pu[2] + pv[2]) * 0.5;
        const ci = Math.floor((mx - ox) / vs);
        const cj = Math.floor((my - oy) / vs);
        const ck = Math.floor((mz - oz) / vs);
        const key = `${ci},${cj},${ck}`;
        cellMap.set(key, (cellMap.get(key) || 0) + 1);
    }

    const sortedKeys = Array.from(cellMap.keys()).sort((a, b) => {
        const [ai, aj, ak] = a.split(',').map(Number);
        const [bi, bj, bk] = b.split(',').map(Number);
        if (ak !== bk) return ak - bk;
        if (aj !== bj) return aj - bj;
        return ai - bi;
    });

    if (badgeEl) badgeEl.textContent = `${sortedKeys.length} cell${sortedKeys.length === 1 ? '' : 's'}`;

    const prevSel = appState.unrollSelectedCells;
    const isAll = prevSel === 'all' || (Array.isArray(prevSel) && prevSel.includes('all'));
    const selSet = new Set(Array.isArray(prevSel) ? prevSel : (prevSel && prevSel !== 'all' ? [prevSel] : []));

    let html = `<option value="all" ${isAll ? 'selected' : ''}>All Cells (${activeG.edges.length} bars)</option>`;
    for (const k of sortedKeys) {
        const isSelected = !isAll && selSet.has(k);
        html += `<option value="${k}" ${isSelected ? 'selected' : ''}>cell ${k} (${cellMap.get(k)} bar${cellMap.get(k) === 1 ? '' : 's'})</option>`;
    }
    selEl.innerHTML = html;

    if (statusEl) {
        if (isAll) {
            statusEl.textContent = `All ${sortedKeys.length} cells selected`;
        } else if (selSet.size === 0) {
            statusEl.textContent = 'None selected (0 bars)';
        } else {
            statusEl.textContent = `${selSet.size} of ${sortedKeys.length} cells selected`;
        }
    }
}

let cellHighlightEdgeMat = null;
let cellHighlightFillMat = null;
// Claude 11/27: laser sheet size from the PQ panel (null = old free layout)
export function readLaserSheetOptions() {
    const sel = $('sel-laser-sheet'); if (!sel || sel.value === 'free') return null;
    const num = (id, d) => { const e = $(id); const v = e ? parseFloat(e.value) : NaN; return Number.isFinite(v) ? v : d; };
    let w, h; if (sel.value === 'custom') { w = num('num-laser-sw', 600); h = num('num-laser-sh', 400); } else { [w, h] = sel.value.split('x').map(Number); }
    const tb = $('chk-laser-tabs'); // Claude 11/29: tape tabs ride along with the sheet options (Laser .SVG / .3DM / Module View)
    const tabs = (tb && tb.checked) ? { len: num('num-tab-len', 20), gap: num('num-tab-gap', 15), depth: num('num-tab-depth', 8) } : null;
    const text = { name: num('num-txt-name', 4.5), seam: num('num-txt-seam', 4), cap: num('num-txt-cap', 3) }; // Claude 11/30
    return { w, h, margin: num('num-laser-margin', 10), gap: num('num-laser-gap', 5), tabs, text };
}

export function highlightSelectedCells3D() {
    if (!viewport.cellHighlightGroup) return;
    clearGroup(viewport.cellHighlightGroup);
    appState.selectedCellBoxLabels3D = [];

    const sel = appState.unrollSelectedCells;
    if (!Array.isArray(sel) || sel.length === 0) {
        viewport.cellHighlightGroup.visible = false;
        return;
    }

    const vs = Math.max(1e-4, Number(appState.VOXEL_SIZE) || 1.0);
    const ox = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.x : 0;
    const oy = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.y : 0;
    const oz = appState.GRID_ORIGIN ? appState.GRID_ORIGIN.z : 0;

    if (!cellHighlightEdgeMat) {
        cellHighlightEdgeMat = new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.95 });
        cellHighlightEdgeMat.userData = { shared: true };
    }
    if (!cellHighlightFillMat) {
        cellHighlightFillMat = new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
        cellHighlightFillMat.userData = { shared: true };
    }

    const boxGeo = new THREE.BoxGeometry(vs, vs, vs);
    const edgesGeo = new THREE.EdgesGeometry(boxGeo);

    for (const cellKey of sel) {
        if (!cellKey || cellKey === 'all') continue;
        const parts = String(cellKey).split(',').map(Number);
        if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) continue;
        const [ci, cj, ck] = parts;
        const cx = ox + (ci + 0.5) * vs;
        const cy = oy + (cj + 0.5) * vs;
        const cz = oz + (ck + 0.5) * vs;

        const wire = new THREE.LineSegments(edgesGeo, cellHighlightEdgeMat);
        wire.position.set(cx, cy, cz);
        viewport.cellHighlightGroup.add(wire);

        const fill = new THREE.Mesh(boxGeo, cellHighlightFillMat);
        fill.position.set(cx, cy, cz);
        viewport.cellHighlightGroup.add(fill);

        appState.selectedCellBoxLabels3D.push({
            pos: new THREE.Vector3(cx, cy, oz + (ck + 1) * vs + 0.02),
            text: cellKey,
            color: '#f472b6'
        });
    }
    viewport.cellHighlightGroup.visible = true;
}

export function selectUnrollCellByClick(cellKey, multiSelect = false) {
    if (!cellKey) return;
    if (multiSelect) {
        const cur = Array.isArray(appState.unrollSelectedCells) ? [...appState.unrollSelectedCells] : [];
        const idx = cur.indexOf(cellKey);
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(cellKey);
        appState.unrollSelectedCells = cur;
    } else {
        appState.unrollSelectedCells = [cellKey];
    }
    updateUnrollCellPickerUI();
    highlightSelectedCells3D();
    if (appState.faceLoopState.showUnrolled3D) renderUnrolledStrips3D();
}

export function ensurePqTabReady(opts = {}) {
    if (!appState.lastHostGraph && !appState.lastFDMResult && actions.refreshHostGraph) {
        actions.refreshHostGraph({ preserveFixed: true });
    }
    if (!appState.lastSolidData && appState.tubeState.show) {
        solidifyActiveGraph({ keepCamera: opts.keepCamera !== false });
    } else if (!appState.lastSolidData) {
        if (appState.fdmState.triggerOnHost && appState.lastFDMResult && actions.renderFDMNetwork) actions.renderFDMNetwork(appState.lastFDMResult);
        else if (actions.renderHostNetworkInFdmGroup) actions.renderHostNetworkInFdmGroup();
    }
    updateUnrollCellPickerUI();
    highlightSelectedCells3D();
}

export function initTab4PqMesh() {
    actions.syncTubeWallRadiiUI = syncTubeWallRadiiUI;
    actions.renderTubularMesh = renderTubularMesh;
    actions.solidifyActiveGraph = solidifyActiveGraph;
    actions.toggleUnroll3DFromUI = toggleUnroll3DFromUI;
    actions.drawUnrolledLoopCanvas = drawUnrolledLoopCanvas;
    actions.ensurePqTabReady = ensurePqTabReady;
    actions.updateUnrollCellPickerUI = updateUnrollCellPickerUI;
    actions.highlightSelectedCells3D = highlightSelectedCells3D;
    actions.selectUnrollCellByClick = selectUnrollCellByClick;

    syncTubeWallRadiiUI();
    const sched = (opts) => { if (actions.scheduleLiveFdmPqUpdate) actions.scheduleLiveFdmPqUpdate(opts); };

    bindSlider('rng-tube-radius', 'val-tube-radius', 'm', v => { appState.tubeState.radius = v; syncTubeWallRadiiUI(); sched({ solidify: true }); });
    bindSlider('rng-tube-inner-radius', 'val-tube-inner-radius', 'm', v => { appState.tubeState.innerRadiusM = v; syncTubeWallRadiiUI(); sched({ solidify: true }); });
    bindSlider('rng-tube-sides', 'val-tube-sides', '', v => { appState.tubeState.nSides = Math.round(v); sched({ solidify: true }); });
    bindSlider('rng-tube-offset', 'val-tube-offset', 'm', v => { appState.tubeState.endOffset = v; sched({ solidify: true }); });
    bindSlider('rng-tube-subdiv', 'val-tube-subdiv', '', v => { appState.tubeState.longitudinalSubdivLevels = Math.round(v); sched({ solidify: true }); });

    const bindChk = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => fn(el.checked)); };
    bindChk('chk-tube-bisector', c => { appState.tubeState.stitchAtBisectors = c; sched({ solidify: true }); });
    bindChk('chk-tube-miter-clamp', c => { appState.tubeState.miterClamp = c; syncTubeWallRadiiUI(); sched({ solidify: true }); });
    bindChk('chk-tube-pq', c => { appState.tubeState.pqOptimization = c; sched({ solidify: true }); });
    bindChk('chk-tube-cap-leaves', c => { appState.tubeState.capLeafEnds = c; sched({ solidify: true }); });
    bindChk('chk-tube-show', c => {
        appState.tubeState.show = c;
        appState.showQuadMeshes = c;
        appState.groupVis.meshes = c;
        const chkShowMeshes = $('chk-show-meshes');
        if (chkShowMeshes) chkShowMeshes.checked = c;
        if (c && !appState.lastSolidData) solidifyActiveGraph({ keepCamera: true });
        applyOutlinerVisibility();
        refreshOutliner();
    });

    const bindClick = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    bindClick('btn-solidify-tubes', () => solidifyActiveGraph({ keepCamera: true }));
    bindClick('btn-reset-pq-default', () => resetPQTubeToDefault());
    bindClick('btn-reset-pq-graph', () => resetPQMeshToGraph());
    bindClick('btn-long-subdiv-pq', () => applyLongitudinalSubdivPQFromUI());
    bindClick('btn-cc-subdiv-pq', () => applyCatmullClarkSubdivPQFromUI());
    bindClick('btn-ring-subdiv-pq', () => applyRingSubdivPQFromUI());
    bindClick('btn-only-pq-opt', () => applyOnlyPQOptimizationFromUI());
    bindClick('btn-toggle-unroll-3d', () => toggleUnroll3DFromUI());

    const chkGroupCell = $('chk-unroll-group-cell');
    if (chkGroupCell) {
        chkGroupCell.addEventListener('change', e => {
            appState.unrollGroupByCell = !!e.target.checked;
            if (appState.faceLoopState.showUnrolled3D) renderUnrolledStrips3D();
        });
    }

    const selCells = $('sel-unroll-cells');
    if (selCells) {
        selCells.addEventListener('change', () => {
            const selectedVals = Array.from(selCells.selectedOptions).map(o => o.value);
            const statusEl = $('unroll-cell-status');
            const totalCells = selCells.options.length - (selCells.options[0]?.value === 'all' ? 1 : 0);
            if (selectedVals.includes('all')) {
                for (let i = 0; i < selCells.options.length; i++) {
                    selCells.options[i].selected = selCells.options[i].value === 'all';
                }
                appState.unrollSelectedCells = 'all';
                if (statusEl) statusEl.textContent = `All ${totalCells} cells selected`;
            } else if (selectedVals.length === 0) {
                appState.unrollSelectedCells = [];
                if (statusEl) statusEl.textContent = 'None selected (0 bars)';
            } else {
                appState.unrollSelectedCells = selectedVals;
                if (statusEl) statusEl.textContent = `${selectedVals.length} of ${totalCells} cells selected`;
            }
            highlightSelectedCells3D();
            if (appState.faceLoopState.showUnrolled3D) renderUnrolledStrips3D();
        });
    }

    bindClick('btn-unroll-cell-all', () => {
        const selEl = $('sel-unroll-cells');
        if (!selEl) return;
        for (let i = 0; i < selEl.options.length; i++) {
            selEl.options[i].selected = selEl.options[i].value === 'all';
        }
        appState.unrollSelectedCells = 'all';
        const totalCells = selEl.options.length - (selEl.options[0]?.value === 'all' ? 1 : 0);
        const statusEl = $('unroll-cell-status');
        if (statusEl) statusEl.textContent = `All ${totalCells} cells selected`;
        highlightSelectedCells3D();
        if (appState.faceLoopState.showUnrolled3D) renderUnrolledStrips3D();
    });

    bindClick('btn-unroll-cell-clear', () => {
        const selEl = $('sel-unroll-cells');
        if (!selEl) return;
        for (let i = 0; i < selEl.options.length; i++) {
            selEl.options[i].selected = false;
        }
        appState.unrollSelectedCells = [];
        const statusEl = $('unroll-cell-status');
        if (statusEl) statusEl.textContent = 'None selected (0 bars)';
        highlightSelectedCells3D();
        if (appState.faceLoopState.showUnrolled3D) renderUnrolledStrips3D();
    });

    bindClick('btn-pq-export-laser-svg', async () => {
        const st = $('unroll-cell-status');
        const say = (t, col) => { if (st) { st.textContent = t; st.style.color = col || ''; } };
        try {
            if ((!appState.lastSolidData || appState.lastSolidData.vertices.length === 0) && actions.solidifyActiveGraph) actions.solidifyActiveGraph();
            const activeG = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
            if (!activeG || !appState.lastSolidData) { say('Laser: solidify first', '#f87171'); return; }
            // browser may hold an old cached core module -> load a fresh copy of the unroll code
            const UP = await import(`../../core/unroll_patterns.mjs?v=${Date.now()}`);
            const sel = appState.unrollSelectedCells;
            const cellPart = (sel && sel !== 'all' && Array.isArray(sel) && sel.length) ? `_cells_${sel.join('-')}` : '';
            const baseName = `TopoGen_FDM_${appState.currentTilePreset}${cellPart}_${Date.now()}`;
            const { unrolledJson } = UP.buildUnrolledPatterns(activeG, appState.lastSolidData, {
                name: baseName, outerRadiusM: appState.tubeState.radius, nSides: appState.tubeState.nSides,
                longitudinalSubdivLevels: appState.tubeState.longitudinalSubdivLevels, groupByCell: appState.unrollGroupByCell,
                selectedCells: appState.unrollSelectedCells, voxelSize: appState.VOXEL_SIZE, gridOrigin: appState.GRID_ORIGIN
            });
            const minEl = $('num-laser-min-fold'), lblEl = $('chk-laser-labels');
            const m = minEl ? parseFloat(minEl.value) : 5;
            const out = {};
            const svg = UP.buildUnrolledPatternsLaserSVG(unrolledJson, { minFoldDeg: Number.isFinite(m) ? m : 5, labels: lblEl ? lblEl.checked : true, sheet: readLaserSheetOptions(), out });
            downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseName}.laser.svg`);
            const cl = unrolledJson.closure || {};
            const cellTxt = cl.cells ? Object.entries(cl.cells).map(([k, c]) => c.closed ? `${k} closed ✓` : `${k} OPEN ${c.openEdges}`).join(' · ') : 'no check';
            console.log('[laser closure]', cl);
            const shTxt = out.sheets ? ` · ${out.sheets} sheets` : '';
            const ovTxt = (out.oversize && out.oversize.length) ? ` · ⚠ ${out.oversize.length} piece(s) bigger than sheet` : '';
            const tbTxt = out.tabs ? ` · ${out.tabs} tabs` : '';
            say(`Laser saved${shTxt}${tbTxt}${ovTxt} · ${(unrolledJson.endCaps || []).length} caps · ${cellTxt}`, ovTxt ? '#fbbf24' : (cl.closed ? '#4ade80' : '#fbbf24'));
        } catch (err) {
            console.error('Laser SVG failed', err);
            say(`Laser error: ${err && err.message ? err.message : err}`, '#f87171');
        }
    });

    // Claude 11/27: same packed laser layout as a Rhino .3dm (mm), layers CUT / SCORE / LABEL / SHEET, one group per module
    bindClick('btn-pq-export-laser-3dm', async () => {
        const st = $('unroll-cell-status');
        const say = (t, col) => { if (st) { st.textContent = t; st.style.color = col || ''; } };
        try {
            if ((!appState.lastSolidData || appState.lastSolidData.vertices.length === 0) && actions.solidifyActiveGraph) actions.solidifyActiveGraph();
            const activeG = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
            if (!activeG || !appState.lastSolidData) { say('Laser 3DM: solidify first', '#f87171'); return; }
            if (appState.rhinoReady) await appState.rhinoReady;
            const rhino = appState.rhino; if (!rhino) { say('Laser 3DM: rhino3dm not loaded', '#f87171'); return; }
            const UP = await import(`../../core/unroll_patterns.mjs?v=${Date.now()}`);
            const sel = appState.unrollSelectedCells;
            const cellPart = (sel && sel !== 'all' && Array.isArray(sel) && sel.length) ? `_cells_${sel.join('-')}` : '';
            const baseName = `TopoGen_FDM_${appState.currentTilePreset}${cellPart}_${Date.now()}`;
            const { unrolledJson } = UP.buildUnrolledPatterns(activeG, appState.lastSolidData, {
                name: baseName, outerRadiusM: appState.tubeState.radius, nSides: appState.tubeState.nSides,
                longitudinalSubdivLevels: appState.tubeState.longitudinalSubdivLevels, groupByCell: appState.unrollGroupByCell,
                selectedCells: appState.unrollSelectedCells, voxelSize: appState.VOXEL_SIZE, gridOrigin: appState.GRID_ORIGIN
            });
            const minEl = $('num-laser-min-fold'), lblEl = $('chk-laser-labels');
            const m = minEl ? parseFloat(minEl.value) : 5;
            const sheet = readLaserSheetOptions() || { w: 420, h: 297, margin: 10, gap: 5, tabs: ($('chk-laser-tabs') && $('chk-laser-tabs').checked) ? { len: 20, gap: 15, depth: 8 } : null, text: { name: 4.5, seam: 4, cap: 3 } };
            const geom = {}, out = {};
            UP.buildUnrolledPatternsLaserSVG(unrolledJson, { minFoldDeg: Number.isFinite(m) ? m : 5, labels: lblEl ? lblEl.checked : true, sheet, out, geom });
            const doc = new rhino.File3dm();
            try { doc.settings().modelUnitSystem = rhino.UnitSystem.Millimeters; } catch (e) { }
            const layer = (name, r, g, b) => { const idx = doc.layers().count; const L = new rhino.Layer(); L.name = name; L.color = { r, g, b, a: 255 }; doc.layers().add(L); L.delete(); return idx; };
            const LC = layer('CUT', 255, 0, 0), LS = layer('SCORE', 0, 0, 255), LN = layer('PIECE_NAME', 0, 0, 0), LSE = layer('SEAM_LABEL', 0, 160, 0), LH = layer('SHEET', 150, 150, 150);
            const hasTabs = (geom.tabCut || []).length > 0; const LTC = hasTabs ? layer('TAB_CUT', 255, 0, 255) : -1, LTF = hasTabs ? layer('TAB_FOLD', 0, 200, 255) : -1;
            const groupOf = new Map(); const OT = doc.objects();
            const grp = (cell) => { if (!groupOf.has(cell)) { const g = new rhino.Group(); g.name = `module ${cell}`; doc.groups().add(g); g.delete(); groupOf.set(cell, doc.groups().count - 1); } return groupOf.get(cell); };
            const add = (geo, li, cell, name) => { const a = new rhino.ObjectAttributes(); a.layerIndex = li; a.name = name || `module ${cell}`; try { a.addToGroup(grp(cell)); } catch (e) { } OT.add(geo, a); a.delete(); geo.delete(); };
            const P = (p) => [p[0], -p[1], 0];
            const poly = (pts) => { const pl = new rhino.Polyline(); pts.forEach(p => { const q = P(p); pl.add(q[0], q[1], q[2]); }); const c = pl.toPolylineCurve(); pl.delete(); return c; };
            for (const c of (geom.cut || [])) add(poly(c.pts), LC, c.cell, c.name);
            for (const c of (geom.score || [])) add(new rhino.LineCurve(P(c.pts[0]), P(c.pts[1])), LS, c.cell, c.name);
            for (const c of (geom.tabCut || [])) add(poly(c.pts), LTC, c.cell, `${c.name} tab`);
            for (const c of (geom.tabFold || [])) add(poly(c.pts), LTF, c.cell, `${c.name} tab fold`);
            // engrave text as single-stroke lines (not TextDots): piece names / cap labels -> PIECE_NAME, seam letters -> SEAM_LABEL
            for (const t of (geom.text || [])) { const r = (t.rot || 0) * Math.PI / 180, rc = Math.cos(r), rs = Math.sin(r); // Claude 11/29: rotated piece names (fit inside the piece)
                for (const ln of UP.strokeTextLines(t.s, t.p[0], t.p[1], t.size)) add(poly(r ? ln.map(([x, y]) => [t.p[0] + (x - t.p[0]) * rc - (y - t.p[1]) * rs, t.p[1] + (x - t.p[0]) * rs + (y - t.p[1]) * rc]) : ln), t.kind === 'seam' ? LSE : LN, t.cell, t.s); }
            for (const s of (geom.sheets || [])) {
                add(poly([[s.x, 0], [s.x + s.w, 0], [s.x + s.w, s.h], [s.x, s.h], [s.x, 0]]), LH, s.cell, `module ${s.cell} sheet ${s.index}/${s.count}`);
                const lab = `module ${s.cell} · sheet ${s.index}/${s.count}${s.oversize ? ' OVERSIZE' : ''}`;
                for (const ln of UP.strokeTextLines(lab, s.x + 4 + lab.length * 1.875, s.h - 4, 5)) add(poly(ln), LH, s.cell, lab);
            }
            const bytes = doc.toByteArray(); doc.delete();
            downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), `${baseName}.laser.3dm`);
            const ovTxt = (out.oversize && out.oversize.length) ? ` · ⚠ ${out.oversize.length} piece(s) bigger than sheet` : '';
            say(`Laser 3DM saved · ${out.sheets || 0} sheets · ${(geom.cut || []).length} cut curves${hasTabs ? ` · ${geom.tabCut.length} tabs (TAB_CUT/TAB_FOLD)` : ''} · layers CUT/SCORE/PIECE_NAME/SEAM_LABEL/SHEET${ovTxt}`, ovTxt ? '#fbbf24' : '#4ade80');
        } catch (err) {
            console.error('Laser 3DM failed', err);
            say(`Laser 3DM error: ${err && err.message ? err.message : err}`, '#f87171');
        }
    });

    bindClick('btn-pq-export-unrolled-svg', () => {
        if (actions.exportUnrolledSVGFromUI) {
            actions.exportUnrolledSVGFromUI();
        }
    });

    $$('.tube-color-btn').forEach(btn => btn.addEventListener('click', () => setTubeColorMode(btn.dataset.tubeColor)));

    const unrollCanvasEl = $('unroll-canvas');
    if (unrollCanvasEl) {
        unrollCanvasEl.addEventListener('click', () => {
            if (appState.faceLoopState.loops && appState.faceLoopState.loops.length > 0) {
                appState.faceLoopState.selectedLoopIdx = (appState.faceLoopState.selectedLoopIdx + 1) % appState.faceLoopState.loops.length;
                drawUnrolledLoopCanvas();
            }
        });
    }

    updateUnrollCellPickerUI();
}
