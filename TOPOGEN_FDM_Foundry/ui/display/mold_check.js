// Claude 11/28 — Mold Check: group modules (voxel cells) whose tube surface has the same shape, so the same
// mold can be reused. Two modules are "the same mold" when one can be ROTATED (24 cube rotations, no mirror:
// a mold only casts its own handedness) onto the other with every surface point within `tolM`.
// Pure functions, no DOM / Three.js.

// the 24 proper rotations of a cube = signed 3x3 permutation matrices with determinant +1
const ROTATIONS = (() => {
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const out = [];
    for (const p of perms) for (let s = 0; s < 8; s++) {
        const sg = [s & 1 ? -1 : 1, s & 2 ? -1 : 1, s & 4 ? -1 : 1];
        const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        for (let r = 0; r < 3; r++) M[r][p[r]] = sg[r];
        const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
        if (det === 1) out.push(M);
    }
    return out;
})();

function makeGrid(pts, h) {
    const g = new Map();
    for (const p of pts) { const k = `${Math.floor(p[0] / h)},${Math.floor(p[1] / h)},${Math.floor(p[2] / h)}`; let l = g.get(k); if (!l) g.set(k, l = []); l.push(p); }
    return g;
}

// largest distance from any point of A to its nearest point of B (stops early once it exceeds `limit`)
function directedMax(A, gridB, h, limit) {
    let worst = 0;
    for (const p of A) {
        const bx = Math.floor(p[0] / h), by = Math.floor(p[1] / h), bz = Math.floor(p[2] / h);
        let best = Infinity;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
            const l = gridB.get(`${bx + dx},${by + dy},${bz + dz}`); if (!l) continue;
            for (const q of l) { const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < best) best = d; }
        }
        if (best > worst) { worst = best; if (worst > limit) return worst; }
    }
    return worst;
}

/**
 * @param {Map<string, number[][]>} cellPoints  cell key -> surface points relative to the cell centre (metres)
 * @param {number} tolM  max allowed deviation (metres)
 * @returns {{ groups: {name, rep, cells, maxDevM, rotOf}[], n }}
 */
export function computeMoldGroups(cellPoints, tolM = 0.001, allowMirror = false) {
    const h = Math.max(tolM * 3, 0.002);
    const keys = [...cellPoints.keys()];
    const groups = [];
    for (const k of keys) {
        const A = cellPoints.get(k);
        let placed = false;
        for (const g of groups) {
            const R = cellPoints.get(g.rep);
            if (!A.length || !R.length || Math.max(A.length, R.length) / Math.min(A.length, R.length) > 1.15) continue;
            const gridR = g.grid || (g.grid = makeGrid(R, h));
            let best = Infinity, bestRot = -1;
            for (const mir of (allowMirror ? [false, true] : [false])) ROTATIONS.forEach((M, ri0) => {
                const ri = mir ? ri0 + 100 : ri0; // >= 100 = mirrored
                const Ar = A.map(p0 => { const p = mir ? [-p0[0], p0[1], p0[2]] : p0; return [M[0][0] * p[0] + M[0][1] * p[1] + M[0][2] * p[2], M[1][0] * p[0] + M[1][1] * p[1] + M[1][2] * p[2], M[2][0] * p[0] + M[2][1] * p[1] + M[2][2] * p[2]]; });
                const d1 = directedMax(Ar, gridR, h, tolM); if (d1 > tolM) return;
                const d2 = directedMax(R, makeGrid(Ar, h), h, tolM); if (d2 > tolM) return;
                const d = Math.max(d1, d2); if (d < best) { best = d; bestRot = ri; }
            });
            if (bestRot >= 0) { g.cells.push(k); g.maxDevM = Math.max(g.maxDevM, best); g.rotOf[k] = bestRot; if (bestRot >= 100) (g.mirrored || (g.mirrored = [])).push(k); placed = true; break; }
        }
        if (!placed) {
            // diagnostics: how far is this module from each existing mold (best rotation), and is it a mirror image?
            let near = null;
            for (const g of groups) {
                const R = cellPoints.get(g.rep); if (!A.length || !R.length) continue;
                const H = Math.max(h * 4, 0.01), gridR = makeGrid(R, H);
                for (const mir of [false, true]) ROTATIONS.forEach((M) => {
                    const Ar = A.map(p0 => { const p = mir ? [-p0[0], p0[1], p0[2]] : p0;
                        return [M[0][0] * p[0] + M[0][1] * p[1] + M[0][2] * p[2], M[1][0] * p[0] + M[1][1] * p[1] + M[1][2] * p[2], M[2][0] * p[0] + M[2][1] * p[1] + M[2][2] * p[2]]; });
                    const d1 = directedMax(Ar, gridR, H, near ? near.devM : Infinity); if (near && d1 >= near.devM) return;
                    const d = Math.max(d1, directedMax(R, makeGrid(Ar, H), H, near ? near.devM : Infinity));
                    if (!near || d < near.devM) near = { rep: g.rep, devM: d, mirror: mir };
                });
            }
            groups.push({ rep: k, cells: [k], maxDevM: 0, rotOf: { [k]: 0 }, near, nearLimitM: Math.max(h * 4, 0.01) });
        }
    }
    groups.sort((a, b) => b.cells.length - a.cells.length);
    const nameOf = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    groups.forEach((g, i) => { g.name = nameOf(i); delete g.grid; });
    const nameOfRep = {}; groups.forEach(g => nameOfRep[g.rep] = g.name);
    groups.forEach(g => { if (g.near) g.near.name = nameOfRep[g.near.rep]; });
    return { groups, n: keys.length };
}
