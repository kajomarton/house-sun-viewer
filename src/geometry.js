// Shared plan-geometry helpers.
// Plan coordinates (x, y) from data/*.json map to three.js as (x, z): x -> X, y -> Z, height -> Y.
import * as THREE from 'three';

export const v3 = (x, y, z = 0) => new THREE.Vector3(x, z, y);

export function pointInPolygon([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[j], [x2, y2] = poly[i];
    if ((y1 > y) !== (y2 > y) && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) c = !c;
  }
  return c;
}

export function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}

// Offset a closed polygon inwards by d (miter joins). Good for the orthogonal/convex outlines used here.
export function insetPolygon(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const nx = (-(q[1] - p[1]) / L) * s, ny = ((q[0] - p[0]) / L) * s; // inward normal
    return [[p[0] + nx * d, p[1] + ny * d], [q[0] + nx * d, q[1] + ny * d]];
  });
  return lines.map((cur, i) => {
    const prev = lines[(i - 1 + n) % n];
    return intersect(prev, cur) ?? cur[0];
  });
}

function intersect([a1, a2], [b1, b2]) {
  const dax = a2[0] - a1[0], day = a2[1] - a1[1], dbx = b2[0] - b1[0], dby = b2[1] - b1[1];
  const den = dax * dby - day * dbx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b1[0] - a1[0]) * dby - (b1[1] - a1[1]) * dbx) / den;
  return [a1[0] + t * dax, a1[1] + t * day];
}

// Prism from a plan polygon between heights z0 and z1.
export function extrudePlan(poly, z0, z1) {
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, -y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // shape (x, -y, z) -> world (x, z, y)
  g.translate(0, z0, 0);
  return g;
}

// Plan unit vector for a compass label ("SE", ...) given the azimuth of plan +x.
const COMPASS = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
export function compassToPlan(label, northAngleDeg) {
  const r = THREE.MathUtils.degToRad(COMPASS[label] - northAngleDeg);
  return [Math.cos(r), Math.sin(r)];
}

// Plan direction for a true compass azimuth (deg). Plan rotation from +x towards +y is clockwise on the map.
export function azimuthToPlan(azDeg, northAngleDeg) {
  const r = THREE.MathUtils.degToRad(azDeg - northAngleDeg);
  return [Math.cos(r), Math.sin(r)];
}
