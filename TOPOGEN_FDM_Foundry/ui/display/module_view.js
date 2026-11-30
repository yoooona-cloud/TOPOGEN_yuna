// Claude 11/27 — Module View: pick one module (voxel cell) and see its strips + end caps assembled in 3D,
// optionally all modules exploded, plus that module's laser unroll (strips + caps) in a 2D panel.
import * as THREE from 'three';
import { viewport } from './viewport_scene.js';
import { appState, actions, downloadBlob } from '../state/workbench_state.js';
import { selectUnrollCellByClick, readLaserSheetOptions, updateUnrollCellPickerUI, highlightSelectedCells3D } from '../tabs/tab4_pq_mesh.js';
import { computeMoldGroups } from './mold_check.js?v=1128d';

const CAP_COL = { flat: '#f97316', L: '#facc15', P: '#ef4444', fan: '#d946ef' };
const CAP_NAME = { flat: 'flat', L: 'ㄱ 2-face', P: '3-face', fan: 'bent fan' };

let group = null, data = null, cells = [], cur = 0, on = false, tubeWasVisible = true;
let el = null;
let mold = null; // Claude 11/28: { colorOf: {cellKey: hex}, groupOf: {cellKey: name}, groups }
const MOLD_COLS = ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#818cf8', '#fb7185', '#34d399', '#f97316', '#c084fc', '#facc15'];

function cellCenter(key) {
    const vs = Math.max(1e-4, Number(appState.VOXEL_SIZE) || 1.0);
    const o = appState.GRID_ORIGIN || { x: 0, y: 0, z: 0 };
    const [i, j, k] = String(key).split(',').map(Number);
    return new THREE.Vector3(o.x + (i + 0.5) * vs, o.y + (j + 0.5) * vs, o.z + (k + 0.5) * vs);
}

function labelSprite(text, color) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(7,10,16,0.85)'; g.fillRect(0, 0, 128, 64);
    g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(3, 3, 122, 58);
    g.fillStyle = '#fff'; g.font = 'bold 40px Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 64, 34);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
    const vs = Math.max(1e-4, Number(appState.VOXEL_SIZE) || 1.0);
    sp.scale.set(vs * 0.22, vs * 0.11, 1); sp.renderOrder = 999;
    return sp;
}

async function compute() {
    if ((!appState.lastSolidData || !appState.lastSolidData.vertices || appState.lastSolidData.vertices.length === 0) && actions.solidifyActiveGraph) actions.solidifyActiveGraph();
    const activeG = actions.getActiveGraphWithAnchors ? actions.getActiveGraphWithAnchors() : null;
    if (!activeG || !appState.lastSolidData) throw new Error('Run PQ Mesh (solidify) first');
    const UP = await import(`../../core/unroll_patterns.mjs?v=${Date.now()}`);
    const { unrolledJson } = UP.buildUnrolledPatterns(activeG, appState.lastSolidData, {
        name: 'module_view', outerRadiusM: appState.tubeState.radius, nSides: appState.tubeState.nSides,
        longitudinalSubdivLevels: appState.tubeState.longitudinalSubdivLevels, selectedCells: 'all',
        voxelSize: appState.VOXEL_SIZE, gridOrigin: appState.GRID_ORIGIN
    });
    const byCell = new Map();
    for (const bar of (unrolledJson.bars || [])) { const k = bar.cellKey || 'all'; if (!byCell.has(k)) byCell.set(k, { bars: [], caps: [] }); byCell.get(k).bars.push(bar); }
    for (const cap of (unrolledJson.endCaps || [])) { const k = cap.cellKey || 'all'; if (byCell.has(k)) byCell.get(k).caps.push(cap); }
    data = { UP, activeG, byCell, closure: unrolledJson.closure || {} };
    cells = [...byCell.keys()].sort((a, b) => { const A = a.split(',').map(Number), B = b.split(',').map(Number); return (A[2] - B[2]) || (A[1] - B[1]) || (A[0] - B[0]); });
    if (cur >= cells.length) cur = 0;
}

function buildCell(key, offset, dim) {
    const V = appState.lastSolidData.vertices, Q = appState.lastSolidData.quads;
    const P = (i) => { const v = V[i]; return Array.isArray(v) ? new THREE.Vector3(v[0], v[1], v[2]) : new THREE.Vector3(v.x, v.y, v.z); };
    const { bars, caps } = data.byCell.get(key);
    const g = new THREE.Group(); g.position.copy(offset);
    const edgePos = [];
    for (const bar of bars) for (const p of (bar.pieces || [])) {
        const pos = [];
        for (const qi of (p.quadIndices3D || [])) { const q = Q[qi]; if (!q) continue;
            const a = P(q[0]), b = P(q[1]), c = P(q[2]), d = P(q[3]);
            pos.push(a, b, c, a, c, d);
            for (const [u, w] of [[a, b], [b, c], [c, d], [d, a]]) edgePos.push(u, w); }
        if (!pos.length) continue;
        const geo = new THREE.BufferGeometry().setFromPoints(pos); geo.computeVertexNormals();
        const mc = mold && mold.colorOf[key]; // exploded view: other modules coloured by their mold group
        g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: dim ? (mc || '#9ca3af') : (p.colorHex || '#60a5fa'), transparent: true, opacity: dim ? (mc ? 0.55 : 0.25) : 0.85, side: THREE.DoubleSide, depthWrite: !dim })));
    }
    if (edgePos.length) g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edgePos), new THREE.LineBasicMaterial({ color: '#111827', transparent: true, opacity: dim ? 0.2 : 0.6 })));
    const legend = [];
    caps.forEach((cap, n) => {
        const col = CAP_COL[cap.capKind] || '#f97316';
        if (cap.tris3D && cap.tris3D.length) {
            const pts = cap.tris3D.map(p => new THREE.Vector3(p[0], p[1], p[2]));
            const geo = new THREE.BufferGeometry().setFromPoints(pts); geo.computeVertexNormals();
            g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: dim ? 0.3 : 0.8, side: THREE.DoubleSide, depthWrite: !dim })));
        }
        if (cap.loop3D && cap.loop3D.length) {
            const L = cap.loop3D.map(p => new THREE.Vector3(p[0], p[1], p[2])); L.push(L[0].clone());
            g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(L), new THREE.LineBasicMaterial({ color: col })));
            if (!dim) { const ctr = new THREE.Vector3(); cap.loop3D.forEach(p => ctr.add(new THREE.Vector3(p[0], p[1], p[2]))); ctr.multiplyScalar(1 / cap.loop3D.length);
                const sp = labelSprite('C' + (n + 1), col); sp.position.copy(ctr); g.add(sp); }
        }
        legend.push({ n: n + 1, col, kind: CAP_NAME[cap.capKind] || cap.capKind, label: cap.label, bent: cap.nonPlanarMM });
    });
    return { g, legend };
}

function render() {
    if (!group) return;
    while (group.children.length) { const o = group.children.pop(); o.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) { if (x.material.map) x.material.map.dispose(); x.material.dispose(); } }); }
    if (!on || !data || !cells.length) { group.visible = false; return; }
    group.visible = true;
    const key = cells[cur];
    const explode = Number(el('explode').value) || 0;
    const showAll = el('all').checked;
    const centre = new THREE.Vector3(); cells.forEach(k => centre.add(cellCenter(k))); centre.multiplyScalar(1 / cells.length);
    let legend = [];
    for (const k of (showAll ? cells : [key])) {
        const off = showAll ? cellCenter(k).sub(centre).multiplyScalar(explode) : new THREE.Vector3();
        const { g, legend: lg } = buildCell(k, off, showAll && k !== key);
        group.add(g);
        if (k === key) legend = lg;
    }
    renderLegend(key, legend);
}

function renderLegend(key, legend) {
    const cl = data.closure && data.closure.cells ? data.closure.cells[key] : null;
    const closed = cl ? (cl.closed ? '<span style="color:#4ade80">closed ✓</span>' : `<span style="color:#fbbf24">OPEN ${cl.openEdges}</span>`) : '';
    el('cell').textContent = `module ${key}  (${cur + 1}/${cells.length})${mold && mold.groupOf[key] ? ` · mold ${mold.groupOf[key]}` : ''}`;
    el('legend').innerHTML = `${closed} · ${legend.length} caps<br>` + legend.map(c =>
        `<span style="color:${c.col}">■ C${c.n}</span> ${c.kind}${c.bent ? ` (${c.bent}mm)` : ''} <span style="color:#9ca3af">${c.label.replace(/^CAP\s*/, '')}</span>`).join('<br>');
}

function show2D() {
    const key = cells[cur]; if (!key) return;
    const { unrolledJson } = data.UP.buildUnrolledPatterns(data.activeG, appState.lastSolidData, {
        name: `module_${key}`, outerRadiusM: appState.tubeState.radius, nSides: appState.tubeState.nSides,
        longitudinalSubdivLevels: appState.tubeState.longitudinalSubdivLevels, selectedCells: [key],
        voxelSize: appState.VOXEL_SIZE, gridOrigin: appState.GRID_ORIGIN
    });
    const minEl = document.getElementById('num-laser-min-fold'); const m = minEl ? parseFloat(minEl.value) : 5;
    const svg = data.UP.buildUnrolledPatternsLaserSVG(unrolledJson, { minFoldDeg: Number.isFinite(m) ? m : 5, labels: true, sheet: readLaserSheetOptions() });
    let box = document.getElementById('mv-2d');
    if (!box) {
        box = document.createElement('div'); box.id = 'mv-2d';
        box.style.cssText = 'position:fixed;right:12px;bottom:12px;width:min(46vw,640px);height:min(60vh,560px);background:#fff;border:2px solid #f472b6;border-radius:6px;z-index:9999;display:flex;flex-direction:column;font:11px Consolas,monospace;resize:both;overflow:hidden';
        box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:#111827;color:#f9fafb"><span id="mv-2d-title"></span><span><button id="mv-2d-zin" style="padding:0 6px">+</button> <button id="mv-2d-zout" style="padding:0 6px">−</button> <button id="mv-2d-close" style="padding:0 6px">✕</button></span></div><div id="mv-2d-body" style="flex:1;overflow:auto"></div>';
        document.body.appendChild(box);
        box.querySelector('#mv-2d-close').onclick = () => box.remove();
        const zoom = f => { const s = box.querySelector('#mv-2d-body svg'); if (s) { const w = (parseFloat(s.style.width) || 100) * f; s.style.width = w + '%'; } };
        box.querySelector('#mv-2d-zin').onclick = () => zoom(1.4);
        box.querySelector('#mv-2d-zout').onclick = () => zoom(1 / 1.4);
    }
    box.querySelector('#mv-2d-title').textContent = `module ${key} · strips + caps (laser: red cut, blue fold)`;
    const body = box.querySelector('#mv-2d-body'); body.innerHTML = svg;
    const s = body.querySelector('svg'); if (s) { s.removeAttribute('height'); s.style.width = '100%'; s.style.height = 'auto';
        s.querySelectorAll('line,path,polygon,polyline,rect,circle').forEach(e => { e.setAttribute('vector-effect', 'non-scaling-stroke'); e.style.strokeWidth = '1px'; }); }
}

async function refresh(status) {
    try { await compute(); render(); if (document.getElementById('mv-2d')) show2D(); status && status(`${cells.length} modules`); }
    catch (e) { status && status('Module view: ' + e.message); console.error(e); }
}

// surface points of one module (vertices of its strip quads), relative to the cell centre
function cellSurfacePoints(key) {
    const V = appState.lastSolidData.vertices, Q = appState.lastSolidData.quads;
    const c = cellCenter(key), seen = new Set(), pts = [];
    for (const bar of data.byCell.get(key).bars) for (const p of (bar.pieces || [])) for (const qi of (p.quadIndices3D || [])) {
        const q = Q[qi]; if (!q) continue;
        for (const vi of q) { if (seen.has(vi)) continue; seen.add(vi); const v = V[vi];
            const x = Array.isArray(v) ? v : [v.x, v.y, v.z]; pts.push([x[0] - c.x, x[1] - c.y, x[2] - c.z]); }
    }
    return pts;
}

async function moldCheck(status) {
    const out = el('mold-out');
    try {
        await compute();
        const tolMM = Math.max(0.01, parseFloat(el('mold-tol').value) || 1);
        const t0 = performance.now();
        const cp = new Map(); for (const k of cells) cp.set(k, cellSurfacePoints(k));
        const allowMirror = !!(el('mold-mirror') && el('mold-mirror').checked);
        const res = computeMoldGroups(cp, tolMM / 1000, allowMirror);
        mold = { groups: res.groups, colorOf: {}, groupOf: {} };
        res.groups.forEach((g, i) => g.cells.forEach(k => { mold.colorOf[k] = MOLD_COLS[i % MOLD_COLS.length]; mold.groupOf[k] = g.name; }));
        out.innerHTML = `<b>${res.n} modules → ${res.groups.length} molds</b> (tol ${tolMM} mm, rotation ok, ${allowMirror ? 'mirror counted as same' : 'no mirror'})<br>` +
            res.groups.map((g, i) => `<a href="#" data-mold="${i}" style="color:${MOLD_COLS[i % MOLD_COLS.length]}">■ Mold ${g.name} ×${g.cells.length}</a>` +
                `${g.cells.length > 1 ? ` <span style="color:#9ca3af">max ${(g.maxDevM * 1000).toFixed(2)} mm</span>` : ''}` +
                `${g.near ? ` <span style="color:${g.near.mirror && Number.isFinite(g.near.devM) ? '#fbbf24' : '#9ca3af'}">${Number.isFinite(g.near.devM) ? `≈ ${g.near.name} ${g.near.mirror ? 'MIRROR ' : ''}off ${(g.near.devM * 1000).toFixed(1)} mm` : `> ${Math.round(g.nearLimitM * 1000)} mm from all`}</span>` : ''}` +
                `<br><span style="color:#9ca3af">${g.cells.map(c => (g.mirrored && g.mirrored.includes(c)) ? c + ' (mirror)' : c).join(' | ')}</span>`).join('<br>') +
            `<br><span style="color:#6b7280">click a mold = select its modules · ${Math.round(performance.now() - t0)} ms</span>`;
        out.querySelectorAll('[data-mold]').forEach(a => a.addEventListener('click', (e) => {
            e.preventDefault(); const g = mold.groups[Number(a.dataset.mold)];
            appState.unrollSelectedCells = [...g.cells]; try { updateUnrollCellPickerUI(); highlightSelectedCells3D(); } catch (er) { }
            const i = cells.indexOf(g.cells[0]); if (i >= 0) { cur = i; render(); }
            status && status(`mold ${g.name}: ${g.cells.length} modules selected`);
        }));
        render();
        console.log('[mold check]', res);
    } catch (e) { out.textContent = 'Mold check: ' + e.message; console.error(e); }
}

// Claude 11/30 — EXPORT the modules as 3D objects (each module = its strip pieces + its end caps, closed unit).
// Positions = exploded with the current gap when "All modules (exploded)" is on, else in place. Units: mm.
// Every strip piece and every cap is its own object, named "module i,j,k · <piece>" / "module i,j,k · C<n> <kind>".
function collectModules() {
    const V = appState.lastSolidData.vertices, Q = appState.lastSolidData.quads;
    const P = (i) => { const v = V[i]; return Array.isArray(v) ? [v[0], v[1], v[2]] : [v.x, v.y, v.z]; };
    const exploded = el('all').checked, explode = Number(el('explode').value) || 0;
    const centre = new THREE.Vector3(); cells.forEach(k => centre.add(cellCenter(k))); centre.multiplyScalar(1 / cells.length);
    return cells.map(key => {
        const off = exploded ? cellCenter(key).sub(centre).multiplyScalar(explode) : new THREE.Vector3();
        const o = [off.x, off.y, off.z], T = (p) => [(p[0] + o[0]) * 1000, (p[1] + o[1]) * 1000, (p[2] + o[2]) * 1000];
        const { bars, caps } = data.byCell.get(key);
        const parts = [];
        for (const bar of bars) for (const pc of (bar.pieces || [])) {
            const quads = (pc.quadIndices3D || []).map(qi => Q[qi]).filter(Boolean).map(q => q.map(i => T(P(i))));
            if (quads.length) parts.push({ kind: 'strip', name: pc.label || `B${bar.edgeIndex}`, quads, tris: [] });
        }
        caps.forEach((cap, n) => {
            const tris = []; const t3 = cap.tris3D || [];
            for (let i = 0; i + 2 < t3.length; i += 3) tris.push([T(t3[i]), T(t3[i + 1]), T(t3[i + 2])]);
            if (tris.length) parts.push({ kind: 'cap', name: `C${n + 1} ${CAP_NAME[cap.capKind] || cap.capKind}`, quads: [], tris });
        });
        return { key, parts };
    });
}

function exportModulesOBJ(status) {
    const mods = collectModules(); const L = ['# TOPOGEN modules (strips + caps), units mm', `# ${mods.length} modules, ${el('all').checked ? 'exploded' : 'in place'}`];
    let vi = 1; const f6 = v => v.toFixed(3);
    for (const m of mods) for (const pt of m.parts) {
        L.push(`o module_${m.key.replace(/,/g, '_')}__${pt.kind}__${pt.name.replace(/[^A-Za-z0-9.,_-]+/g, '_')}`);
        L.push(`g module_${m.key.replace(/,/g, '_')}`);
        L.push(`usemtl ${pt.kind}`);
        const map = new Map(); const idx = (p) => { const k = p.map(f6).join(' '); if (!map.has(k)) { map.set(k, vi++); L.push(`v ${k}`); } return map.get(k); };
        for (const q of pt.quads) L.push('f ' + q.map(idx).join(' '));
        for (const t of pt.tris) L.push('f ' + t.map(idx).join(' '));
    }
    downloadBlob(new Blob([L.join('\n') + '\n'], { type: 'text/plain' }), `TopoGen_modules_${Date.now()}.obj`);
    status && status(`OBJ saved · ${mods.length} modules`);
}

async function exportModules3DM(status) {
    if (appState.rhinoReady) await appState.rhinoReady;
    const rhino = appState.rhino; if (!rhino) { status && status('rhino3dm not loaded'); return; }
    const mods = collectModules();
    const doc = new rhino.File3dm();
    try { doc.settings().modelUnitSystem = rhino.UnitSystem.Millimeters; } catch (e) { }
    const layer = (name, r, g, b) => { const idx = doc.layers().count; const Ly = new rhino.Layer(); Ly.name = name; Ly.color = { r, g, b, a: 255 }; doc.layers().add(Ly); Ly.delete(); return idx; };
    // Claude 11/30: one layer per module ("MODULE 0,1,0") so each unit can be hidden / locked / recoloured
    // (e.g. already cast vs not yet), + a LABELS layer with a TextDot "0,1,0" above every module.
    const LL = layer('LABELS', 0, 0, 0);
    const PAL = [[96, 165, 250], [244, 114, 182], [163, 230, 53], [251, 191, 36], [129, 140, 248], [52, 211, 153], [249, 115, 22], [192, 132, 252]];
    mods.forEach((m, i) => { const c = PAL[i % PAL.length]; m.layer = layer(`MODULE ${m.key}`, c[0], c[1], c[2]); });
    for (const m of mods) {
        const gr = new rhino.Group(); gr.name = `module ${m.key}`; doc.groups().add(gr); gr.delete(); const gi = doc.groups().count - 1;
        for (const pt of m.parts) {
            const mesh = new rhino.Mesh(); const vl = mesh.vertices(), fl = mesh.faces(); let b = 0;
            for (const q of pt.quads) { q.forEach(p => vl.add(p[0], p[1], p[2])); fl.addQuadFace(b, b + 1, b + 2, b + 3); b += 4; }
            for (const t of pt.tris) { t.forEach(p => vl.add(p[0], p[1], p[2])); fl.addTriFace(b, b + 1, b + 2); b += 3; }
            try { mesh.normals().computeNormals(); } catch (e) { try { mesh.computeNormals(); } catch (e2) { } }
            try { mesh.compact(); } catch (e) { }
            const a = new rhino.ObjectAttributes(); a.layerIndex = m.layer; a.name = `module ${m.key} · ${pt.kind === 'cap' ? 'cap ' : ''}${pt.name}`;
            try { a.addToGroup(gi); } catch (e) { }
            doc.objects().add(mesh, a); a.delete(); mesh.delete();
        }
        // label dot above the module (top of its bounding box + 40 mm, centred)
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (const pt of m.parts) for (const f of [...pt.quads, ...pt.tris]) for (const p of f) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z1 = Math.max(z1, p[2]); }
        if (Number.isFinite(x0)) { const d = new rhino.TextDot(m.key, [(x0 + x1) / 2, (y0 + y1) / 2, z1 + 40]); try { d.fontHeight = 14; } catch (e) { }
            const a = new rhino.ObjectAttributes(); a.layerIndex = LL; a.name = `module ${m.key}`; try { a.addToGroup(gi); } catch (e) { } doc.objects().add(d, a); a.delete(); d.delete(); }
    }
    const bytes = doc.toByteArray(); doc.delete();
    downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), `TopoGen_modules_${Date.now()}.3dm`);
    status && status(`3DM saved · ${mods.length} modules · one layer per module (MODULE i,j,k) + LABELS dots · one group per module`);
}

function select(i) {
    if (!cells.length) return;
    cur = (i + cells.length) % cells.length;
    try { selectUnrollCellByClick(cells[cur]); } catch (e) { }
    render();
    if (document.getElementById('mv-2d')) show2D();
}

export function initModuleView() {
    if (!viewport.mainGroup || !document.getElementById('mv-on')) { setTimeout(initModuleView, 300); return; }
    el = id => document.getElementById('mv-' + id);
    group = new THREE.Group(); group.visible = false; viewport.mainGroup.add(group);
    const status = t => { el('status').textContent = t; };
    el('on').addEventListener('change', async () => {
        on = el('on').checked;
        if (on) { tubeWasVisible = viewport.tubeGroup.visible; viewport.tubeGroup.visible = false; await refresh(status); select(cur); }
        else { viewport.tubeGroup.visible = tubeWasVisible; render(); status(''); }
    });
    el('prev').addEventListener('click', () => select(cur - 1));
    el('next').addEventListener('click', () => select(cur + 1));
    el('refresh').addEventListener('click', () => refresh(status));
    el('all').addEventListener('change', render);
    el('explode').addEventListener('input', render);
    el('show2d').addEventListener('click', async () => { if (!data) await refresh(status); show2D(); });
    if (el('mold')) el('mold').addEventListener('click', () => moldCheck(status));
    const ex = async (fn) => { try { if (!data) await refresh(status); else await compute(); await fn(status); } catch (e) { status('Export: ' + e.message); console.error(e); } };
    if (el('exp-3dm')) el('exp-3dm').addEventListener('click', () => ex(exportModules3DM));
    if (el('exp-obj')) el('exp-obj').addEventListener('click', () => ex(exportModulesOBJ));
}
