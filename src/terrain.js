// Builds the plot from data/terrain.json: survey-based terrain mesh (clipped to the plot),
// a solid skirt, retaining walls, the parcel boundary and a north arrow.
import * as THREE from 'three';
import { v3, azimuthToPlan } from './geometry.js';

const GRASS = new THREE.Color('#6f8f4e');
const GRASS_HIGH = new THREE.Color('#86a35f');
const PAVING = new THREE.Color('#b9b4aa');

export function buildPlot(terrain, site) {
  const group = new THREE.Group();
  group.name = 'plot';
  const { vertices, triangles, boundaryVertexCount: nb } = terrain.mesh;
  const n = vertices.length / 3;
  const P = terrain.platform;

  // --- terrain surface
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const z = vertices[i * 3 + 2];
    zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
  }
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = vertices[i * 3], y = vertices[i * 3 + 1], z = vertices[i * 3 + 2];
    pos.set([x, z, y], i * 3);
    const paved = Math.abs(z - P.z) < 0.005 && y <= P.frontY + 0.01;
    if (paved) c.copy(PAVING);
    else c.copy(GRASS).lerp(GRASS_HIGH, (z - zMin) / (zMax - zMin || 1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  // polygonOffset pushes the terrain slightly back in depth, so slabs resting on it always win
  const surface = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }));
  surface.castShadow = true;   // slope shadows
  surface.receiveShadow = true;
  surface.name = 'terrain';
  group.add(surface);

  // --- skirt + bottom so the plot reads as a solid block (also from below)
  const baseZ = zMin - 1.0;
  const bnd = [];
  for (let i = 0; i < nb; i++) bnd.push([vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]]);
  const sk = [];
  for (let i = 0; i < nb; i++) {
    const a = bnd[i], b = bnd[(i + 1) % nb];
    sk.push(v3(a[0], a[1], a[2]), v3(a[0], a[1], baseZ), v3(b[0], b[1], b[2]),
      v3(b[0], b[1], b[2]), v3(a[0], a[1], baseZ), v3(b[0], b[1], baseZ));
  }
  const skGeo = new THREE.BufferGeometry().setFromPoints(sk);
  skGeo.computeVertexNormals();
  const soil = new THREE.MeshStandardMaterial({ color: '#6b5a46', roughness: 1, side: THREE.DoubleSide });
  const skirt = new THREE.Mesh(skGeo, soil);
  skirt.receiveShadow = true;
  group.add(skirt);
  const bottom = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(bnd.map(([x, y]) => new THREE.Vector2(x, -y)))), soil);
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = baseZ;
  group.add(bottom);

  // --- retaining walls (prisms along the centreline, sloping top)
  const concrete = new THREE.MeshStandardMaterial({ color: '#a19e98', roughness: 0.95, side: THREE.DoubleSide });
  for (const w of terrain.retainingWalls) {
    // 5 mm narrower on each side so the outer face is not coplanar with the plot skirt (z-fighting)
    const C = w.centerline, h = w.thickness / 2 - 0.005, tris = [];
    const normals = C.map((p, i) => {
      const a = C[Math.max(0, i - 1)], b = C[Math.min(C.length - 1, i + 1)];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    });
    const corner = (i, side, top) => v3(C[i][0] + normals[i][0] * h * side, C[i][1] + normals[i][1] * h * side, top ? w.topZ[i] : w.bottomZ);
    const quad = (a, b, cc, d) => tris.push(a, b, cc, a, cc, d);
    for (let i = 0; i < C.length - 1; i++) {
      for (const s of [-1, 1]) quad(corner(i, s, false), corner(i + 1, s, false), corner(i + 1, s, true), corner(i, s, true));
      quad(corner(i, -1, true), corner(i + 1, -1, true), corner(i + 1, 1, true), corner(i, 1, true));
    }
    for (const i of [0, C.length - 1]) quad(corner(i, -1, false), corner(i, 1, false), corner(i, 1, true), corner(i, -1, true));
    const g = new THREE.BufferGeometry().setFromPoints(tris);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, concrete);
    m.castShadow = m.receiveShadow = true;
    m.name = 'retainingWall';
    group.add(m);
  }

  // --- parcel boundary (dashed line slightly above the ground)
  const bl = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(bnd.map(([x, y, z]) => v3(x, y, z + 0.05))),
    new THREE.LineDashedMaterial({ color: '#c0392b', dashSize: 0.8, gapSize: 0.4 }),
  );
  bl.computeLineDistances();
  group.add(bl);

  // --- north arrow, outside the plot on its north side
  const poly = terrain.plot.polygon;
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const [nx, ny] = azimuthToPlan(0, site.northAngleDeg);
  const reach = Math.max(...poly.map(([x, y]) => (x - cx) * nx + (y - cy) * ny));
  const ax = cx + nx * (reach + 5), ay = cy + ny * (reach + 5);
  const nearest = bnd.reduce((best, p) => (Math.hypot(p[0] - ax, p[1] - ay) < Math.hypot(best[0] - ax, best[1] - ay) ? p : best));
  group.add(northArrow(ax, ay, nearest[2] + 0.3, Math.atan2(ny, nx)));

  return { group, zMin, zMax, baseZ };
}

function northArrow(x, y, z, angle) {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  // arrow pointing along local +x, length 4 m
  s.moveTo(2, 0); s.lineTo(-1.2, 1.2); s.lineTo(-0.4, 0); s.lineTo(-1.2, -1.2); s.lineTo(2, 0);
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: '#c0392b', side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  g.add(mesh);
  // label "N"
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#c0392b';
  ctx.font = 'bold 96px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', 64, 70);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex }));
  label.scale.set(2.2, 2.2, 1);
  label.position.set(3.6, 1.0, 0);
  g.add(label);
  // plan angle -> rotation about the vertical axis (plan +y is world +z)
  g.rotation.y = -angle;
  g.position.set(x, z, y);
  g.name = 'northArrow';
  return g;
}
