/**
 * WFC-FDM Foundry — Core Module 5: 2D Unrolled Strip Patterns & Laser-Sheet Nesting
 *
 * Pure JavaScript ES Module (zero DOM / Three.js / Verifier dependencies).
 *
 * Student Quick-Map:
 *   - Edit interactive single-strip 2D unfolding     -> unrollFaceLoop2D()
 *   - Edit per-bar 2D unfolding & laser bed nesting  -> buildUnrolledPatterns()
 *   - Edit 2D self-intersection & overlap audit      -> verifyUnrolledPatterns()
 *   - Edit laser-ready SVG cut/fold sheet styling    -> buildUnrolledPatternsSVG()
 *
 * Inputs:  FDM network + solidified PQ quad mesh, laser bed dimensions
 * Outputs: .unrolled.json data (wfc-fdm-unrolled/v1) and .patterns.svg vector cut sheets
 */

import { V3, toV3, toArr3 } from './math_tiles.mjs';

function computeQuadPlanarity(vertices, q) {
    const p0 = toV3(vertices[q[0]]);
    const p1 = toV3(vertices[q[1]]);
    const p2 = toV3(vertices[q[2]]);
    const p3 = toV3(vertices[q[3]]);

    const d1 = new V3().subVectors(p2, p0);
    const d2 = new V3().subVectors(p3, p1);
    let n = new V3().crossVectors(d1, d2);
    let nLen = n.length();
    if (nLen < 1e-12) {
        const e01 = new V3().subVectors(p1, p0);
        n = new V3().crossVectors(e01, d1);
        nLen = n.length();
        if (nLen < 1e-12) {
            return { h: 0, err: 0, skewDist: 0, relErr: 0, normal: new V3(0, 0, 1) };
        }
    }
    n.divideScalar(nLen);

    const sx = p0.x - p1.x + p2.x - p3.x;
    const sy = p0.y - p1.y + p2.y - p3.y;
    const sz = p0.z - p1.z + p2.z - p3.z;
    const dot = sx * n.x + sy * n.y + sz * n.z;
    const h = 0.25 * dot;
    const err = Math.abs(h);
    const skewDist = Math.abs(dot) * 0.5;
    const avgDiag = 0.5 * (d1.length() + d2.length());
    const relErr = skewDist / Math.max(avgDiag, 1e-6);

    return { h, err, skewDist, relErr, normal: n };
}

function unrollFaceLoop2D(vertices, quads, loop) {
    if (!loop || !loop.steps || loop.steps.length === 0) {
        return { quads2D: [], minX: 0, maxX: 1, minY: 0, maxY: 1 };
    }
    const quads2D = [];
    let prevTL = null;
    let prevTR = null;

    for (let m = 0; m < loop.steps.length; m++) {
        const { qIdx, enterSide } = loop.steps[m];
        const q = quads[qIdx];
        if (!q) continue;
        const s0 = enterSide;
        const iBL = q[s0];
        const iBR = q[(s0 + 1) % 4];
        const iTR = q[(s0 + 2) % 4];
        const iTL = q[(s0 + 3) % 4];

        const { h, relErr, normal } = computeQuadPlanarity(vertices, q);
        const sign0 = (s0 % 2 === 0) ? -1 : 1;
        const pBL = toV3(vertices[iBL]).addScaledVector(normal,  sign0 * h);
        const pBR = toV3(vertices[iBR]).addScaledVector(normal, -sign0 * h);
        const pTR = toV3(vertices[iTR]).addScaledVector(normal,  sign0 * h);
        const pTL = toV3(vertices[iTL]).addScaledVector(normal, -sign0 * h);

        const baseVec = new V3().subVectors(pBR, pBL);
        const baseLen = Math.max(baseVec.length(), 1e-6);
        const e1 = baseVec.clone().divideScalar(baseLen);
        const e2 = new V3().crossVectors(normal, e1).normalize();
        const toTL = new V3().subVectors(pTL, pBL);
        if (toTL.dot(e2) < 0) e2.negate();

        const toTR = new V3().subVectors(pTR, pBL);
        const localTR = { x: toTR.dot(e1), y: toTR.dot(e2) };
        const localTL = { x: toTL.dot(e1), y: toTL.dot(e2) };

        let U_BL, U_BR, U_TR, U_TL;
        if (m === 0 || !prevTL || !prevTR) {
            U_BL = { x: 0, y: 0 };
            U_BR = { x: baseLen, y: 0 };
            U_TR = { x: localTR.x, y: localTR.y };
            U_TL = { x: localTL.x, y: localTL.y };
        } else {
            U_BL = { x: prevTL.x, y: prevTL.y };
            const hx = prevTR.x - prevTL.x;
            const hy = prevTR.y - prevTL.y;
            const hLen = Math.max(Math.hypot(hx, hy), 1e-6);
            const dirX = hx / hLen;
            const dirY = hy / hLen;
            const perpX = -dirY;
            const perpY =  dirX;

            U_BR = { x: U_BL.x + dirX * baseLen, y: U_BL.y + dirY * baseLen };
            U_TR = {
                x: U_BL.x + localTR.x * dirX + localTR.y * perpX,
                y: U_BL.y + localTR.x * dirY + localTR.y * perpY
            };
            U_TL = {
                x: U_BL.x + localTL.x * dirX + localTL.y * perpX,
                y: U_BL.y + localTL.x * dirY + localTL.y * perpY
            };
        }

        prevTL = U_TL;
        prevTR = U_TR;

        quads2D.push({
            qIdx,
            stepIndex: m,
            relErr,
            pts: [U_BL, U_BR, U_TR, U_TL]
        });
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < quads2D.length; i++) {
        const pts = quads2D[i].pts;
        for (let k = 0; k < 4; k++) {
            const p = pts[k];
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
        }
    }
    if (!Number.isFinite(minX)) { minX = 0; maxX = 1; minY = 0; maxY = 1; }
    return { quads2D, minX, maxX, minY, maxY };
}

// ============================================================
//  2D PER-BAR UNROLLED STRIP PATTERNS (.unrolled.json & .patterns.svg)
// ============================================================

function quadSignedArea2D(q) {
    let s = 0.0;
    for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4];
        s += a[0] * b[1] - b[0] * a[1];
    }
    return 0.5 * s;
}

function isConvexQuad2D(q) {
    for (let i = 0; i < 4; i++) {
        const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
        const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (cross <= 1e-12) return false;
    }
    return true;
}

function segmentsIntersectNonShared2D(p1, p2, p3, p4) {
    const samePt = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-7;
    if (samePt(p1, p3) || samePt(p1, p4) || samePt(p2, p3) || samePt(p2, p4)) return false;
    const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const onSeg = (a, b, c) =>
        c[0] >= Math.min(a[0], b[0]) - 1e-9 && c[0] <= Math.max(a[0], b[0]) + 1e-9 &&
        c[1] >= Math.min(a[1], b[1]) - 1e-9 && c[1] <= Math.max(a[1], b[1]) + 1e-9;
    const o1 = orient(p1, p2, p3);
    const o2 = orient(p1, p2, p4);
    const o3 = orient(p3, p4, p1);
    const o4 = orient(p3, p4, p2);
    if (((o1 > 1e-11 && o2 < -1e-11) || (o1 < -1e-11 && o2 > 1e-11)) &&
        ((o3 > 1e-11 && o4 < -1e-11) || (o3 < -1e-11 && o4 > 1e-11))) {
        return true;
    }
    if (Math.abs(o1) <= 1e-11 && onSeg(p1, p2, p3)) return true;
    if (Math.abs(o2) <= 1e-11 && onSeg(p1, p2, p4)) return true;
    if (Math.abs(o3) <= 1e-11 && onSeg(p3, p4, p1)) return true;
    if (Math.abs(o4) <= 1e-11 && onSeg(p3, p4, p2)) return true;
    return false;
}

function localPlanarQuadCoords2D(vertices, q) {
    const { h, normal } = computeQuadPlanarity(vertices, q);
    const p0 = toV3(vertices[q[0]]).addScaledVector(normal, -h);
    const p1 = toV3(vertices[q[1]]).addScaledVector(normal,  h);
    const p2 = toV3(vertices[q[2]]).addScaledVector(normal, -h);
    const p3 = toV3(vertices[q[3]]).addScaledVector(normal,  h);

    const v01 = new V3().subVectors(p1, p0);
    const L01 = Math.max(1e-6, v01.length());
    const e1 = v01.clone().divideScalar(L01);
    const e2 = new V3().crossVectors(normal, e1).normalize();
    const v03 = new V3().subVectors(p3, p0);
    if (v03.dot(e2) < 0) e2.negate();
    const v02 = new V3().subVectors(p2, p0);
    return [
        [0, 0],
        [L01, 0],
        [v02.dot(e1), v02.dot(e2)],
        [v03.dot(e1), v03.dot(e2)]
    ];
}

function mapLocalQuadByEdge(loc, idxA, idxB, targetA, targetB) {
    const lx = loc[idxB][0] - loc[idxA][0];
    const ly = loc[idxB][1] - loc[idxA][1];
    const lLen = Math.max(1e-7, Math.hypot(lx, ly));
    const luX = lx / lLen, luY = ly / lLen;
    const lvX = -luY, lvY = luX;

    const tx = targetB[0] - targetA[0];
    const ty = targetB[1] - targetA[1];
    const tLen = Math.max(1e-7, Math.hypot(tx, ty));
    const tuX = tx / tLen, tuY = ty / tLen;
    const tvX = -tuY, tvY = tuX;

    const out = new Array(4);
    for (let k = 0; k < 4; k++) {
        if (k === idxA) { out[k] = [targetA[0], targetA[1]]; continue; }
        if (k === idxB) { out[k] = [targetB[0], targetB[1]]; continue; }
        const dx = loc[k][0] - loc[idxA][0];
        const dy = loc[k][1] - loc[idxA][1];
        const uCoord = dx * luX + dy * luY;
        const vCoord = dx * lvX + dy * lvY;
        out[k] = [
            targetA[0] + uCoord * tuX + vCoord * tvX,
            targetA[1] + uCoord * tuY + vCoord * tvY
        ];
    }
    return out;
}

function checkQuads2DValidAndNonIntersecting(qs) {
    if (!qs || qs.length === 0) return false;
    const segs = [];
    for (let qi = 0; qi < qs.length; qi++) {
        const q = qs[qi];
        if (quadSignedArea2D(q) <= 1e-11 || !isConvexQuad2D(q)) return false;
        for (let c = 0; c < 4; c++) segs.push([q[c], q[(c + 1) % 4]]);
    }
    for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
            if (segmentsIntersectNonShared2D(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) return false;
        }
    }
    return true;
}

const UNROLL_PIECE_PALETTE = [
    '#60a5fa', '#f472b6', '#4ade80', '#facc15', '#c084fc', '#fb7185',
    '#2dd4bf', '#fb923c', '#38bdf8', '#e879f9', '#a3e635', '#fde047'
];

// Isometric 3D->2D unrolling directly from the bar's planarized pure-quad grid in solidData
function unrollBarQuadGridWithPieces(vertices, quads, grid) {
    if (!grid || grid.length === 0 || !grid[0] || grid[0].length === 0) return null;
    const nRows = grid.length;
    const nCols = grid[0].length;

    // Attempt 1: Single connected 2D unfolded net hinged along middle row + columns
    const rMid = Math.floor(nRows / 2);
    const placed = Array.from({ length: nRows }, () => new Array(nCols).fill(null));
    for (let c = 0; c < nCols; c++) {
        const q = quads[grid[rMid][c]];
        if (!q) return null;
        const loc = localPlanarQuadCoords2D(vertices, q);
        if (c === 0) {
            placed[rMid][0] = loc;
        } else {
            const prev = placed[rMid][c - 1];
            // Attach left edge (0 -> 3) of current quad to right edge (1 -> 2) of prev quad
            placed[rMid][c] = mapLocalQuadByEdge(loc, 0, 3, prev[1], prev[2]);
        }
    }
    for (let c = 0; c < nCols; c++) {
        for (let r = rMid + 1; r < nRows; r++) {
            const q = quads[grid[r][c]];
            if (!q) return null;
            const loc = localPlanarQuadCoords2D(vertices, q);
            const below = placed[r - 1][c];
            placed[r][c] = mapLocalQuadByEdge(loc, 0, 1, below[3], below[2]);
        }
        for (let r = rMid - 1; r >= 0; r--) {
            const q = quads[grid[r][c]];
            if (!q) return null;
            const loc = localPlanarQuadCoords2D(vertices, q);
            const above = placed[r + 1][c];
            placed[r][c] = mapLocalQuadByEdge(loc, 3, 2, above[0], above[1]);
        }
    }
    const flatConnected = [];
    const all3DQuads = [];
    for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
            flatConnected.push(placed[r][c]);
            all3DQuads.push(grid[r][c]);
        }
    }
    if (checkQuads2DValidAndNonIntersecting(flatConnected)) {
        return {
            quads: flatConnected,
            isSlit: false,
            nRows,
            nCols,
            stripCount: 1,
            stripQuadRanges: [[0, flatConnected.length]],
            strip3DQuads: [all3DQuads]
        };
    }

    // Attempt 2: Relief-slit longitudinal PQ strips (each 1 x nRows strip is a tree of quads -> 100% isometric & overlap-free)
    const slitQuads = [];
    const stripQuadRanges = [];
    const strip3DQuads = [];
    let curOffsetX = 0.0;
    const slitGap = 0.002;
    for (let c = 0; c < nCols; c++) {
        const colQs = new Array(nRows);
        for (let r = 0; r < nRows; r++) {
            const q = quads[grid[r][c]];
            if (!q) return null;
            const loc = localPlanarQuadCoords2D(vertices, q);
            if (r === 0) {
                colQs[0] = loc;
            } else {
                const below = colQs[r - 1];
                colQs[r] = mapLocalQuadByEdge(loc, 0, 1, below[3], below[2]);
            }
        }
        let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity;
        for (let r = 0; r < nRows; r++) {
            for (let k = 0; k < 4; k++) {
                const x = colQs[r][k][0], y = colQs[r][k][1];
                if (x < cMinX) cMinX = x;
                if (x > cMaxX) cMaxX = x;
                if (y < cMinY) cMinY = y;
            }
        }
        const startIdx = slitQuads.length;
        const col3D = [];
        for (let r = 0; r < nRows; r++) {
            slitQuads.push(colQs[r].map(p => [p[0] - cMinX + curOffsetX, p[1] - cMinY]));
            col3D.push(grid[r][c]);
        }
        stripQuadRanges.push([startIdx, slitQuads.length]);
        strip3DQuads.push(col3D);
        curOffsetX += (cMaxX - cMinX) + slitGap;
    }
    if (!checkQuads2DValidAndNonIntersecting(slitQuads)) return null;
    return {
        quads: slitQuads,
        isSlit: true,
        nRows,
        nCols,
        stripCount: nCols,
        stripQuadRanges,
        strip3DQuads
    };
}

function unrollBarQuadGridFromSolidData(vertices, quads, grid) {
    const res = unrollBarQuadGridWithPieces(vertices, quads, grid);
    return res ? res.quads : null;
}

function unrollSingleBarLocalQuads(spec, fallbackRadius = 0.015, fallbackSides = 8, fallbackSubdiv = 1) {
    if (!spec) {
        const N = Math.max(3, fallbackSides);
        const nBands = Math.max(1, fallbackSubdiv + 1);
        const w = 2 * fallbackRadius * Math.sin(Math.PI / N);
        const h = 0.1 / nBands;
        const qs = [];
        for (let m = 0; m < nBands; m++) {
            for (let k = 0; k < N; k++) {
                qs.push([[k * w, m * h], [(k + 1) * w, m * h], [(k + 1) * w, (m + 1) * h], [k * w, (m + 1) * h]]);
            }
        }
        return qs;
    }

    if (spec.type === 'cylinder_parallel') {
        const N = spec.nSides;
        const nBands = spec.subdivLevels + 1;
        const wid = spec.radius;
        const angles = spec.angles;
        const U = new Float64Array(N + 1);
        U[0] = 0.0;
        for (let k = 0; k < N; k++) {
            const k1 = (k + 1) % N;
            const w_k = Math.max(1e-4, wid * Math.hypot(
                Math.cos(angles[k1]) - Math.cos(angles[k]),
                Math.sin(angles[k1]) - Math.sin(angles[k])
            ));
            U[k + 1] = U[k] + w_k;
        }
        let minZ = Infinity;
        for (let m = 0; m <= nBands; m++) {
            for (let k = 0; k < N; k++) {
                if (spec.zRings[m][k] < minZ) minZ = spec.zRings[m][k];
            }
        }
        const localQuads = [];
        for (let m = 0; m < nBands; m++) {
            for (let k = 0; k < N; k++) {
                const k1 = (k + 1) % N;
                localQuads.push([
                    [U[k],     spec.zRings[m][k]     - minZ],
                    [U[k + 1], spec.zRings[m][k1]    - minZ],
                    [U[k + 1], spec.zRings[m + 1][k1] - minZ],
                    [U[k],     spec.zRings[m + 1][k] - minZ]
                ]);
            }
        }
        return localQuads;
    }

    // Frustum / regular prism bar
    const N = spec.nSides;
    const nBands = spec.subdivLevels + 1;
    const zRings = spec.zRings;
    const rRings = spec.rRings;
    const dr = rRings[nBands] - rRings[0];
    const dzTotal = Math.max(1e-4, zRings[nBands] - zRings[0]);

    if (Math.abs(dr) <= 1e-6) {
        const r = rRings[0];
        const w = Math.max(1e-4, 2 * r * Math.sin(Math.PI / N));
        const z0 = zRings[0];
        const localQuads = [];
        for (let m = 0; m < nBands; m++) {
            const y0 = zRings[m] - z0;
            const y1 = zRings[m + 1] - z0;
            for (let k = 0; k < N; k++) {
                localQuads.push([
                    [k * w,       y0],
                    [(k + 1) * w, y0],
                    [(k + 1) * w, y1],
                    [k * w,       y1]
                ]);
            }
        }
        return localQuads;
    }

    const edgeSlant = Math.hypot(dzTotal, dr);
    const sinHalfWedge = Math.min(0.98, (Math.abs(dr) / edgeSlant) * Math.sin(Math.PI / N));
    const dTheta = 2.0 * Math.asin(sinHalfWedge);
    const startTheta = -0.5 * N * dTheta;
    const gridPts = Array.from({ length: nBands + 1 }, () => new Array(N + 1));

    for (let m = 0; m <= nBands; m++) {
        const rho = (rRings[m] * edgeSlant) / Math.abs(dr);
        for (let k = 0; k <= N; k++) {
            const th = startTheta + k * dTheta;
            if (dr > 0) gridPts[m][k] = [rho * Math.sin(th), rho * Math.cos(th)];
            else gridPts[m][k] = [-rho * Math.sin(th), -rho * Math.cos(th)];
        }
    }

    const rawQuads = [];
    let minX = Infinity, minY = Infinity;
    for (let m = 0; m < nBands; m++) {
        for (let k = 0; k < N; k++) {
            let q = [
                gridPts[m][k],
                gridPts[m][k + 1],
                gridPts[m + 1][k + 1],
                gridPts[m + 1][k]
            ];
            if (quadSignedArea2D(q) < 0) q = [q[1], q[0], q[3], q[2]];
            for (let c = 0; c < 4; c++) {
                if (q[c][0] < minX) minX = q[c][0];
                if (q[c][1] < minY) minY = q[c][1];
            }
            rawQuads.push(q);
        }
    }
    return rawQuads.map(q => q.map(p => [p[0] - minX, p[1] - minY]));
}

function verifyUnrolledPatterns(unrolledJson) {
    const bars = unrolledJson.bars || [];
    let hasSelfIntersection = false;
    let hasBBoxOverlap = false;
    let nonPositiveAreaCount = 0;

    for (let bi = 0; bi < bars.length; bi++) {
        const qs = bars[bi].quads2D || [];
        const segs = [];
        for (let qi = 0; qi < qs.length; qi++) {
            const q = qs[qi];
            if (quadSignedArea2D(q) <= 1e-11 || !isConvexQuad2D(q)) {
                nonPositiveAreaCount++;
            }
            for (let c = 0; c < 4; c++) {
                segs.push([q[c], q[(c + 1) % 4]]);
            }
        }
        for (let i = 0; i < segs.length && !hasSelfIntersection; i++) {
            for (let j = i + 1; j < segs.length; j++) {
                if (segmentsIntersectNonShared2D(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) {
                    hasSelfIntersection = true;
                    break;
                }
            }
        }
    }

    for (let i = 0; i < bars.length && !hasBBoxOverlap; i++) {
        const a = bars[i].bbox2D;
        for (let j = i + 1; j < bars.length; j++) {
            const b = bars[j].bbox2D;
            const sep = (a[2] <= b[0] - 1e-6) || (b[2] <= a[0] - 1e-6) || (a[3] <= b[1] - 1e-6) || (b[3] <= a[1] - 1e-6);
            if (!sep) { hasBBoxOverlap = true; break; }
        }
    }

    return {
        valid: !hasSelfIntersection && !hasBBoxOverlap && nonPositiveAreaCount === 0,
        hasSelfIntersection,
        hasBBoxOverlap,
        nonPositiveAreaCount
    };
}

function buildUnrolledPatterns(fdmResult, solidData, options = {}) {
    const round6 = (v) => Math.round(v * 1e6) / 1e6;
    const name = options.name || 'wfc_fdm_candidate';
    const nEdges = fdmResult.edges.length;
    const specs = (solidData && solidData.barStripSpecs) ? solidData.barStripSpecs : [];
    const grids = (solidData && solidData.barQuadGrids) ? solidData.barQuadGrids : [];
    const fallbackR = Number(options.outerRadiusM || 0.015);
    const fallbackSides = Math.round(options.nSides || 8);
    const fallbackSubdiv = Math.max(0, Math.round(
        options.longitudinalSubdivLevels !== undefined
            ? options.longitudinalSubdivLevels
            : (solidData && solidData.longitudinalSubdivLevels !== undefined ? solidData.longitudinalSubdivLevels : 0)
    ));

    const vs = Math.max(1e-4, Number(options.voxelSize || (fdmResult && fdmResult.voxelSize) || 1.0));
    let ox = 0, oy = 0, oz = 0;
    if (options.gridOrigin) {
        ox = options.gridOrigin.x !== undefined ? options.gridOrigin.x : (options.gridOrigin[0] || 0);
        oy = options.gridOrigin.y !== undefined ? options.gridOrigin.y : (options.gridOrigin[1] || 0);
        oz = options.gridOrigin.z !== undefined ? options.gridOrigin.z : (options.gridOrigin[2] || 0);
    } else if (options.gridResolution) {
        ox = -(options.gridResolution[0] * vs) * 0.5;
        oy = -(options.gridResolution[1] * vs) * 0.5;
        oz = 0;
    } else if (fdmResult && fdmResult.gridResolution) {
        ox = -(fdmResult.gridResolution[0] * vs) * 0.5;
        oy = -(fdmResult.gridResolution[1] * vs) * 0.5;
        oz = 0;
    }

    const localStrips = [];
    let globalPieceCounter = 0;
    for (let e = 0; e < nEdges; e++) {
        const [u, v] = fdmResult.edges[e];
        const pu = toArr3(fdmResult.vertices[u]), pv = toArr3(fdmResult.vertices[v]);
        const cLen = Math.hypot(pv[0] - pu[0], pv[1] - pu[1], pv[2] - pu[2]);
        const midX = (pu[0] + pv[0]) * 0.5;
        const midY = (pu[1] + pv[1]) * 0.5;
        const midZ = (pu[2] + pv[2]) * 0.5;
        let ci, cj, ck, cellKey;
        if (typeof options.cellOfPoint === 'function') {
            const c = options.cellOfPoint(midX, midY, midZ, e);
            ci = c[0]; cj = c[1]; ck = c[2];
            cellKey = `${ci},${cj},${ck}`;
        } else {
            ci = Math.floor((midX - ox) / vs);
            cj = Math.floor((midY - oy) / vs);
            ck = Math.floor((midZ - oz) / vs);
            cellKey = `${ci},${cj},${ck}`;
        }

        const spec = specs[e];
        let qs = null;
        let pieceSpecs = null;
        let barSides = spec ? spec.nSides : fallbackSides;
        let barSubdiv = fallbackSubdiv;

        if (solidData && solidData.vertices && solidData.quads && grids[e]) {
            const pieceRes = unrollBarQuadGridWithPieces(solidData.vertices, solidData.quads, grids[e]);
            if (pieceRes) {
                qs = pieceRes.quads;
                pieceSpecs = pieceRes.stripQuadRanges.map((range, sIdx) => {
                    const gIdx = globalPieceCounter++;
                    return {
                        stripIndex: sIdx,
                        globalPieceIndex: gIdx,
                        label: `${cellKey}-B${e}-${sIdx}`,
                        colorHex: UNROLL_PIECE_PALETTE[gIdx % UNROLL_PIECE_PALETTE.length],
                        quadRange: range,
                        quadIndices3D: pieceRes.strip3DQuads[sIdx] || []
                    };
                });
                if (grids[e][0]) {
                    barSides = grids[e][0].length;
                    barSubdiv = Math.max(0, grids[e].length - 1);
                }
            }
        }
        if (!qs) {
            qs = unrollSingleBarLocalQuads(spec, fallbackR, fallbackSides, fallbackSubdiv);
            const gIdx = globalPieceCounter++;
            const fallback3D = [];
            if (grids[e]) {
                for (let r = 0; r < grids[e].length; r++) {
                    for (let c = 0; c < grids[e][r].length; c++) fallback3D.push(grids[e][r][c]);
                }
            }
            pieceSpecs = [{
                stripIndex: 0,
                globalPieceIndex: gIdx,
                label: `${cellKey}-B${e}-0`,
                colorHex: UNROLL_PIECE_PALETTE[gIdx % UNROLL_PIECE_PALETTE.length],
                quadRange: [0, qs.length],
                quadIndices3D: fallback3D
            }];
        }

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let qi = 0; qi < qs.length; qi++) {
            for (let c = 0; c < 4; c++) {
                const x = qs[qi][c][0], y = qs[qi][c][1];
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
        }
        const normQs = qs.map(q => q.map(p => [p[0] - minX, p[1] - minY]));
        localStrips.push({
            edgeIndex: e,
            endpoints: [u, v],
            centerlineLengthM: round6(cLen),
            midpoint: [round6(midX), round6(midY), round6(midZ)],
            cell: [ci, cj, ck],
            cellKey,
            subdivLevels: barSubdiv,
            nSides: barSides,
            width: Math.max(1e-4, maxX - minX),
            height: Math.max(1e-4, maxY - minY),
            localQuads: normQs,
            pieceSpecs
        });
    }

    // Filter strips if selectedCells is specified
    let selectedCellSet = null;
    if (options.selectedCells && options.selectedCells !== 'all') {
        if (options.selectedCells instanceof Set) {
            if (options.selectedCells.size > 0 && !options.selectedCells.has('all')) {
                selectedCellSet = options.selectedCells;
            }
        } else if (Array.isArray(options.selectedCells)) {
            if (options.selectedCells.length > 0 && !options.selectedCells.includes('all')) {
                selectedCellSet = new Set(options.selectedCells.map(c => Array.isArray(c) ? `${c[0]},${c[1]},${c[2]}` : String(c).replace(/^cell\s*/i, '')));
            }
        } else if (typeof options.selectedCells === 'string' && options.selectedCells !== 'all') {
            selectedCellSet = new Set([options.selectedCells.replace(/^cell\s*/i, '')]);
        }
    }

    const stripsToPack = selectedCellSet
        ? localStrips.filter(st => selectedCellSet.has(st.cellKey))
        : localStrips;

    // Shelf-pack strips onto typical laser cutter bed sheets in meters (default 0.60m × 0.90m, i.e., 600×900 mm; automatically expands sheet width/height if a single strip is wider/taller, and adds new sheets when exceeded!)
    const marginM = 0.020;
    const gapXM = 0.018;
    const gapYM = 0.025;
    let maxStripWidthM = 0.0;
    let maxStripHeightM = 0.0;
    for (let i = 0; i < stripsToPack.length; i++) {
        if (stripsToPack[i].width > maxStripWidthM) maxStripWidthM = stripsToPack[i].width;
        if (stripsToPack[i].height > maxStripHeightM) maxStripHeightM = stripsToPack[i].height;
    }
    const bedWidthM = Math.max(
        0.30,
        Number(options.laserBedWidthM || 0.60),
        Math.ceil((maxStripWidthM + 2 * marginM + 0.04) * 100) / 100
    );
    const bedHeightM = Math.max(
        0.45,
        Number(options.laserBedHeightM || 0.90),
        Math.ceil((maxStripHeightM + 2 * marginM + 0.04) * 100) / 100
    );
    const sheetGapXM = Math.max(0.06, Number(options.laserSheetGapM || 0.08));
    const usableW = Math.max(0.15, bedWidthM - 2 * marginM);
    const usableH = Math.max(0.20, bedHeightM - 2 * marginM);

    const groupByCell = !!options.groupByCell;
    const bars = [];
    let totalArea = 0.0;
    let sheetIdx = 0;
    let cursorX = marginM;
    let cursorY = marginM;
    let rowMaxH = 0.0;
    const sheetCellMap = new Map();

    const placeStripOnSheet = (st, targetSheetIdx, offX, offY) => {
        const quads2D = st.localQuads.map(q => q.map(p => [round6(offX + p[0]), round6(offY + p[1])]));
        let bMinX = Infinity, bMinY = Infinity, bMaxX = -Infinity, bMaxY = -Infinity;
        let barArea = 0.0;
        for (let qi = 0; qi < quads2D.length; qi++) {
            const q = quads2D[qi];
            barArea += Math.max(0, quadSignedArea2D(q));
            for (let c = 0; c < 4; c++) {
                if (q[c][0] < bMinX) bMinX = q[c][0];
                if (q[c][0] > bMaxX) bMaxX = q[c][0];
                if (q[c][1] < bMinY) bMinY = q[c][1];
                if (q[c][1] > bMaxY) bMaxY = q[c][1];
            }
        }
        const pieces = (st.pieceSpecs || []).map(ps => {
            let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
            const [r0, r1] = ps.quadRange;
            for (let qi = r0; qi < r1 && qi < quads2D.length; qi++) {
                const q = quads2D[qi];
                for (let c = 0; c < 4; c++) {
                    if (q[c][0] < pMinX) pMinX = q[c][0];
                    if (q[c][0] > pMaxX) pMaxX = q[c][0];
                    if (q[c][1] < pMinY) pMinY = q[c][1];
                    if (q[c][1] > pMaxY) pMaxY = q[c][1];
                }
            }
            if (!Number.isFinite(pMinX)) { pMinX = bMinX; pMinY = bMinY; pMaxX = bMaxX; pMaxY = bMaxY; }
            return {
                stripIndex: ps.stripIndex,
                globalPieceIndex: ps.globalPieceIndex,
                label: ps.label,
                colorHex: ps.colorHex,
                quadRange: ps.quadRange,
                quadIndices3D: ps.quadIndices3D,
                bbox2D: [round6(pMinX), round6(pMinY), round6(pMaxX), round6(pMaxY)]
            };
        });
        totalArea += barArea;
        bars.push({
            edgeIndex: st.edgeIndex,
            endpoints: st.endpoints,
            sheetIndex: targetSheetIdx,
            cell: st.cell,
            cellKey: st.cellKey,
            centerlineLengthM: st.centerlineLengthM,
            subdivLevels: st.subdivLevels,
            nSides: st.nSides,
            areaM2: round6(barArea),
            bbox2D: [round6(bMinX), round6(bMinY), round6(bMaxX), round6(bMaxY)],
            pieces,
            quads2D
        });
    };

    if (groupByCell) {
        const cellGroups = new Map();
        for (let i = 0; i < stripsToPack.length; i++) {
            const st = stripsToPack[i];
            if (!cellGroups.has(st.cellKey)) cellGroups.set(st.cellKey, []);
            cellGroups.get(st.cellKey).push(st);
        }
        const sortedCellKeys = Array.from(cellGroups.keys()).sort((a, b) => {
            const [ai, aj, ak] = a.split(',').map(Number);
            const [bi, bj, bk] = b.split(',').map(Number);
            if (ak !== bk) return ak - bk;
            if (aj !== bj) return aj - bj;
            return ai - bi;
        });

        for (let ci = 0; ci < sortedCellKeys.length; ci++) {
            const cKey = sortedCellKeys[ci];
            const cellStrips = cellGroups.get(cKey);
            if (!cellStrips || cellStrips.length === 0) continue;

            if (bars.length > 0) {
                sheetIdx++;
                cursorX = marginM;
                cursorY = marginM;
                rowMaxH = 0.0;
            }
            sheetCellMap.set(sheetIdx, cKey);

            for (let sIdx = 0; sIdx < cellStrips.length; sIdx++) {
                const st = cellStrips[sIdx];
                if (cursorX > marginM + 1e-6 && (cursorX + st.width > marginM + usableW + 1e-6)) {
                    cursorX = marginM;
                    cursorY += rowMaxH + gapYM;
                    rowMaxH = 0.0;
                }
                if (cursorY > marginM + 1e-6 && (cursorY + st.height > marginM + usableH + 1e-6)) {
                    sheetIdx++;
                    cursorX = marginM;
                    cursorY = marginM;
                    rowMaxH = 0.0;
                    sheetCellMap.set(sheetIdx, cKey);
                }

                const sheetOffsetX = sheetIdx * (bedWidthM + sheetGapXM);
                placeStripOnSheet(st, sheetIdx, sheetOffsetX + cursorX, cursorY);
                if (st.height > rowMaxH) rowMaxH = st.height;
                cursorX += st.width + gapXM;
            }
        }
    } else {
        for (let i = 0; i < stripsToPack.length; i++) {
            const st = stripsToPack[i];
            if (cursorX > marginM + 1e-6 && (cursorX + st.width > marginM + usableW + 1e-6)) {
                cursorX = marginM;
                cursorY += rowMaxH + gapYM;
                rowMaxH = 0.0;
            }
            if (cursorY > marginM + 1e-6 && (cursorY + st.height > marginM + usableH + 1e-6)) {
                sheetIdx++;
                cursorX = marginM;
                cursorY = marginM;
                rowMaxH = 0.0;
            }

            const sheetOffsetX = sheetIdx * (bedWidthM + sheetGapXM);
            placeStripOnSheet(st, sheetIdx, sheetOffsetX + cursorX, cursorY);
            if (st.height > rowMaxH) rowMaxH = st.height;
            cursorX += st.width + gapXM;
        }
    }

    const sheetCount = bars.length > 0 ? (sheetIdx + 1) : 0;
    const sheets = [];
    for (let s = 0; s < sheetCount; s++) {
        const x0 = round6(s * (bedWidthM + sheetGapXM));
        let sMaxH = bedHeightM;
        for (let bi = 0; bi < bars.length; bi++) {
            if (bars[bi].sheetIndex === s && bars[bi].bbox2D[3] + marginM > sMaxH) {
                sMaxH = round6(bars[bi].bbox2D[3] + marginM);
            }
        }
        const cKey = sheetCellMap.get(s);
        const label = (groupByCell && cKey) ? `cell ${cKey}` : `LASER SHEET #${s + 1} (${((bedWidthM)).toFixed(2)}m × ${((sMaxH)).toFixed(2)}m)`;
        sheets.push({
            sheetIndex: s,
            cellKey: cKey || null,
            cell: cKey ? cKey.split(',').map(Number) : null,
            label,
            widthM: round6(bedWidthM),
            heightM: round6(sMaxH),
            bbox2D: [x0, 0, round6(x0 + bedWidthM), round6(sMaxH)]
        });
    }

    const unrolledJson = {
        $schema: 'wfc-fdm-unrolled/v1',
        name,
        units: 'meters',
        barCount: bars.length,
        sheetCount,
        groupByCell,
        availableCells: Array.from(new Set(localStrips.map(s => s.cellKey))).sort(),
        laserBedSizeM: [round6(bedWidthM), round6(bedHeightM)],
        sheets,
        totalUnrolledSurfaceAreaM2: round6(totalArea),
        hasSelfIntersection: false,
        bars
    };

    try {
        const barCellKeys = [];
        for (const st of localStrips) barCellKeys[st.edgeIndex] = st.cellKey;
        unrolledJson.seamLabels = computeSeamLabels(bars, solidData, barCellKeys);
    } catch (err) { unrolledJson.seamLabels = []; }
    try {
        const barCellKeys2 = [];
        for (const st of localStrips) barCellKeys2[st.edgeIndex] = st.cellKey;
        unrolledJson.endCaps = computeEndCaps(bars, solidData, barCellKeys2);
    } catch (err) { unrolledJson.endCaps = []; }
    try { computeCapSeamLabels(bars, solidData, unrolledJson.endCaps || [], unrolledJson.seamLabels || (unrolledJson.seamLabels = [])); } catch (err) { /* cap seams are optional */ }
    try { unrolledJson.closure = computeClosureReport(bars, solidData, unrolledJson.endCaps || []); } catch (err) { unrolledJson.closure = { error: String(err) }; }
    const audit = verifyUnrolledPatterns(unrolledJson);
    unrolledJson.hasSelfIntersection = audit.hasSelfIntersection || audit.hasBBoxOverlap;
    const patternsSvg = buildUnrolledPatternsSVG(unrolledJson, { name });
    return { unrolledJson, patternsSvg, audit };
}

// ============================================================
//  SEAM MATCHING LABELS (Claude 11/26): same letter on the two cut edges that are glued together.
//  H = joins another bar of the same cell (hub side), N = joins a bar of a neighbour cell (node side).
// ============================================================
function computeSeamLabels(bars, solidData, barCellKeys) {
    const out = [];
    if (!solidData || !solidData.quads || !solidData.barQuadGrids) return out;
    const quads3 = solidData.quads;
    const grids = solidData.barQuadGrids;
    const quadOwnerBar = new Map();
    for (let e = 0; e < grids.length; e++) {
        const g = grids[e];
        if (!g) continue;
        for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r].length; c++) quadOwnerBar.set(g[r][c], e);
    }
    // 3D edge -> 3D quads using it
    const edgeQuads = new Map();
    const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    for (let qi = 0; qi < quads3.length; qi++) {
        const q = quads3[qi];
        if (!q) continue;
        for (let k = 0; k < 4; k++) {
            const key = ek(q[k], q[(k + 1) % 4]);
            if (!edgeQuads.has(key)) edgeQuads.set(key, []);
            edgeQuads.get(key).push(qi);
        }
    }
    // occurrences of 3D edges in exported 2D pieces
    const occ = new Map();
    for (let bi = 0; bi < bars.length; bi++) {
        const bar = bars[bi];
        const pieces = bar.pieces || [];
        for (let pi = 0; pi < pieces.length; pi++) {
            const p = pieces[pi];
            const [r0, r1] = p.quadRange || [0, 0];
            const q3list = p.quadIndices3D || [];
            if (q3list.length !== (r1 - r0)) continue; // fallback strips: no reliable 3D mapping
            for (let qi = r0; qi < r1; qi++) {
                const q3 = q3list[qi - r0];
                const q = quads3[q3];
                const q2 = bar.quads2D[qi];
                if (!q || !q2) continue;
                for (let k = 0; k < 4; k++) {
                    const key = ek(q[k], q[(k + 1) % 4]);
                    if (!occ.has(key)) occ.set(key, []);
                    occ.get(key).push({ bi, pi, qi, q3, a: q2[k], b: q2[(k + 1) % 4], q2 });
                }
            }
        }
    }
    const same2D = (o1, o2) => {
        const d = (p, r) => Math.hypot(p[0] - r[0], p[1] - r[1]);
        return o1.bi === o2.bi && ((d(o1.a, o2.a) < 1e-5 && d(o1.b, o2.b) < 1e-5) || (d(o1.a, o2.b) < 1e-5 && d(o1.b, o2.a) < 1e-5));
    };
    // Claude 11/29: bar.tabEdges = 2D edge keys (same keys as the laser builder) that get a tape tab
    const markTab = (o) => { const bar = bars[o.bi];
        if (!bar.tabEdges) Object.defineProperty(bar, 'tabEdges', { value: new Set(), enumerable: false, writable: true });
        const pk2 = (pt) => `${Math.round(pt[0] * 1e5)},${Math.round(pt[1] * 1e5)}`; const kA = pk2(o.a), kB = pk2(o.b);
        bar.tabEdges.add(kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`); };
    const groups = new Map(); // pairKey -> {kind, items:[[occA, occB]] or [occA]}
    for (const [key, list] of occ.entries()) {
        if (list.length >= 2) {
            const [o1, o2] = list;
            if (same2D(o1, o2)) { // fold line inside a piece -> remember 3D fold angle for laser score filtering
                try {
                    const V = solidData.vertices;
                    const P = (i) => { const v = V[i]; return Array.isArray(v) ? v : [v.x, v.y, v.z]; };
                    const nrm = (qq) => { const a = P(qq[0]), b = P(qq[1]), c = P(qq[2]), d = P(qq[3]);
                        const u = [c[0]-a[0], c[1]-a[1], c[2]-a[2]], w = [d[0]-b[0], d[1]-b[1], d[2]-b[2]];
                        const n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]]; const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0]/l, n[1]/l, n[2]/l]; };
                    const n1 = nrm(quads3[o1.q3]), n2 = nrm(quads3[o2.q3]);
                    const deg = Math.acos(Math.max(-1, Math.min(1, n1[0]*n2[0] + n1[1]*n2[1] + n1[2]*n2[2]))) * 180 / Math.PI;
                    const pk2 = (pt) => `${Math.round(pt[0] * 1e5)},${Math.round(pt[1] * 1e5)}`;
                    const kA = pk2(o1.a), kB = pk2(o1.b);
                    const bar = bars[o1.bi];
                    if (!bar.foldDeg) Object.defineProperty(bar, 'foldDeg', { value: {}, enumerable: false, writable: true });
                    bar.foldDeg[kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`] = deg;
                } catch (e) { /* ignore */ }
                continue;
            }
            // Claude 11/29: tape tab on ONE side of each glued seam (same bar / same cell only; N joins are closed by caps)
            {   const sb = bars[o1.bi].edgeIndex === bars[o2.bi].edgeIndex, sc = bars[o1.bi].cellKey === bars[o2.bi].cellKey;
                if (sb || sc) { const t1 = [bars[o1.bi].edgeIndex, o1.pi, o1.qi], t2 = [bars[o2.bi].edgeIndex, o2.pi, o2.qi];
                    const firstIs1 = t1[0] !== t2[0] ? t1[0] < t2[0] : (t1[1] !== t2[1] ? t1[1] < t2[1] : t1[2] < t2[2]);
                    markTab(firstIs1 ? o1 : o2); } }
            const A = `${o1.bi}:${o1.pi}`, B = `${o2.bi}:${o2.pi}`;
            const pk = A < B ? `${A}|${B}` : `${B}|${A}`;
            const first = A < B ? o1 : o2, second = A < B ? o2 : o1;
            const sameBar = bars[o1.bi].edgeIndex === bars[o2.bi].edgeIndex;
            const kind = sameBar ? 'side' : (bars[o1.bi].cellKey === bars[o2.bi].cellKey ? 'H' : 'N');
            if (!groups.has(pk)) groups.set(pk, { kind, pairs: [] });
            groups.get(pk).pairs.push([first, second]);
        } else if (list.length === 1) {
            const o = list[0];
            const users = edgeQuads.get(key) || [];
            const other = users.find(qx => qx !== o.q3);
            if (other === undefined) continue;
            const ob = quadOwnerBar.get(other);
            if (ob === undefined) continue;
            const myBarEdge = bars[o.bi].edgeIndex;
            if (ob === myBarEdge) continue;
            const myCell = bars[o.bi].cellKey, otherCell = barCellKeys[ob];
            const pk = `${o.bi}:${o.pi}|bar${ob}`;
            const kind = (otherCell && otherCell !== myCell) ? 'N' : 'H?';
            if (kind === 'H?' && myBarEdge < ob) markTab(o); // Claude 11/29: partner bar not exported -> same rule (lower bar number gets the tab)
            if (!groups.has(pk)) groups.set(pk, { kind, otherCell, otherBar: ob, pairs: [] });
            groups.get(pk).pairs.push([o]);
        }
    }
    const letterOf = (n) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(97 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    const placeAt = (o, text, kind) => {
        const bar = bars[o.bi];
        const cx = (o.q2[0][0] + o.q2[1][0] + o.q2[2][0] + o.q2[3][0]) / 4;
        const cy = (o.q2[0][1] + o.q2[1][1] + o.q2[2][1] + o.q2[3][1]) / 4;
        const mx = (o.a[0] + o.b[0]) / 2, my = (o.a[1] + o.b[1]) / 2;
        const dx = cx - mx, dy = cy - my, dl = Math.max(1e-6, Math.hypot(dx, dy));
        const off = Math.min(0.005, dl * 0.45);
        out.push({ sheetIndex: bar.sheetIndex, x: mx + dx / dl * off, y: my + dy / dl * off, text, kind, cellKey: bar.cellKey });
    };
    let n = 0;
    for (const [, g] of groups.entries()) {
        const mid = g.pairs[Math.floor(g.pairs.length / 2)];
        if (mid.length === 2) {
            const letter = letterOf(n++);
            const t = g.kind === 'H' ? `H${letter}` : (g.kind === 'N' ? `N${letter}` : letter);
            placeAt(mid[0], t, g.kind);
            placeAt(mid[1], t, g.kind);
        } else {
            const t = g.kind === 'N' ? `N>${g.otherCell}` : `H>B${g.otherBar}`;
            placeAt(mid[0], t, g.kind);
        }
    }
    return out;
}


// ============================================================
//  END CAPS (Claude 11/26): one flat cap polygon per open tube end of the exported bars
//  (ends that meet a bar of another cell = N, leaf/foot ends = FOOT). Hub ends inside the same cell need no cap.
// ============================================================

// Claude 11/27: cap for an opening that lies on two planes (L-shaped cell boundary = two cube faces).
// Tries every split of the loop into two arcs; each arc + the shared chord must be planar (< tol).
// Returns one unrolled piece (two flat faces hinged on the chord = blue fold) or null.
function capTwoPlanes(pts, tol, forced) {
    const N = pts.length; if (N < 4) return null;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const fitDev = (arr) => { const c = [0, 0, 0]; arr.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); c.forEach((x, i) => c[i] = x / arr.length);
        const n = [0, 0, 0]; for (let i = 0; i < arr.length; i++) { const a = arr[i], b = arr[(i + 1) % arr.length];
            n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
        const l = Math.hypot(...n); if (l < 1e-12) return { dev: Infinity }; n.forEach((x, i) => n[i] = x / l);
        let d = 0; arr.forEach(p => d = Math.max(d, Math.abs(dot(sub(p, c), n)))); return { dev: d, n }; };
    let best = null;
    const pairs = []; if (forced) pairs.push([Math.min(...forced), Math.max(...forced)]); else for (let i = 0; i < N; i++) for (let j = i + 2; j < N; j++) if (!(i === 0 && j === N - 1)) pairs.push([i, j]);
    for (const [i, j] of pairs) {
        const A = []; for (let k = i; k <= j; k++) A.push(pts[k]);
        const B = []; for (let k = j; k <= i + N; k++) B.push(pts[k % N]);
        if (A.length < 3 || B.length < 3) continue;
        const fa = fitDev(A), fb = fitDev(B); const dev = Math.max(fa.dev, fb.dev);
        if (!best || dev < best.dev) best = { dev, i, j, A, B, na: fa.n, nb: fb.n };
    }
    if (!best || (!forced && best.dev > tol)) return null;
    const a = pts[best.i], b = pts[best.j];
    const xh = sub(b, a); const xl = Math.hypot(...xh); xh.forEach((x, k) => xh[k] = x / xl);
    const side = (arr) => { const c = [0, 0, 0]; arr.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); c.forEach((x, k) => c[k] = x / arr.length - a[k]);
        const t = dot(c, xh); const v = [c[0] - t * xh[0], c[1] - t * xh[1], c[2] - t * xh[2]]; const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
    const vA = side(best.A), vB = side(best.B);
    const to2 = (p, v, sg) => { const r = sub(p, a); return [dot(r, xh), sg * dot(r, v)]; };
    // outline: A arc (i..j) on +y, then B arc (j..i) on -y, chord a-b = fold
    const outline = [];
    best.A.forEach(p => outline.push(to2(p, vA, 1)));
    best.B.slice(1, -1).forEach(p => outline.push(to2(p, vB, -1)));
    const foldDeg = 180 - Math.acos(Math.max(-1, Math.min(1, dot(vA, vB)))) * 180 / Math.PI;
    return { dev: best.dev, i: best.i, j: best.j, piece: { poly2D: outline, folds2D: [{ a: to2(a, vA, 1), b: to2(b, vA, 1), deg: foldDeg }] } };
}


// Claude 11/27: opening on three planes (e.g. Y node on the cell face). Central triangle + 3 hinged flat faces, one piece.
function capThreePlanes(pts, tol, forced) {
    const N = pts.length; if (N < 5) return null;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const fitDev = (arr) => { if (arr.length < 3) return 0; const c = [0, 0, 0]; arr.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); c.forEach((x, i) => c[i] = x / arr.length);
        const n = [0, 0, 0]; for (let i = 0; i < arr.length; i++) { const a = arr[i], b = arr[(i + 1) % arr.length];
            n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
        const l = Math.hypot(...n); if (l < 1e-12) return Infinity; n.forEach((x, i) => n[i] = x / l);
        let d = 0; arr.forEach(p => d = Math.max(d, Math.abs(dot(sub(p, c), n)))); return d; };
    const arc = (i, j) => { const r = []; for (let k = i; k <= (j < i ? j + N : j); k++) r.push(pts[k % N]); return r; };
    const devCache = new Map(); const dv = (i, j) => { const key = i * 10000 + j; if (!devCache.has(key)) devCache.set(key, fitDev(arc(i, j))); return devCache.get(key); };
    let best = null;
    if (forced) { const [i, j, k] = [...forced].sort((x, y) => x - y); best = { dev: Math.max(dv(i, j), dv(j, k), dv(k, i)), i, j, k }; }
    else for (let i = 0; i < N; i++) for (let j = i + 2; j < N; j++) { const d1 = dv(i, j); if (d1 > tol || (best && d1 >= best.dev)) continue;
        for (let k = j + 2; k < N; k++) { if (i + N - k < 2) continue; const d = Math.max(d1, dv(j, k), dv(k, i)); if (!best || d < best.dev) best = { dev: d, i, j, k }; } }
    if (!best || (!forced && best.dev > tol)) return null;
    { // the 3 faces are the real joint planes (one per neighbour) and meet at ONE apex point -> 3-face pyramid cap
        const planes = [[best.i, best.j], [best.j, best.k], [best.k, best.i]].map(([u, w]) => { const arr = arc(u, w);
            const c = [0, 0, 0]; arr.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); c.forEach((x, t) => c[t] = x / arr.length);
            const n = [0, 0, 0]; for (let t = 0; t < arr.length; t++) { const a = arr[t], b = arr[(t + 1) % arr.length];
                n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
            const l = Math.hypot(...n) || 1; return { n: n.map(x => x / l), d: dot(n, c) / l }; });
        const [p1, p2, p3] = planes, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const det = dot(p1.n, cr(p2.n, p3.n)); if (Math.abs(det) < 1e-6) return null;
        const t1 = cr(p2.n, p3.n), t2 = cr(p3.n, p1.n), t3 = cr(p1.n, p2.n);
        const apex = [0, 1, 2].map(t => (p1.d * t1[t] + p2.d * t2[t] + p3.d * t3[t]) / det);
        // Claude 11/27 11:50: nearly parallel planes put the apex far away -> long sliver cap. Reject (fallback = fan from centroid).
        { const cc = [0, 0, 0]; pts.forEach(p => { cc[0] += p[0]; cc[1] += p[1]; cc[2] += p[2]; }); cc.forEach((x, t) => cc[t] = x / N);
          let rMax = 0; pts.forEach(p => rMax = Math.max(rMax, Math.hypot(...sub(p, cc))));
          if (Math.hypot(...sub(apex, cc)) > rMax) return null; }
        return { dev: best.dev, apex, split: [best.i, best.j, best.k] };
    }
    const { i, j, k } = best; const A = pts[i], B = pts[j], C = pts[k];
    const L = (p, q) => Math.hypot(...sub(p, q));
    const ab = L(A, B), ac = L(A, C), bc = L(B, C);
    const cx = (ab * ab + ac * ac - bc * bc) / (2 * ab), cy = Math.sqrt(Math.max(0, ac * ac - cx * cx));
    const T2 = [[0, 0], [ab, 0], [cx, cy]], T3 = [A, B, C], idx = [i, j, k];
    const g2 = [(T2[0][0] + T2[1][0] + T2[2][0]) / 3, (T2[0][1] + T2[1][1] + T2[2][1]) / 3];
    const outline = [], folds = [];
    for (let e = 0; e < 3; e++) {
        const p3 = T3[e], q3 = T3[(e + 1) % 3], r3 = T3[(e + 2) % 3], p2 = T2[e], q2 = T2[(e + 1) % 3];
        const pts3 = arc(idx[e], idx[(e + 1) % 3]);
        outline.push(p2);
        if (pts3.length <= 2) continue;
        const xh = sub(q3, p3); const xl = Math.hypot(...xh); xh.forEach((x, t) => xh[t] = x / xl);
        const perp = (v) => { const t = dot(v, xh); const w = [v[0] - t * xh[0], v[1] - t * xh[1], v[2] - t * xh[2]]; const l = Math.hypot(...w) || 1; return w.map(x => x / l); };
        const mid = [0, 0, 0]; pts3.forEach(p => { mid[0] += p[0]; mid[1] += p[1]; mid[2] += p[2]; });
        const vArc = perp(sub(mid.map(x => x / pts3.length), p3)), vTri = perp(sub(r3, p3));
        const e2 = [(q2[0] - p2[0]) / xl, (q2[1] - p2[1]) / xl];
        let n2 = [-e2[1], e2[0]]; const toG = [g2[0] - p2[0], g2[1] - p2[1]]; if (n2[0] * toG[0] + n2[1] * toG[1] > 0) n2 = [-n2[0], -n2[1]];
        for (let t = 1; t < pts3.length - 1; t++) { const r = sub(pts3[t], p3); const x = dot(r, xh), y = dot(r, vArc);
            outline.push([p2[0] + x * e2[0] + y * n2[0], p2[1] + x * e2[1] + y * n2[1]]); }
        folds.push({ a: p2, b: q2, deg: 180 - Math.acos(Math.max(-1, Math.min(1, dot(vArc, vTri)))) * 180 / Math.PI });
    }
    return { dev: best.dev, piece: { poly2D: outline, folds2D: folds } };
}

function computeEndCaps(bars, solidData, barCellKeys) {
    const caps = [];
    if (!solidData || !solidData.quads || !solidData.barQuadGrids) return caps;
    const quads3 = solidData.quads, V = solidData.vertices;
    const P = (i) => { const v = V[i]; return Array.isArray(v) ? v : [v.x, v.y, v.z]; };
    const quadOwnerBar = new Map();
    solidData.barQuadGrids.forEach((g, e) => { if (g) g.forEach(r => r.forEach(q => quadOwnerBar.set(q, e))); });
    const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    const edgeQuads = new Map();
    quads3.forEach((q, qi) => { if (!q) return; for (let k = 0; k < 4; k++) { const key = ek(q[k], q[(k + 1) % 4]); if (!edgeQuads.has(key)) edgeQuads.set(key, []); edgeQuads.get(key).push(qi); } });
    // Claude 11/27: caps per CELL (one unit = all bars of the cell), so an opening at a branching node
    // that spans several bars of the same cell becomes ONE closed loop.
    const cellBars = new Map();
    for (const bar of bars) { const k = bar.cellKey || 'all'; if (!cellBars.has(k)) cellBars.set(k, []); cellBars.get(k).push(bar); }
    for (const [cellK, cbars] of cellBars) {
        const mine = new Set();
        const myBarOf = new Map();
        for (const bar of cbars) for (const p of (bar.pieces || [])) (p.quadIndices3D || []).forEach(q => { mine.add(q); myBarOf.set(q, bar.edgeIndex); });
        if (mine.size === 0) continue;
        const myCell = cbars[0].cellKey;
        const endEdges = []; // [va, vb, tag, barIdx]
        for (const q3 of mine) {
            const q = quads3[q3];
            for (let k = 0; k < 4; k++) {
                const a = q[k], b = q[(k + 1) % 4];
                const others = (edgeQuads.get(ek(a, b)) || []).filter(x => x !== q3);
                let tag = null;
                if (others.length === 0) tag = 'END';
                else {
                    const o = others[0];
                    if (mine.has(o)) continue;
                    const ob = quadOwnerBar.get(o);
                    if (ob === undefined) tag = 'FOOT';
                    else { const oc = barCellKeys[ob]; tag = (oc && oc !== myCell) ? `N>${oc}` : 'GAP'; }
                }
                endEdges.push([a, b, tag, myBarOf.get(q3)]);
            }
        }
        // chain edges into loops
        const used = new Array(endEdges.length).fill(false);
        const adj = new Map();
        endEdges.forEach((e, i) => { for (const v of [e[0], e[1]]) { if (!adj.has(v)) adj.set(v, []); adj.get(v).push(i); } });
        for (let s0 = 0; s0 < endEdges.length; s0++) {
            if (used[s0]) continue;
            used[s0] = true;
            const loop = [endEdges[s0][0], endEdges[s0][1]];
            const tags = [endEdges[s0][2]];
            const loopBars = new Set([endEdges[s0][3]]);
            let guard = 0;
            while (guard++ < 10000) {
                const last = loop[loop.length - 1];
                const nxt = (adj.get(last) || []).find(i => !used[i]);
                if (nxt === undefined) break;
                used[nxt] = true;
                const e = endEdges[nxt];
                tags.push(e[2]); loopBars.add(e[3]);
                const v = e[0] === last ? e[1] : e[0];
                if (v === loop[0]) break;
                loop.push(v);
            }
            if (loop.length < 3) continue;
            const pts = loop.map(P);
            const c = [0, 0, 0]; pts.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); c.forEach((x, i) => c[i] = x / pts.length);
            const n = [0, 0, 0];
            for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length];
                n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
            const nl = Math.hypot(...n) || 1; n.forEach((x, i) => n[i] = x / nl);
            let u = [pts[0][0] - c[0], pts[0][1] - c[1], pts[0][2] - c[2]];
            const d = u[0] * n[0] + u[1] * n[1] + u[2] * n[2]; u = [u[0] - d * n[0], u[1] - d * n[1], u[2] - d * n[2]];
            const ul = Math.hypot(...u) || 1; u = u.map(x => x / ul);
            const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
            let maxOff = 0;
            const poly2D = pts.map(p => { const r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
                maxOff = Math.max(maxOff, Math.abs(r[0] * n[0] + r[1] * n[1] + r[2] * n[2]));
                return [r[0] * u[0] + r[1] * u[1] + r[2] * u[2], r[0] * w[0] + r[1] * w[1] + r[2] * w[2]]; });
            // Claude 11/27: bent (non-planar, e.g. L-shaped cell boundary) openings -> fan cap from the
            // centroid, unrolled exactly (edge lengths match the hole; neighbour cell gets the identical cap).
            let folds2D = [], polyOut = poly2D, fan = false, pieces2 = null;
            const tolP = Math.max(0.0015, maxOff * 0.1);
            // fold positions = where the neighbour changes along the opening (tags[t] = edge loop[t]->loop[t+1])
            const runStarts = []; for (let t = 0; t < tags.length; t++) if (tags[t] !== tags[(t - 1 + tags.length) % tags.length]) runStarts.push(t);
            let two = null, three = null;
            if (maxOff > 0.001) {
                if (runStarts.length === 2) two = capTwoPlanes(pts, tolP, runStarts);
                else if (runStarts.length === 3) three = capThreePlanes(pts, tolP, runStarts);
                else if (runStarts.length <= 1) { two = capTwoPlanes(pts, tolP); if (!two) three = capThreePlanes(pts, tolP); } // one neighbour but bent: free L / 3-face split (each face >= 2 edges), else fan
            }
            let capKind = maxOff > 0.001 ? (two ? 'L' : three ? 'P' : 'fan') : 'flat';
            const fanC = three ? three.apex : c;
            if (two) { fan = true; pieces2 = [two.piece]; }
            else if (maxOff > 0.001) {
                fan = true;
                const N = pts.length, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
                const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
                const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
                const off = three ? three.split[0] : 0; const R = pts.map((_, t) => sub(pts[(t + off) % pts.length], fanC)), r = R.map(v => Math.hypot(...v));
                const th = []; for (let i = 0; i < N; i++) { const a = R[i], b = R[(i + 1) % N];
                    th.push(Math.atan2(Math.hypot(...crs(a, b)), dot(a, b))); }
                const tn = []; for (let i = 0; i < N; i++) { const m = crs(R[i], R[(i + 1) % N]); const l = Math.hypot(...m) || 1; tn.push(m.map(x => x / l)); }
                const foldDeg = (i) => { const a = tn[(i - 1 + N) % N], b = tn[i]; return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI; };
                const total = th.reduce((x, y) => x + y, 0);
                // split into chunks so each unrolled sector stays < ~300 deg (never overlaps itself)
                const nChunks = total < Math.PI * 2 - 0.02 ? 1 : Math.max(2, Math.ceil(total / (Math.PI * 5 / 3))); // cone (<360) = one piece with a slit; saddle (>360) = split
                const per = Math.ceil(N / nChunks);
                pieces2 = [];
                for (let s0 = 0; s0 < N; s0 += per) {
                    const s1 = Math.min(N, s0 + per);
                    let phi = 0; const outline = [[0, 0]]; const fl = [];
                    for (let i = s0; i <= s1; i++) {
                        const p = [r[i % N] * Math.cos(phi), r[i % N] * Math.sin(phi)];
                        outline.push(p);
                        if (i > s0 && i < s1) fl.push({ a: [0, 0], b: p, deg: foldDeg(i % N) });
                        if (i < s1) phi += th[i % N];
                    }
                    pieces2.push({ poly2D: outline, folds2D: fl });
                }
            }
            // Claude 11/27 12:00: 3D triangles of the cap surface (for the Module View display)
            const tris3D = []; { const Np = pts.length, T = (a, b, c2) => tris3D.push(a, b, c2);
                if (two) { const A = [], B = []; for (let k = two.i; k <= two.j; k++) A.push(pts[k]); for (let k = two.j; k <= two.i + Np; k++) B.push(pts[k % Np]);
                    for (const arr of [A, B]) for (let k = 1; k < arr.length - 1; k++) T(arr[0], arr[k], arr[k + 1]); }
                else { const C0 = (maxOff > 0.001) ? fanC : c; for (let t = 0; t < Np; t++) T(C0, pts[t], pts[(t + 1) % Np]); } }
            // Claude 11/27 21:55: loop edge t (loop[t] -> loop[t+1]) -> its 2D edge in the cap output (piece k, a, b), for cap seam letters
            const edge2D = new Array(pts.length).fill(null); { const Np = pts.length;
                if (!fan) for (let t = 0; t < Np; t++) edge2D[t] = { k: 0, a: poly2D[t], b: poly2D[(t + 1) % Np] };
                else if (two) { const ol = two.piece.poly2D; for (let t = 0; t < Np; t++) { const m = (t - two.i + Np) % Np; edge2D[t] = { k: 0, a: ol[m], b: ol[(m + 1) % Np] }; } }
                else { const off = three ? three.split[0] : 0, per = Math.ceil(Np / pieces2.length);
                    pieces2.forEach((pc, k) => { const s0 = k * per, s1 = Math.min(Np, s0 + per);
                        for (let i = s0; i < s1; i++) edge2D[(i + off) % Np] = { k, a: pc.poly2D[1 + i - s0], b: pc.poly2D[2 + i - s0] }; }); } }
            const cnt = {}; tags.forEach(t => cnt[t] = (cnt[t] || 0) + 1);
            const tag = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
            const bList = [...loopBars].sort((x, y) => x - y); const tagList = Object.keys(cnt).join('/');
            caps.push({ barEdge: bList[0], bars: bList, cellKey: myCell, tag, label: `CAP ${myCell ? myCell + '-' : ''}B${bList.join('+B')} ${tagList}`,
                closed: true, nonPlanarMM: Math.round(maxOff * 10000) / 10, poly2D, fan, fanPieces: pieces2, capKind, loopV: loop.slice(), tris3D, loop3D: pts, edge2D, seams: [] });
        }
    }
    return caps;
}

// ============================================================
//  CAP SEAM LABELS (Claude 11/27 21:55): every run of cap edges that is glued to one strip piece gets a
//  label "C<cap>.<n>" (cap number = C1, C2... as in Module View, per module) printed on the SAME 3D edge on
//  both the strip and the cap -> shows which strip end each cap edge goes on, and where to line them up. Strip side -> seamLabels (kind 'C'), cap side -> cap.seams.
// ============================================================
function computeCapSeamLabels(bars, solidData, caps, seamLabels) {
    if (!solidData || !solidData.quads || !caps.length) return;
    const quads3 = solidData.quads;
    const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    const occ = new Map(); // 3D edge -> its (single) occurrence on an exported strip piece
    bars.forEach((bar, bi) => (bar.pieces || []).forEach((p, pi) => {
        const [r0, r1] = p.quadRange || [0, 0]; const q3list = p.quadIndices3D || [];
        if (q3list.length !== (r1 - r0)) return;
        for (let qi = r0; qi < r1; qi++) { const q = quads3[q3list[qi - r0]], q2 = bar.quads2D[qi]; if (!q || !q2) continue;
            for (let k = 0; k < 4; k++) { const key = ek(q[k], q[(k + 1) % 4]); if (!occ.has(key)) occ.set(key, { bi, pi, va: q[k], a: q2[k], b: q2[(k + 1) % 4], q2 }); } }
    }));
    const inward = (a, b, ctr, maxOff, f = 0.5) => { const mx = a[0] + (b[0] - a[0]) * f, my = a[1] + (b[1] - a[1]) * f;
        const dx = ctr[0] - mx, dy = ctr[1] - my, dl = Math.max(1e-6, Math.hypot(dx, dy)); const off = Math.min(maxOff, dl * 0.45);
        return [mx + dx / dl * off, my + dy / dl * off]; };
    const capNoInCell = new Map();
    for (const cap of caps) {
        const ck = cap.cellKey || 'all'; const capNo = (capNoInCell.get(ck) || 0) + 1; capNoInCell.set(ck, capNo); let n = 0; cap.capNo = capNo;
        const L = cap.loopV || [], N = L.length; if (N < 3 || !cap.edge2D) continue;
        const pieceOf = L.map((v, t) => { const o = occ.get(ek(v, L[(t + 1) % N])); return o ? `${o.bi}:${o.pi}` : null; });
        let start = pieceOf.findIndex((p, t) => p !== pieceOf[(t - 1 + N) % N]); if (start < 0) start = 0;
        const runs = []; for (let s = 0; s < N; s++) { const t = (start + s) % N;
            if (!runs.length || pieceOf[t] !== runs[runs.length - 1].id) runs.push({ id: pieceOf[t], ts: [] }); runs[runs.length - 1].ts.push(t); }
        if (runs.length > 1 && runs[0].id === runs[runs.length - 1].id) { const last = runs.pop(); runs[0].ts = last.ts.concat(runs[0].ts); }
        for (const run of runs) {
            if (!run.id) continue;
            // pick the edge nearest the run middle (mid, then 1/4 or 3/4 along it) whose strip-side spot is free
            // (no other seam letter within 6 mm, e.g. the N-letter of the same edge); same spot on the cap edge
            const mid = (run.ts.length - 1) / 2, order = run.ts.map((t, j) => [t, Math.abs(j - mid)]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
            let chosen = null;
            search: for (const f of [0.5, 0.25, 0.75]) for (const t of order) { const o = occ.get(ek(L[t], L[(t + 1) % N])), e2 = cap.edge2D[t]; if (!o || !e2) continue;
                const qc = [(o.q2[0][0] + o.q2[1][0] + o.q2[2][0] + o.q2[3][0]) / 4, (o.q2[0][1] + o.q2[1][1] + o.q2[2][1] + o.q2[3][1]) / 4];
                const sp = inward(o.a, o.b, qc, 0.006, o.va === L[t] ? f : 1 - f), sheet = bars[o.bi].sheetIndex;
                const busy = seamLabels.some(sl => sl.sheetIndex === sheet && Math.hypot(sl.x - sp[0], sl.y - sp[1]) < 0.006);
                if (!chosen || !busy) chosen = { t, o, e2, sp, sheet, f }; if (!busy) break search; }
            if (!chosen) continue;
            const text = `C${capNo}.${++n}`;
            seamLabels.push({ sheetIndex: chosen.sheet, x: chosen.sp[0], y: chosen.sp[1], text, kind: 'C', cellKey: bars[chosen.o.bi].cellKey });
            const pc = cap.fan && cap.fanPieces ? cap.fanPieces[chosen.e2.k] : { poly2D: cap.poly2D };
            const ring = pc.poly2D; let cx = 0, cy = 0; ring.forEach(p => { cx += p[0]; cy += p[1]; });
            cap.seams.push({ k: chosen.e2.k, p: inward(chosen.e2.a, chosen.e2.b, [cx / ring.length, cy / ring.length], 0.004, chosen.f), text });
        }
    }
}

// ============================================================
//  CLOSURE CHECK (Claude 11/27): per cell, every 3D edge of the exported strips + caps must be used
//  exactly twice -> the taped unit is a fully closed (watertight) shell. Also counts mesh quads that
//  belong to no bar (would be missing from the strips).
// ============================================================
function computeClosureReport(bars, solidData, caps) {
    const quads3 = solidData.quads;
    const owned = new Set();
    (solidData.barQuadGrids || []).forEach(g => { if (g) g.forEach(r => r.forEach(q => owned.add(q))); });
    let unowned = 0; quads3.forEach((q, i) => { if (q && !owned.has(i)) unowned++; });
    const cells = {};
    const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    const get = (k) => cells[k] || (cells[k] = { edges: new Map(), quads: 0, caps: 0 });
    for (const bar of bars) {
        const C = get(bar.cellKey || 'all');
        for (const p of (bar.pieces || [])) for (const qi of (p.quadIndices3D || [])) {
            const q = quads3[qi]; if (!q) continue; C.quads++;
            for (let k = 0; k < 4; k++) { const e = ek(q[k], q[(k + 1) % 4]); C.edges.set(e, (C.edges.get(e) || 0) + 1); }
        }
    }
    for (const cap of caps) {
        if (!cap.loopV) continue; const C = get(cap.cellKey || 'all'); C.caps++;
        const L = cap.loopV; for (let i = 0; i < L.length; i++) { const e = ek(L[i], L[(i + 1) % L.length]); C.edges.set(e, (C.edges.get(e) || 0) + 1); }
    }
    let totalOpen = 0, totalOver = 0; const out = {};
    for (const [k, C] of Object.entries(cells)) {
        let open = 0, over = 0; for (const n of C.edges.values()) { if (n === 1) open++; else if (n > 2) over++; }
        totalOpen += open; totalOver += over;
        out[k] = { quads: C.quads, caps: C.caps, openEdges: open, overEdges: over, closed: open === 0 && over === 0 };
    }
    return { cells: out, totalOpen, totalOver, unownedQuads: unowned, closed: totalOpen === 0 && totalOver === 0 };
}

function buildUnrolledPatternsSVG(unrolledJson, options = {}) {
    const bars = unrolledJson.bars || [];
    const sheets = unrolledJson.sheets || [];
    const scaleMM = 1000.0; // 1 SVG user unit = 1 mm
    const headerMM = 32.0;
    const padMM = 24.0;

    let maxSheetX = 0.6, maxSheetY = 0.9;
    for (let s = 0; s < sheets.length; s++) {
        const sb = sheets[s].bbox2D;
        if (sb[2] > maxSheetX) maxSheetX = sb[2];
        if (sb[3] > maxSheetY) maxSheetY = sb[3];
    }
    for (let i = 0; i < bars.length; i++) {
        const bb = bars[i].bbox2D;
        if (bb[2] > maxSheetX) maxSheetX = bb[2];
        if (bb[3] > maxSheetY) maxSheetY = bb[3];
    }
    const widthMM = Math.ceil(maxSheetX * scaleMM + padMM);
    const contentHeightMM = Math.ceil(maxSheetY * scaleMM + padMM);
    const totalHeightMM = contentHeightMM + headerMM;

    // Map right-handed sheet (x, y) in meters -> top-down SVG (X, Y) in mm
    const sx = (xm) => (xm * scaleMM).toFixed(2);
    const sy = (ym) => (headerMM + contentHeightMM - ym * scaleMM).toFixed(2);

    const lines = [];
    lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthMM} ${totalHeightMM}" width="${widthMM}mm" height="${totalHeightMM}mm">`);
    lines.push(`  <rect x="0" y="0" width="${widthMM}" height="${totalHeightMM}" fill="#070A10"/>`);
    const sheetInfoStr = sheets.length > 0 ? ` · ${sheets.length} LASER SHEET(S) (${(sheets[0].widthM * 1000).toFixed(0)}×${(sheets[0].heightM * 1000).toFixed(0)}mm)` : '';
    lines.push(`  <text x="24" y="21" fill="#F8FAFC" font-family="Calibri, system-ui, sans-serif" font-size="11" font-weight="700">WFC-FDM UNROLLED PQ BAR PATTERNS — ${unrolledJson.name} · ${unrolledJson.barCount} BARS${sheetInfoStr} · TOTAL AREA ${unrolledJson.totalUnrolledSurfaceAreaM2.toFixed(4)} m²</text>`);

    for (let s = 0; s < sheets.length; s++) {
        const sb = sheets[s].bbox2D;
        const rx = (sb[0] * scaleMM).toFixed(2);
        const ry = (headerMM + contentHeightMM - sb[3] * scaleMM).toFixed(2);
        const rw = ((sb[2] - sb[0]) * scaleMM).toFixed(2);
        const rh = ((sb[3] - sb[1]) * scaleMM).toFixed(2);
        lines.push(`  <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#EC4899" stroke-width="1.2" stroke-dasharray="6,4"/>`);
        const sheetLabel = sheets[s].label || `LASER SHEET #${s + 1} (${((sb[2] - sb[0])).toFixed(2)}m × ${((sb[3] - sb[1])).toFixed(2)}m)`;
        lines.push(`  <text x="${(sb[0] * scaleMM + 6).toFixed(2)}" y="${(headerMM + contentHeightMM - sb[3] * scaleMM + 13).toFixed(2)}" fill="#EC4899" font-family="Consolas, monospace" font-size="9" font-weight="700">${sheetLabel}</text>`);
    }

    const ptKey = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;

    for (let bi = 0; bi < bars.length; bi++) {
        const bar = bars[bi];
        const qs = bar.quads2D;
        const pieces = Array.isArray(bar.pieces) ? bar.pieces : [];
        const cellAttr = bar.cellKey ? ` data-cell="${bar.cellKey}"` : '';
        lines.push(`  <g id="bar-${bar.edgeIndex}" data-edge-index="${bar.edgeIndex}" data-endpoints="${bar.endpoints[0]},${bar.endpoints[1]}"${cellAttr}>`);

        const quadColor = new Array(qs.length).fill('#111927');
        const quadOpacity = new Array(qs.length).fill('0.82');
        for (let pi = 0; pi < pieces.length; pi++) {
            const p = pieces[pi];
            const [r0, r1] = p.quadRange || [0, qs.length];
            for (let qi = r0; qi < r1 && qi < qs.length; qi++) {
                if (p.colorHex) {
                    quadColor[qi] = p.colorHex;
                    quadOpacity[qi] = '0.36';
                }
            }
        }

        const edgeCount = new Map();
        const edgeSegments = new Map();

        for (let qi = 0; qi < qs.length; qi++) {
            const q = qs[qi];
            const ptsAttr = q.map(p => `${sx(p[0])},${sy(p[1])}`).join(' ');
            lines.push(`    <polygon points="${ptsAttr}" fill="${quadColor[qi]}" fill-opacity="${quadOpacity[qi]}" stroke="none"/>`);
            for (let c = 0; c < 4; c++) {
                const pA = q[c], pB = q[(c + 1) % 4];
                const kA = ptKey(pA), kB = ptKey(pB);
                const eKey = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
                edgeCount.set(eKey, (edgeCount.get(eKey) || 0) + 1);
                if (!edgeSegments.has(eKey)) edgeSegments.set(eKey, [pA, pB]);
            }
        }

        // Internal mountain/valley fold lines (count >= 2) and outer laser/knife cut contours (count === 1)
        for (const [eKey, cnt] of edgeCount.entries()) {
            const [pA, pB] = edgeSegments.get(eKey);
            if (cnt === 1) {
                lines.push(`    <line x1="${sx(pA[0])}" y1="${sy(pA[1])}" x2="${sx(pB[0])}" y2="${sy(pB[1])}" stroke="#F8FAFC" stroke-width="1.05" stroke-linecap="round"/>`);
            } else {
                lines.push(`    <line x1="${sx(pA[0])}" y1="${sy(pA[1])}" x2="${sx(pB[0])}" y2="${sy(pB[1])}" stroke="#38BDF8" stroke-width="0.55" stroke-dasharray="2.4,1.8"/>`);
            }
        }

        // Piece labels: "i,j,k-B#-s"
        for (let pi = 0; pi < pieces.length; pi++) {
            const p = pieces[pi];
            if (!p.bbox2D || !p.label) continue;
            const pCx = ((p.bbox2D[0] + p.bbox2D[2]) * 0.5 * scaleMM).toFixed(2);
            const pCy = (headerMM + contentHeightMM - ((p.bbox2D[1] + p.bbox2D[3]) * 0.5) * scaleMM + 2.0).toFixed(2);
            lines.push(`    <text x="${pCx}" y="${pCy}" text-anchor="middle" fill="#F8FAFC" font-family="Consolas, monospace" font-size="6.0" font-weight="700">${p.label}</text>`);
        }

        const bb = bar.bbox2D;
        const lblX = (bb[0] * scaleMM).toFixed(2);
        const lblY = (headerMM + contentHeightMM - bb[1] * scaleMM + 11.0).toFixed(2);
        const cellTag = bar.cellKey ? ` [cell ${bar.cellKey}]` : '';
        lines.push(`    <text x="${lblX}" y="${lblY}" fill="#94A3B8" font-family="Consolas, monospace" font-size="7.5">B${bar.edgeIndex}${cellTag} L=${(bar.centerlineLengthM * 1000).toFixed(0)}mm (${(bar.areaM2 * 1e4).toFixed(1)}cm²)</text>`);
        lines.push(`  </g>`);
    }

    const seamCol = { side: '#FACC15', H: '#FB923C', 'H?': '#FB923C', N: '#F472B6', C: '#22D3EE' };
    for (const sl of (unrolledJson.seamLabels || [])) {
        lines.push(`  <text class="seam-label" x="${sx(sl.x)}" y="${sy(sl.y)}" text-anchor="middle" dominant-baseline="middle" fill="${seamCol[sl.kind] || '#FACC15'}" font-family="Consolas, monospace" font-size="5" font-weight="700">${sl.text}</text>`);
    }
    lines.push(`</svg>`);
    return lines.join('\n') + '\n';
}

// ============================================================
//  LASER SVG (Claude 11/26): white background, no fills. RED = cut, BLUE = score (fold),
//  folds flatter than minFoldDeg are skipped, BLACK text = engrave labels (optional). 1 unit = 1 mm.
// ============================================================


// Claude 11/27 13:30 — single-stroke font for laser ENGRAVING (lines, not filled letters).
// Glyph grid: width 4, cap height 6, baseline y=0 (y up). Lowercase = small caps (0.7 height).
const STROKE_FONT = {
    '0': [[[0,0],[4,0],[4,6],[0,6],[0,0]],[[0,0],[4,6]]],
    '1': [[[1,5],[2,6],[2,0]],[[1,0],[3,0]]],
    '2': [[[0,6],[4,6],[4,3],[0,3],[0,0],[4,0]]],
    '3': [[[0,6],[4,6],[4,0],[0,0]],[[1,3],[4,3]]],
    '4': [[[0,6],[0,3],[4,3]],[[3,6],[3,0]]],
    '5': [[[4,6],[0,6],[0,4],[3,4],[4,3],[4,1],[3,0],[0,0]]],
    '6': [[[4,6],[0,6],[0,0],[4,0],[4,3],[0,3]]],
    '7': [[[0,6],[4,6],[1,0]]],
    '8': [[[0,0],[4,0],[4,6],[0,6],[0,0]],[[0,3],[4,3]]],
    '9': [[[4,3],[0,3],[0,6],[4,6],[4,0],[0,0]]],
    'A': [[[0,0],[0,4],[2,6],[4,4],[4,0]],[[0,3],[4,3]]],
    'B': [[[0,0],[0,6],[3,6],[4,5],[4,4],[3,3],[0,3]],[[3,3],[4,2],[4,1],[3,0],[0,0]]],
    'C': [[[4,6],[0,6],[0,0],[4,0]]],
    'D': [[[0,0],[0,6],[2,6],[4,4],[4,2],[2,0],[0,0]]],
    'E': [[[4,6],[0,6],[0,0],[4,0]],[[0,3],[3,3]]],
    'F': [[[4,6],[0,6],[0,0]],[[0,3],[3,3]]],
    'G': [[[4,6],[0,6],[0,0],[4,0],[4,3],[2,3]]],
    'H': [[[0,0],[0,6]],[[4,0],[4,6]],[[0,3],[4,3]]],
    'I': [[[1,6],[3,6]],[[2,6],[2,0]],[[1,0],[3,0]]],
    'J': [[[4,6],[4,0],[0,0],[0,2]]],
    'K': [[[0,0],[0,6]],[[4,6],[0,3],[4,0]]],
    'L': [[[0,6],[0,0],[4,0]]],
    'M': [[[0,0],[0,6],[2,3],[4,6],[4,0]]],
    'N': [[[0,0],[0,6],[4,0],[4,6]]],
    'O': [[[0,0],[4,0],[4,6],[0,6],[0,0]]],
    'P': [[[0,0],[0,6],[4,6],[4,3],[0,3]]],
    'Q': [[[0,0],[4,0],[4,6],[0,6],[0,0]],[[2,2],[4.5,-1]]],
    'R': [[[0,0],[0,6],[4,6],[4,3],[0,3]],[[1,3],[4,0]]],
    'S': [[[4,6],[0,6],[0,3],[4,3],[4,0],[0,0]]],
    'T': [[[0,6],[4,6]],[[2,6],[2,0]]],
    'U': [[[0,6],[0,0],[4,0],[4,6]]],
    'V': [[[0,6],[2,0],[4,6]]],
    'W': [[[0,6],[1,0],[2,3],[3,0],[4,6]]],
    'X': [[[0,0],[4,6]],[[0,6],[4,0]]],
    'Y': [[[0,6],[2,3],[4,6]],[[2,3],[2,0]]],
    'Z': [[[0,6],[4,6],[0,0],[4,0]]],
    ',': [[[2,0.6],[1.4,-1]]],
    '.': [[[2,0],[2,0.5]]],
    '-': [[[0.5,3],[3.5,3]]],
    '_': [[[0,0],[4,0]]],
    '+': [[[0,3],[4,3]],[[2,1],[2,5]]],
    '>': [[[0,5],[4,3],[0,1]]],
    '<': [[[4,5],[0,3],[4,1]]],
    '/': [[[0,0],[4,6]]],
    '|': [[[2,-1],[2,7]]],
    '(': [[[3,6],[1,4],[1,2],[3,0]]],
    ')': [[[1,6],[3,4],[3,2],[1,0]]],
    ':': [[[2,1],[2,1.5]],[[2,4],[2,4.5]]],
    '·': [[[2,2.8],[2,3.3]]],
    '#': [[[1,0],[1,6]],[[3,0],[3,6]],[[0,2],[4,2]],[[0,4],[4,4]]]
};
// Returns polylines in the caller's coordinates (y DOWN, like the SVG layout), text centred on (cx, cy).
// size = SVG font-size (mm); cap height = 0.75 * size.
function strokeTextLines(str, cx, cy, size) {
    const capH = size * 0.75, k = capH / 6, adv = 6 * k;
    const glyphs = [];
    for (const ch of String(str)) {
        const up = ch.toUpperCase(); const small = ch !== up && STROKE_FONT[up];
        const g = STROKE_FONT[ch] || STROKE_FONT[up] || null;
        glyphs.push({ g, sy: small ? 0.7 : 1 });
    }
    const W = glyphs.length * adv - 2 * k;
    const x0 = cx - W / 2, y0 = cy + capH / 2; // baseline (y down)
    const out = [];
    glyphs.forEach((gl, i) => {
        if (!gl.g) return;
        for (const stroke of gl.g) out.push(stroke.map(([gx, gy]) => [x0 + i * adv + gx * k, y0 - gy * k * gl.sy]));
    });
    return out;
}

// Claude 11/27 13:00 — SHEET PACKING for the laser SVG (A4 / A3 / custom).
// Every strip piece and end cap becomes one item; each item is turned to the angle with the smallest
// bounding box (5° steps), then packed per MODULE (cell) with a MaxRects packer (0/90°). Modules never share a sheet.
function packLaserItemsMM(items, sheet) {
    const SW = sheet.w, SH = sheet.h, M = sheet.margin, G = sheet.gap;
    const IW = SW - 2 * M, IH = SH - 2 * M;
    const rot = (p, c, s) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
    // 1) best angle per item
    for (const it of items) {
        let best = null;
        for (let a = 0; a < 180; a += 5) {
            const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const p of it.pts) { const q = rot(p, c, s); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
            const area = (x1 - x0) * (y1 - y0);
            if (!best || area < best.area - 1e-9) best = { area, c, s, x0, y0, w: x1 - x0, h: y1 - y0 };
        }
        it.fit = best;
    }
    // 2) MaxRects (best short side fit) per module
    const sheets = [], oversize = [];
    const byCell = new Map();
    for (const it of items) { const k = it.cell || 'all'; if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(it); }
    const cellKeys = [...byCell.keys()].sort();
    for (const cell of cellKeys) {
        const list = byCell.get(cell).sort((a, b) => b.fit.area - a.fit.area);
        const mine = [];
        const newSheet = () => { const sh = { cell, free: [{ x: 0, y: 0, w: IW + G, h: IH + G }], items: [], w: SW, h: SH }; mine.push(sh); return sh; };
        const place = (sh, it) => {
            let best = null;
            for (const turn of [false, true]) {
                const w = (turn ? it.fit.h : it.fit.w) + G, h = (turn ? it.fit.w : it.fit.h) + G;
                for (const f of sh.free) if (w <= f.w + 1e-6 && h <= f.h + 1e-6) {
                    const ss = Math.min(f.w - w, f.h - h), ls = Math.max(f.w - w, f.h - h);
                    if (!best || ss < best.ss || (ss === best.ss && ls < best.ls)) best = { x: f.x, y: f.y, w, h, turn, ss, ls };
                }
            }
            if (!best) return false;
            const r = best; const nf = [];
            for (const f of sh.free) {
                if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) { nf.push(f); continue; }
                if (r.x > f.x) nf.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
                if (r.x + r.w < f.x + f.w) nf.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
                if (r.y > f.y) nf.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
                if (r.y + r.h < f.y + f.h) nf.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
            }
            sh.free = nf.filter((a, i) => !nf.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)));
            sh.items.push({ it, x: M + r.x, y: M + r.y, turn: r.turn });
            return true;
        };
        for (const it of list) {
            const fits = (it.fit.w <= IW && it.fit.h <= IH) || (it.fit.h <= IW && it.fit.w <= IH);
            if (!fits) { const sh = { cell, free: [], items: [{ it, x: M, y: M, turn: false }], w: it.fit.w + 2 * M, h: it.fit.h + 2 * M, oversize: true }; mine.push(sh); oversize.push(it.name || cell); continue; }
            let ok = false;
            for (const sh of mine) if (!sh.oversize && place(sh, it)) { ok = true; break; }
            if (!ok) place(newSheet(), it);
        }
        mine.forEach((sh, i) => { sh.index = i + 1; sh.count = mine.length; });
        sheets.push(...mine);
    }
    // 3) transform: item point -> sheet point (mm, y down)
    for (const sh of sheets) for (const pl of sh.items) {
        const f = pl.it.fit;
        pl.map = (p) => { let q = rot(p, f.c, f.s); q = [q[0] - f.x0, q[1] - f.y0]; if (pl.turn) q = [f.h - q[1], q[0]]; return [pl.x + q[0], pl.y + q[1]]; };
    }
    return { sheets, oversize };
}

// ============================================================
//  TAPE TABS (Claude 11/29): short trapezoid flaps on ONE side of each glued edge, for taping.
//  it.tabSegs = cut segments that get tabs ({a, b, ref}: ref = point inside the piece). The run of tab
//  edges is chained, split at every score (fold) line end and at corners > 30 deg -> a tab never crosses a
//  fold, so it folds with its piece. On each run: tabs of T.len mm, >= T.gap mm apart (spread evenly),
//  T.depth deep, 2 mm clear of the run ends. Gaps between tabs stay cut lines.
//  Output: it.tabCut (outer outline, cut), it.tabFold (hinge line, fold), extra it.cut, it.pts.
// ============================================================
function addTapeTabs(it, T) {
    const segs = it.tabSegs || []; if (!segs.length) return;
    const LEN = T.len, GAP = T.gap ?? 15, D = T.depth, END = T.end ?? 2;
    const kk = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
    const stop = new Set(); for (const [a, b] of it.score) { stop.add(kk(a)); stop.add(kk(b)); }
    for (const sg of segs) { const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], l = Math.hypot(dx, dy) || 1; let n = [-dy / l, dx / l];
        const mx = (sg.a[0] + sg.b[0]) / 2, my = (sg.a[1] + sg.b[1]) / 2; if (n[0] * (sg.ref[0] - mx) + n[1] * (sg.ref[1] - my) > 0) n = [-n[0], -n[1]]; sg.n = n; }
    const adj = new Map(); segs.forEach((sg, i) => { for (const p of [sg.a, sg.b]) { const k = kk(p); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
    const used = new Array(segs.length).fill(false);
    const runs = [];
    const walk = (start) => { // returns {pts, ns} from a start segment, extended both ways
        used[start] = true; let pts = [segs[start].a, segs[start].b], ns = [segs[start].n];
        for (const dir of [1, -1]) {
            for (let g = 0; g < 100000; g++) { const end = dir > 0 ? pts[pts.length - 1] : pts[0]; const ke = kk(end);
                const nx = (adj.get(ke) || []).filter(j => !used[j]); if (nx.length !== 1) break; const sg = segs[nx[0]]; used[nx[0]] = true;
                const other = kk(sg.a) === ke ? sg.b : sg.a;
                if (dir > 0) { pts.push(other); ns.push(sg.n); } else { pts.unshift(other); ns.unshift(sg.n); } }
        }
        return { pts, ns };
    };
    for (let i = 0; i < segs.length; i++) if (!used[i]) {
        // start from a chain end if there is one
        let s0 = i; { const ends = segs.map((_, j) => j).filter(j => !used[j] && [segs[j].a, segs[j].b].some(p => (adj.get(kk(p)) || []).length === 1)); if (ends.length) s0 = ends[0]; }
        const ch = walk(s0);
        // split at fold-line ends and sharp corners
        let cur = { pts: [ch.pts[0]], ns: [] };
        for (let j = 0; j < ch.ns.length; j++) {
            cur.pts.push(ch.pts[j + 1]); cur.ns.push(ch.ns[j]);
            const last = j === ch.ns.length - 1;
            const brk = !last && (stop.has(kk(ch.pts[j + 1])) || (ch.ns[j][0] * ch.ns[j + 1][0] + ch.ns[j][1] * ch.ns[j + 1][1]) < Math.cos(30 * Math.PI / 180));
            if (brk || last) { runs.push(cur); cur = { pts: [ch.pts[j + 1]], ns: [] }; }
        }
    }
    it.tabCut = it.tabCut || []; it.tabFold = it.tabFold || [];
    for (const r of runs) {
        const P = r.pts, N = r.ns, cum = [0]; for (let j = 0; j < N.length; j++) cum.push(cum[j] + Math.hypot(P[j + 1][0] - P[j][0], P[j + 1][1] - P[j][1]));
        const Lc = cum[cum.length - 1];
        const at = (s) => { let j = 0; while (j < N.length - 1 && cum[j + 1] < s) j++; const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
            return { p: [P[j][0] + (P[j + 1][0] - P[j][0]) * t, P[j][1] + (P[j + 1][1] - P[j][1]) * t], j }; };
        const vn = (j) => { const a = N[j - 1], b = N[j]; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
        const path = (sA, sB) => { const A = at(sA), B = at(sB); const out = [{ p: A.p, n: N[A.j] }]; for (let j = A.j + 1; j <= B.j; j++) out.push({ p: P[j], n: vn(j) }); out.push({ p: B.p, n: N[B.j] }); return out; };
        const avail = Lc - 2 * END;
        const iv = [];
        if (avail >= Math.max(6, D * 1.2)) {
            if (avail <= LEN + GAP) { const l = Math.min(LEN, avail); iv.push([(Lc - l) / 2, (Lc + l) / 2]); }
            else { const n = Math.max(1, Math.floor((avail + GAP) / (LEN + GAP))); const g = n > 1 ? (avail - n * LEN) / (n - 1) : 0; const s0 = n > 1 ? END : (Lc - LEN) / 2;
                for (let k = 0; k < n; k++) iv.push([s0 + k * (LEN + g), s0 + k * (LEN + g) + LEN]); }
        }
        let s = 0;
        const cutTo = (sB) => { if (sB - s > 1e-6) { const pp = path(s, sB); for (let j = 0; j < pp.length - 1; j++) it.cut.push([pp[j].p, pp[j + 1].p]); } };
        for (const [a, b] of iv) {
            cutTo(a);
            const base = path(a, b).map(x => x.p);
            const ins = Math.min(D * 0.7, (b - a) * 0.3);
            const outer = path(a + ins, b - ins).map(x => [x.p[0] + x.n[0] * D, x.p[1] + x.n[1] * D]);
            it.tabFold.push(base);
            it.tabCut.push([base[0], ...outer, base[base.length - 1]]);
            it.pts.push(...outer);
            s = b;
        }
        cutTo(Lc);
    }
    delete it.tabSegs;
}

// ============================================================
//  LABELS INSIDE THE PIECE (Claude 11/29): piece names AND seam letters. Each label box (single-stroke width,
//  + 1 mm margin) must lie fully inside its piece, must not overlap another label of the piece and (if at all
//  possible) must not cross a fold line. Seam letters stay as close as possible to their edge spot (ring
//  search around it, horizontal or along the piece); names go near the piece middle, along the long axis.
//  Shrinks the text if nothing fits. Works in sheet coordinates (after packing).
//  Sets t.placed = { p (sheet mm, without the sheet x offset), size, rot (deg) }.
// ============================================================
function fitLabelInside(t, it, map) {
    const polys = (it.region || []).map(poly => poly.map(map)); if (!polys.length) return;
    const folds = it.score.map(([a, b]) => [map(a), map(b)]);
    const boxes = it._labelBoxes || (it._labelBoxes = []);
    const all = polys.flat(); let cx = 0, cy = 0; all.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= all.length; cy /= all.length;
    let sxx = 0, syy = 0, sxy = 0; all.forEach(p => { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); // long axis
    const distSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-12; let u = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2; u = Math.max(0, Math.min(1, u)); return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy); };
    const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j];
        if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    const onPolyEdge = (pt, poly) => poly.some((a, i) => distSeg(pt, a, poly[(i + 1) % poly.length]) < 0.05);
    const inside = (pt) => polys.some(poly => inPoly(pt, poly) || (polys.length > 1 && onPolyEdge(pt, poly)));
    const segX = (p1, p2, p3, p4) => { const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        return d(p1, p2, p3) * d(p1, p2, p4) < 0 && d(p3, p4, p1) * d(p3, p4, p2) < 0; };
    // outline edges of the piece (edges used once by the region polygons): the label box must not cross any
    // (catches thin slits, e.g. the gap of a 3-face / fan cap, that point probes miss)
    const bnd = []; { const kq = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`, cnt = new Map();
        for (const poly of polys) poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; const A = kq(a), B = kq(b); if (A === B) return; const k = A < B ? `${A}|${B}` : `${B}|${A}`; const e = cnt.get(k); if (e) e.n++; else cnt.set(k, { n: 1, a, b }); });
        for (const e of cnt.values()) if (e.n === 1) bnd.push([e.a, e.b]); }
    const boxHit = (A, B) => A.some(p => inPoly(p, B)) || B.some(p => inPoly(p, A)) || A.some((p, i) => B.some((q, j) => segX(p, A[(i + 1) % 4], q, B[(j + 1) % 4])));
    const seam = t.kind === 'seam';
    let cand;
    if (seam) { const a0 = map(t.p); cand = [a0];
        for (let r = 1; r <= 25; r += 1) for (let k = 0; k < 16; k++) { const th = k * Math.PI / 8; cand.push([a0[0] + r * Math.cos(th), a0[1] + r * Math.sin(th)]); } }
    else { const cents = polys.map(poly => { let x = 0, y = 0; poly.forEach(p => { x += p[0]; y += p[1]; }); return [x / poly.length, y / poly.length]; });
        cand = [[cx, cy], ...cents]; for (let i = 0; i + 1 < cents.length; i++) cand.push([(cents[i][0] + cents[i + 1][0]) / 2, (cents[i][1] + cents[i + 1][1]) / 2]);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; all.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
        for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) cand.push([x0 + (x1 - x0) * i / 16, y0 + (y1 - y0) * j / 16]);
        cand.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy)); }
    const angs = seam ? [0, ang, ang + Math.PI / 2] : [ang, ang + Math.PI / 2, ang + Math.PI / 4, ang - Math.PI / 4];
    const n = [...String(t.s)].length;
    const sizes = [1, 0.85, 0.7, 0.55, 0.45, 0.35].map(f => t.size * f);
    for (const strict of [true, false]) for (const size of sizes) for (const p of cand) for (const a0 of angs) {
        let rot = a0; while (rot > Math.PI / 2) rot -= Math.PI; while (rot <= -Math.PI / 2) rot += Math.PI;
        const capH = 0.75 * size, hw = (n * capH) / 2 + 1, hh = capH / 2 + 1; const c = Math.cos(rot), s = Math.sin(rot);
        const box = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [p[0] + u * c - v * s, p[1] + u * s + v * c]);
        const probe = box.concat([[p[0], p[1]]], box.map((q, i) => { const r = box[(i + 1) % 4]; return [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]; }));
        if (!probe.every(inside)) continue;
        if (bnd.some(([e0, e1]) => box.some((q, i) => segX(q, box[(i + 1) % 4], e0, e1)) || segX(box[0], box[2], e0, e1) || segX(box[1], box[3], e0, e1))) continue;
        if (boxes.some(B => boxHit(box, B))) continue;
        if (strict && folds.some(([f0, f1]) => box.some((q, i) => segX(q, box[(i + 1) % 4], f0, f1)))) continue;
        t.placed = { p, size: Math.round(size * 100) / 100, rot: rot * 180 / Math.PI };
        boxes.push(box);
        return;
    }
}

function buildPackedLaserSVG(unrolledJson, options, minFoldDeg, showLabels) {
    const S = 1000; // m -> mm, y flipped like the old layout
    const P = (p) => [p[0] * S, -p[1] * S];
    const ptKey = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
    const items = []; let skipped = 0;
    const pieceItems = [];
    const TAB = options.tabs || (options.sheet && options.sheet.tabs) || null; // Claude 11/29 tape tabs {len, gap, depth} mm
    const tabsOn = !!(TAB && TAB.depth > 0 && TAB.len > 0);
    // Claude 11/30: engraved text sizes (mm, SVG font-size; letter height = 0.75 x). Still shrinks to fit a piece (down to 35%).
    const TX = Object.assign({ name: 4.5, seam: 4, cap: 3 }, options.text || (options.sheet && options.sheet.text) || {});
    for (const bar of (unrolledJson.bars || [])) {
        const qs = bar.quads2D || [];
        const cnt = new Map();
        for (const q of qs) for (let c = 0; c < 4; c++) { const kA = ptKey(q[c]), kB = ptKey(q[(c + 1) % 4]); const k = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
        const pieces = (bar.pieces && bar.pieces.length) ? bar.pieces : [{ quadRange: [0, qs.length], label: `B${bar.edgeIndex}` }];
        for (const pc of pieces) {
            const [r0, r1] = pc.quadRange || [0, qs.length];
            const it = { cell: bar.cellKey || 'all', name: pc.label, cut: [], score: [], polys: [], texts: [], pts: [], quads: [] };
            const done = new Set();
            for (let qi = r0; qi < r1 && qi < qs.length; qi++) {
                const q = qs[qi]; it.quads.push(q);
                for (let c = 0; c < 4; c++) {
                    const a = q[c], b = q[(c + 1) % 4], kA = ptKey(a), kB = ptKey(b); const k = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
                    it.pts.push(P(a));
                    if (done.has(k)) continue; done.add(k);
                    const n = cnt.get(k);
                    if (n === 1) {
                        if (tabsOn && bar.tabEdges && bar.tabEdges.has(k)) { const qc = [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
                            (it.tabSegs || (it.tabSegs = [])).push({ a: P(a), b: P(b), ref: P(qc) }); continue; }
                        it.cut.push([P(a), P(b)]); continue; }
                    const deg = bar.foldDeg ? bar.foldDeg[k] : undefined;
                    if (deg !== undefined && deg < minFoldDeg) { skipped++; continue; }
                    it.score.push([P(a), P(b)]);
                }
            }
            if (!it.pts.length) continue;
            if (tabsOn) addTapeTabs(it, TAB);
            it.region = it.quads.map(q => q.map(P));
            if (showLabels && pc.label && pc.bbox2D) it.texts.push({ p: P([(pc.bbox2D[0] + pc.bbox2D[2]) / 2, (pc.bbox2D[1] + pc.bbox2D[3]) / 2]), s: pc.label, size: TX.name, kind: 'name', fit: true });
            items.push(it); pieceItems.push(it);
        }
    }
    // seam letters -> the piece whose quad contains them (else nearest piece)
    const inQuad = (pt, q) => { let sgn = 0; for (let c = 0; c < 4; c++) { const a = q[c], b = q[(c + 1) % 4]; const cr = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]); if (Math.abs(cr) < 1e-12) continue; const s = Math.sign(cr); if (sgn && s !== sgn) return false; sgn = s; } return true; };
    if (showLabels) for (const sl of (unrolledJson.seamLabels || [])) {
        const pt = [sl.x, sl.y];
        let host = pieceItems.find(it => it.quads.some(q => inQuad(pt, q)));
        if (!host) { let bd = Infinity; const pm = P(pt); for (const it of pieceItems) for (const p of it.pts) { const d = Math.hypot(p[0] - pm[0], p[1] - pm[1]); if (d < bd) { bd = d; host = it; } } }
        if (host) host.texts.push({ p: P(pt), s: sl.text, size: TX.seam, kind: 'seam', fit: true });
    }
    // caps
    const caps = options.caps === false ? [] : (unrolledJson.endCaps || []);
    for (const cap of caps) {
        const parts = (cap.fan && cap.fanPieces) ? cap.fanPieces.map((fp, k) => ({ k, poly: fp.poly2D, folds: fp.folds2D,
            label: cap.capKind === 'L' ? `${cap.label} L-fold` : cap.capKind === 'P' ? `${cap.label} 3-face` : `${cap.label}${cap.fanPieces.length > 1 ? ` ${k + 1}/${cap.fanPieces.length}` : ''} bent${cap.nonPlanarMM}mm` }))
            : [{ k: 0, poly: cap.poly2D, folds: [], label: cap.label }];
        for (const pt of parts) {
            const it = { cell: cap.cellKey || 'all', name: pt.label, cut: [], score: [], polys: [pt.poly.map(P)], texts: [], pts: pt.poly.map(P), region: [pt.poly.map(P)] };
            // Claude 11/29: short engraved cap name (the long one stays the object name): C<no> cell-B<bars> + kind
            { const nP = (cap.fanPieces || []).length; const kind = cap.capKind === 'L' ? ' L-fold' : cap.capKind === 'P' ? ' 3-face' : cap.fan ? `${nP > 1 ? ` ${pt.k + 1}/${nP}` : ''} bent` : '';
              pt.short = `C${cap.capNo || '?'} ${cap.cellKey ? cap.cellKey + '-' : ''}B${(cap.bars || [cap.barEdge]).join('+B')}${kind}`; }
            for (const f of (pt.folds || [])) { if (f.deg < minFoldDeg) { skipped++; continue; } it.score.push([P(f.a), P(f.b)]); }
            if (tabsOn) { // Claude 11/29: cap edges glued to strips get the tab (strip side has none); polygon -> segments
                const kk = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
                const glued = new Set(); for (const e of (cap.edge2D || [])) if (e && e.k === pt.k) { const a = kk(e.a), b = kk(e.b); glued.add(a < b ? `${a}|${b}` : `${b}|${a}`); }
                let ax = 0, ay = 0; pt.poly.forEach(p => { ax += p[0]; ay += p[1]; }); const ref = P([ax / pt.poly.length, ay / pt.poly.length]);
                it.polys = []; it.tabSegs = [];
                for (let i = 0; i < pt.poly.length; i++) { const a = pt.poly[i], b = pt.poly[(i + 1) % pt.poly.length]; const A = kk(a), B = kk(b); const key = A < B ? `${A}|${B}` : `${B}|${A}`;
                    if (glued.has(key)) it.tabSegs.push({ a: P(a), b: P(b), ref }); else it.cut.push([P(a), P(b)]); }
                addTapeTabs(it, TAB);
            }
            if (showLabels) { let ax = 0, ay = 0; it.pts.forEach(p => { ax += p[0]; ay += p[1]; }); it.texts.push({ p: [ax / it.pts.length, ay / it.pts.length], s: pt.short || pt.label, size: TX.cap, kind: 'name', fit: true });
                for (const sm of (cap.seams || [])) if (sm.k === pt.k) it.texts.push({ p: P(sm.p), s: sm.text, size: TX.seam, kind: 'seam', fit: true }); }
            items.push(it);
        }
    }
    const sh = options.sheet;
    const { sheets, oversize } = packLaserItemsMM(items, { w: sh.w, h: sh.h, margin: sh.margin ?? 10, gap: sh.gap ?? 5 });
    if (options.out) { options.out.sheets = sheets.length; options.out.oversize = oversize; options.out.tabs = items.reduce((n, it) => n + (it.tabCut ? it.tabCut.length : 0), 0); }
    // sheets side by side
    const SP = 20; let ox = 0; const cut = [], score = [], text = [], seamText = [], frames = [], tabCut = [], tabFold = [];
    const f3 = (v) => v.toFixed(3);
    let Hmax = 0;
    for (const s of sheets) {
        frames.push(`    <rect x="${f3(ox)}" y="0" width="${f3(s.w)}" height="${f3(s.h)}"/>`);
        text.push(`    <text x="${f3(ox + 4)}" y="${f3(s.h - 3)}" font-size="4">module ${s.cell} · sheet ${s.index}/${s.count}${s.oversize ? ' · OVERSIZE' : ''}</text>`);
        if (options.geom) (options.geom.sheets || (options.geom.sheets = [])).push({ cell: s.cell, index: s.index, count: s.count, x: ox, w: s.w, h: s.h, oversize: !!s.oversize });
        for (const pl of s.items) {
            const m = (p) => { const q = pl.map(p); return [ox + q[0], q[1]]; };
            for (const kind of ['seam', 'name']) for (const t of pl.it.texts) if (t.fit && !t.placed && (t.kind === kind)) fitLabelInside(t, pl.it, (p) => pl.map(p)); // seam letters first (near their edge), then the name
            if (options.geom) { // Claude 11/27: same geometry for the Rhino .3dm export (mm, y down); cut lines chained into polylines
                const G = options.geom, cell = s.cell, name = pl.it.name || cell;
                const segs = pl.it.cut.map(([a, b]) => [m(a), m(b)]);
                const kk = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
                const adj = new Map(); segs.forEach((sg, i) => { for (const e of [0, 1]) { const k = kk(sg[e]); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
                const used = new Array(segs.length).fill(false);
                for (let i0 = 0; i0 < segs.length; i0++) { if (used[i0]) continue; used[i0] = true;
                    const line = [segs[i0][0], segs[i0][1]];
                    for (let guard = 0; guard < 100000; guard++) { const last = line[line.length - 1];
                        const nx = (adj.get(kk(last)) || []).find(j => !used[j]); if (nx === undefined) break; used[nx] = true;
                        const sg = segs[nx]; line.push(kk(sg[0]) === kk(last) ? sg[1] : sg[0]); }
                    (G.cut || (G.cut = [])).push({ cell, name, pts: line }); }
                for (const poly of pl.it.polys) { const q = poly.map(m); q.push(q[0]); (G.cut || (G.cut = [])).push({ cell, name, pts: q }); }
                for (const [a, b] of pl.it.score) (G.score || (G.score = [])).push({ cell, name, pts: [m(a), m(b)] });
                for (const ln of (pl.it.tabCut || [])) (G.tabCut || (G.tabCut = [])).push({ cell, name, pts: ln.map(m) });
                for (const ln of (pl.it.tabFold || [])) (G.tabFold || (G.tabFold = [])).push({ cell, name, pts: ln.map(m) });
                for (const t of pl.it.texts) (G.text || (G.text = [])).push({ cell, s: t.s, p: t.placed ? [ox + t.placed.p[0], t.placed.p[1]] : m(t.p), size: t.placed ? t.placed.size : t.size, rot: t.placed ? t.placed.rot : 0, fitted: t.fit ? !!t.placed : undefined, kind: t.kind || 'name' });
            }
            for (const [a, b] of pl.it.cut) { const A = m(a), B = m(b); cut.push(`    <line x1="${f3(A[0])}" y1="${f3(A[1])}" x2="${f3(B[0])}" y2="${f3(B[1])}"/>`); }
            for (const poly of pl.it.polys) cut.push(`    <polygon points="${poly.map(p => { const q = m(p); return `${f3(q[0])},${f3(q[1])}`; }).join(' ')}"/>`);
            for (const ln of (pl.it.tabCut || [])) tabCut.push(`    <polyline points="${ln.map(p => { const q = m(p); return `${f3(q[0])},${f3(q[1])}`; }).join(' ')}"/>`);
            for (const ln of (pl.it.tabFold || [])) tabFold.push(`    <polyline points="${ln.map(p => { const q = m(p); return `${f3(q[0])},${f3(q[1])}`; }).join(' ')}"/>`);
            for (const [a, b] of pl.it.score) { const A = m(a), B = m(b); score.push(`    <line x1="${f3(A[0])}" y1="${f3(A[1])}" x2="${f3(B[0])}" y2="${f3(B[1])}"/>`); }
            for (const t of pl.it.texts) { const q = t.placed ? [ox + t.placed.p[0], t.placed.p[1]] : m(t.p), sz = t.placed ? t.placed.size : t.size, rt = t.placed && t.placed.rot ? ` transform="rotate(${f3(t.placed.rot)} ${f3(q[0])} ${f3(q[1])})"` : '';
                (t.kind === 'seam' ? seamText : text).push(`    <text x="${f3(q[0])}" y="${f3(q[1])}" font-size="${sz}" text-anchor="middle" dominant-baseline="middle"${rt}>${t.s}</text>`); }
        }
        ox += s.w + SP; Hmax = Math.max(Hmax, s.h);
    }
    const W = Math.max(1, Math.ceil(ox - SP)), H = Math.ceil(Hmax);
    const L = [];
    L.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    L.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm">`);
    const cl = unrolledJson.closure;
    if (cl && cl.cells) L.push(`  <!-- CLOSURE: ${Object.entries(cl.cells).map(([k, c]) => `${k}: ${c.closed ? 'CLOSED' : `OPEN ${c.openEdges} edges / ${c.overEdges} over`}`).join(' | ')} -->`);
    L.push(`  <!-- LASER packed: ${sheets.length} sheet(s) ${sh.w}x${sh.h}mm, margin ${sh.margin ?? 10}, gap ${sh.gap ?? 5}. red=cut, blue=score (folds < ${minFoldDeg} deg skipped: ${skipped}), black=engrave, grey=sheet outline (do not cut). 1 unit = 1 mm -->`);
    L.push(`  <g id="SHEETS" fill="none" stroke="#999999" stroke-width="0.1">`); L.push(...frames); L.push(`  </g>`);
    L.push(`  <g id="CUT" fill="none" stroke="#FF0000" stroke-width="0.1">`); L.push(...cut); L.push(`  </g>`);
    L.push(`  <g id="SCORE" fill="none" stroke="#0000FF" stroke-width="0.1">`); L.push(...score); L.push(`  </g>`);
    if (tabCut.length) { L.push(`  <!-- TAPE TABS ${TAB.len}mm long, ${TAB.gap}mm apart, ${TAB.depth}mm deep: TAB_CUT = cut (magenta), TAB_FOLD = score/fold (cyan) -->`);
        L.push(`  <g id="TAB_CUT" fill="none" stroke="#FF00FF" stroke-width="0.1">`); L.push(...tabCut); L.push(`  </g>`);
        L.push(`  <g id="TAB_FOLD" fill="none" stroke="#00FFFF" stroke-width="0.1">`); L.push(...tabFold); L.push(`  </g>`); }
    L.push(`  <g id="ENGRAVE_NAME" fill="#000000" stroke="none" font-family="Arial, sans-serif">`); L.push(...text); L.push(`  </g>`);
    L.push(`  <g id="ENGRAVE_SEAM" fill="#00A000" stroke="none" font-family="Arial, sans-serif">`); L.push(...seamText); L.push(`  </g>`);
    L.push(`</svg>`);
    return L.join('\n') + '\n';
}

function buildUnrolledPatternsLaserSVG(unrolledJson, options = {}) {
    const minFoldDeg = Number.isFinite(options.minFoldDeg) ? options.minFoldDeg : 5;
    const showLabels = options.labels !== false;
    if (options.sheet && options.sheet.w > 0 && options.sheet.h > 0) return buildPackedLaserSVG(unrolledJson, options, minFoldDeg, showLabels);
    const bars = unrolledJson.bars || [];
    const scaleMM = 1000.0, padMM = 10.0;
    let maxX = 0.01, maxY = 0.01;
    for (const b of bars) { if (b.bbox2D[2] > maxX) maxX = b.bbox2D[2]; if (b.bbox2D[3] > maxY) maxY = b.bbox2D[3]; }
    // lay out end caps in rows above the strips
    const caps = options.caps === false ? [] : (unrolledJson.endCaps || []);
    const capPlaced = [];
    { let cx = 0.005, cy = maxY + 0.02, rowH = 0; const rowW = Math.max(maxX, 0.3);
      const capItems = [];
      for (const cap of caps) {
        if (cap.fan && cap.fanPieces) cap.fanPieces.forEach((fp, k) => capItems.push({ cap, k, poly: fp.poly2D, folds: fp.folds2D,
            label: cap.capKind === 'L' ? `${cap.label} L-fold` : cap.capKind === 'P' ? `${cap.label} 3-face (fold to a point)` : `${cap.label}${cap.fanPieces.length > 1 ? ` ${k + 1}/${cap.fanPieces.length}` : ''} bent${cap.nonPlanarMM}mm` }));
        else capItems.push({ cap, k: 0, poly: cap.poly2D, folds: [], label: cap.label });
      }
      for (const it of capItems) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        it.poly.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
        const w = x1 - x0, h = y1 - y0;
        if (cx + w > rowW && cx > 0.005) { cx = 0.005; cy += rowH + 0.012; rowH = 0; }
        const mv = p => [p[0] - x0 + cx, p[1] - y0 + cy];
        let lc = [cx + w / 2, cy + h / 2];
        if (it.folds.length || it.cap.fan) { const q = it.poly.slice(1); let ax = 0, ay = 0; q.forEach(p => { ax += p[0]; ay += p[1]; });
            lc = mv([ax / q.length * 0.55, ay / q.length * 0.55]); }
        capPlaced.push({ cap: it.cap, label: it.label, pts: it.poly.map(mv), folds: it.folds.map(f => ({ a: mv(f.a), b: mv(f.b), deg: f.deg })), c: lc,
            seams: (it.cap.seams || []).filter(sm => sm.k === it.k).map(sm => ({ p: mv(sm.p), text: sm.text })) });
        cx += w + 0.008; rowH = Math.max(rowH, h); if (cx > maxX) maxX = cx; }
      if (caps.length) maxY = cy + rowH + 0.005; }
    const W = Math.ceil(maxX * scaleMM + padMM), H = Math.ceil(maxY * scaleMM + padMM);
    const sx = (x) => (x * scaleMM).toFixed(3);
    const sy = (y) => (H - y * scaleMM).toFixed(3);
    const ptKey = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
    const cut = [], score = [], text = [];
    let skipped = 0;
    for (const bar of bars) {
        const qs = bar.quads2D || [];
        const cnt = new Map(), seg = new Map();
        for (const q of qs) for (let c = 0; c < 4; c++) {
            const a = q[c], b = q[(c + 1) % 4], kA = ptKey(a), kB = ptKey(b);
            const k = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
            cnt.set(k, (cnt.get(k) || 0) + 1); if (!seg.has(k)) seg.set(k, [a, b]);
        }
        for (const [k, n] of cnt.entries()) {
            const [a, b] = seg.get(k);
            const ln = `    <line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}"/>`;
            if (n === 1) { cut.push(ln); continue; }
            const deg = bar.foldDeg ? bar.foldDeg[k] : undefined;
            if (deg !== undefined && deg < minFoldDeg) { skipped++; continue; }
            score.push(ln);
        }
        if (showLabels) for (const p of (bar.pieces || [])) {
            if (!p.bbox2D || !p.label) continue;
            text.push(`    <text x="${sx((p.bbox2D[0] + p.bbox2D[2]) / 2)}" y="${sy((p.bbox2D[1] + p.bbox2D[3]) / 2)}" font-size="4" text-anchor="middle" dominant-baseline="middle">${p.label}</text>`);
        }
    }
    for (const cp of capPlaced) {
        cut.push(`    <polygon points="${cp.pts.map(p => `${sx(p[0])},${sy(p[1])}`).join(' ')}"/>`);
        for (const f of (cp.folds || [])) {
            if (f.deg < minFoldDeg) { skipped++; continue; }
            score.push(`    <line x1="${sx(f.a[0])}" y1="${sy(f.a[1])}" x2="${sx(f.b[0])}" y2="${sy(f.b[1])}"/>`);
        }
        if (showLabels) {
            text.push(`    <text x="${sx(cp.c[0])}" y="${sy(cp.c[1])}" font-size="3" text-anchor="middle" dominant-baseline="middle">${cp.label || cp.cap.label}</text>`);
            for (const sm of (cp.seams || [])) text.push(`    <text x="${sx(sm.p[0])}" y="${sy(sm.p[1])}" font-size="3.5" text-anchor="middle" dominant-baseline="middle">${sm.text}</text>`);
        }
    }
    if (showLabels) for (const sl of (unrolledJson.seamLabels || [])) {
        text.push(`    <text x="${sx(sl.x)}" y="${sy(sl.y)}" font-size="3.5" text-anchor="middle" dominant-baseline="middle">${sl.text}</text>`);
    }
    const L = [];
    L.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    L.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm">`);
    const cl = unrolledJson.closure;
    if (cl && cl.cells) L.push(`  <!-- CLOSURE: ${Object.entries(cl.cells).map(([k, c]) => `${k}: ${c.closed ? 'CLOSED' : `OPEN ${c.openEdges} edges / ${c.overEdges} over`}`).join(' | ')} | quads in no bar: ${cl.unownedQuads} -->`);
    L.push(`  <!-- LASER: red=cut, blue=score (folds < ${minFoldDeg} deg skipped: ${skipped}), black=engrave text. 1 unit = 1 mm -->`);
    L.push(`  <g id="CUT" fill="none" stroke="#FF0000" stroke-width="0.1">`); L.push(...cut); L.push(`  </g>`);
    L.push(`  <g id="SCORE" fill="none" stroke="#0000FF" stroke-width="0.1">`); L.push(...score); L.push(`  </g>`);
    if (showLabels) { L.push(`  <g id="ENGRAVE" fill="#000000" stroke="none" font-family="Arial, sans-serif">`); L.push(...text); L.push(`  </g>`); }
    L.push(`</svg>`);
    return L.join('\n') + '\n';
}

export {
    computeClosureReport,
    computeQuadPlanarity,
    unrollFaceLoop2D,
    quadSignedArea2D,
    isConvexQuad2D,
    segmentsIntersectNonShared2D,
    localPlanarQuadCoords2D,
    mapLocalQuadByEdge,
    checkQuads2DValidAndNonIntersecting,
    unrollBarQuadGridFromSolidData,
    unrollSingleBarLocalQuads,
    verifyUnrolledPatterns,
    buildUnrolledPatterns,
    buildUnrolledPatternsSVG,
    buildUnrolledPatternsLaserSVG,
    strokeTextLines
};
