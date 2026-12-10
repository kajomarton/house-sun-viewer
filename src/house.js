// Builds the house model from data/house.json. Nothing here is specific to one house.
import * as THREE from 'three';
import { v3, pointInPolygon, insetPolygon, extrudePlan, compassToPlan, signedArea } from './geometry.js';

export function createMaterials(m) {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...o });
  return {
    facade: std(m.facadeMain.color),
    accent: std(m.facadeAccent.color),
    frame: std(m.frames.color, { roughness: 0.5, metalness: 0.3 }),
    metal: std(m.metalwork.color, { roughness: 0.5, metalness: 0.3 }),
    glass: new THREE.MeshStandardMaterial({
      color: m.glass.color, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.45,
    }),
    slab: std('#cfcac2'),
    plinth: std('#7d7f80'),
    gravel: std('#9a978f'),
    pavers: std('#b4afa6'),
    terrace: std('#c9c4bb'),
    edge: new THREE.LineBasicMaterial({ color: '#3b4247', transparent: true, opacity: 0.75 }),
  };
}

export function buildHouse(data, mat) {
  const H = data.house;
  const north = data.site.northAngleDeg;
  const group = new THREE.Group();
  group.name = 'house';
  // All terrace parts (ground terrace slab, pergola, steel railings) live in one group,
  // so the viewer and the exporter can toggle them together.
  const terrace = new THREE.Group();
  terrace.name = 'terrace';
  group.add(terrace);
  const edges = []; // pairs of THREE.Vector3
  const add = (geo, material, { cast = true, receive = true, to = group } = {}) => {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = cast; m.receiveShadow = receive;
    to.add(m);
    return m;
  };
  const line = (a, b) => edges.push(a, b);

  const volumes = H.volumes;
  const volumeAt = (p) => volumes.find((v) => pointInPolygon(p, v.polygon));
  const floors = H.floors;
  const T = H.walls.exteriorTotal;

  // --- exterior walls (one extruded mesh per segment, openings cut as holes)
  floors.forEach((floor, fi) => {
    const next = floors[fi + 1];
    const base = fi === 0 ? floor.level - 0.3 : floor.level;
    // height of the wall at plan point p (inside the building)
    const topAt = (p) => {
      const vol = volumeAt(p);
      if (!vol) return floor.level + floor.clearHeight;
      let top = vol.topZ;
      if (next && volumes.some((v) => v.topZ > next.level + 1 && pointInPolygon(p, v.polygon))) top = Math.min(top, next.level);
      return top;
    };
    for (const w of floor.walls) buildWall(w, floor, base, topAt);
  });

  function buildWall(w, floor, base, topAt) {
    let [a, b] = [w.start, w.end];
    let openings = w.openings.map((o) => ({ ...o }));
    let L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    // extrusion goes along U x Up = plan (-dy, dx); it must point into the building
    let n = [-d[1], d[0]];
    const mid = [(a[0] + b[0]) / 2 + n[0] * 0.25, (a[1] + b[1]) / 2 + n[1] * 0.25];
    if (!volumeAt(mid)) {
      [a, b] = [b, a];
      d = [-d[0], -d[1]]; n = [-d[1], d[0]];
      openings = openings.map((o) => ({ ...o, offset: L - o.offset - o.width }));
    }
    // split along the wall where the top height changes (volume boundaries)
    const inner = (t) => [a[0] + d[0] * t + n[0] * 0.25, a[1] + d[1] * t + n[1] * 0.25];
    const cuts = [0, L];
    for (const v of volumes) {
      v.polygon.forEach((p, i) => {
        const q = v.polygon[(i + 1) % v.polygon.length];
        // intersection of the wall line with the polygon edge, projected on the wall
        for (const c of [p, q]) {
          const t = (c[0] - a[0]) * d[0] + (c[1] - a[1]) * d[1];
          const off = Math.abs((c[0] - a[0]) * n[0] + (c[1] - a[1]) * n[1]);
          if (t > 0.01 && t < L - 0.01 && off < T + 0.01) cuts.push(t);
        }
      });
    }
    cuts.sort((x, y) => x - y);
    const tops = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      if (cuts[i + 1] - cuts[i] < 0.01) continue;
      tops.push([cuts[i], cuts[i + 1], topAt(inner((cuts[i] + cuts[i + 1]) / 2))]);
    }

    // outline: bottom edge with notches for openings that start at the wall base
    const lvl = floor.level;
    const holesAtBase = openings.filter((o) => lvl + o.sill <= base + 0.001).sort((x, y) => x.offset - y.offset);
    const pts = [new THREE.Vector2(0, base)];
    for (const o of holesAtBase) {
      const head = lvl + o.sill + o.height;
      pts.push(new THREE.Vector2(o.offset, base), new THREE.Vector2(o.offset, head),
        new THREE.Vector2(o.offset + o.width, head), new THREE.Vector2(o.offset + o.width, base));
    }
    pts.push(new THREE.Vector2(L, base));
    for (let i = tops.length - 1; i >= 0; i--) {
      const [t0, t1, z] = tops[i];
      pts.push(new THREE.Vector2(t1, z), new THREE.Vector2(t0, z));
    }
    const shape = new THREE.Shape(pts);
    for (const o of openings) {
      if (holesAtBase.includes(o)) continue;
      const z0 = lvl + o.sill, z1 = z0 + o.height;
      shape.holes.push(new THREE.Path([
        new THREE.Vector2(o.offset, z0), new THREE.Vector2(o.offset + o.width, z0),
        new THREE.Vector2(o.offset + o.width, z1), new THREE.Vector2(o.offset, z1),
      ]));
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false });
    const U = new THREE.Vector3(d[0], 0, d[1]);
    const Up = new THREE.Vector3(0, 1, 0);
    const W = new THREE.Vector3().crossVectors(U, Up);
    const M = new THREE.Matrix4().makeBasis(U, Up, W).setPosition(a[0], 0, a[1]);
    geo.applyMatrix4(M);
    add(geo, mat.facade);

    // openings: frame + glass (or a solid door leaf), set back into the reveal
    const local = (u, z, w) => new THREE.Vector3(u, z, w).applyMatrix4(M);
    for (const o of openings) {
      const z0 = lvl + o.sill, z1 = z0 + o.height;
      const depth = 0.2; // frame plane behind the outer face (insulation line)
      const glazed = o.glazed !== false;
      const panes = glazed ? Math.max(1, Math.round(o.width / 1.6)) : 1;
      const fw = 0.06;
      const box = (u0, u1, zz0, zz1, w0, w1, material) => {
        const g = new THREE.BoxGeometry(u1 - u0, zz1 - zz0, w1 - w0);
        g.translate((u0 + u1) / 2, (zz0 + zz1) / 2, (w0 + w1) / 2);
        g.applyMatrix4(M);
        add(g, material, { cast: material !== mat.glass });
      };
      // frame: two jambs, head, sill
      box(o.offset, o.offset + fw, z0, z1, depth, depth + 0.08, mat.frame);
      box(o.offset + o.width - fw, o.offset + o.width, z0, z1, depth, depth + 0.08, mat.frame);
      box(o.offset, o.offset + o.width, z1 - fw, z1, depth, depth + 0.08, mat.frame);
      box(o.offset, o.offset + o.width, z0, z0 + fw, depth, depth + 0.08, mat.frame);
      if (glazed) {
        for (let k = 1; k < panes; k++) {
          const u = o.offset + (o.width * k) / panes;
          box(u - fw / 2, u + fw / 2, z0, z1, depth, depth + 0.08, mat.frame);
        }
        box(o.offset + fw, o.offset + o.width - fw, z0 + fw, z1 - fw, depth + 0.035, depth + 0.045, mat.glass);
        if (o.sill > 0.05) box(o.offset - 0.03, o.offset + o.width + 0.03, z0 - 0.03, z0, -0.04, depth, mat.metal); // window sill flashing
      } else {
        box(o.offset + fw, o.offset + o.width - fw, z0 + fw, z1 - fw, depth + 0.02, depth + 0.06, mat.frame);
      }
      // outline on the outer face
      const c = [local(o.offset, z0, -0.002), local(o.offset + o.width, z0, -0.002), local(o.offset + o.width, z1, -0.002), local(o.offset, z1, -0.002)];
      for (let i = 0; i < 4; i++) line(c[i], c[(i + 1) % 4]);
    }
  }

  // --- slabs: ground floor, upper floors (seen through the windows)
  // GAP keeps slab faces a few millimetres off the wall faces, so no two faces are coplanar (z-fighting).
  const GAP = 0.003;
  add(extrudePlan(insetPolygon(H.footprint, GAP), -0.3 + 0.005, 0), mat.plinth);
  floors.slice(1).forEach((f) => {
    for (const v of volumes.filter((vv) => vv.topZ > f.level + 1)) add(extrudePlan(insetPolygon(v.polygon, T + GAP), f.level - 0.3, f.level), mat.slab);
  });

  // --- roofs
  for (const r of H.roof.parts) {
    if (r.over) {
      const inner = insetPolygon(r.polygon, r.parapetWidth ?? T);
      add(extrudePlan(insetPolygon(inner, GAP), r.surfaceZ - 0.75, r.surfaceZ), r.finish?.includes('pavers') ? mat.pavers : mat.gravel);
      // parapet: inner outline at the roof surface and the parapet top
      outline(inner, r.surfaceZ + 0.002);
      outline(inner, r.parapetTopZ + 0.002);
      if (r.railing) buildRailing(r);
    } else {
      // free-standing slab (canopy)
      const g = extrudePlan(r.polygon, r.bottomZ, r.topZ);
      add(g, mat.metal);
      edgesOf(g);
    }
  }

  function buildRailing(r) {
    const outward = signedArea(r.polygon) > 0 ? -1 : 1;
    const P = r.polygon;
    for (const label of r.railing.edges) {
      const want = compassToPlan(label, north);
      P.forEach((p, i) => {
        const q = P[(i + 1) % P.length];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const nx = (-(q[1] - p[1]) / L) * outward, ny = ((q[0] - p[0]) / L) * outward;
        if (nx * want[0] + ny * want[1] < 0.85) return;
        // rail runs on the parapet, 0.1 m in from the outer face
        const a = [p[0] - nx * 0.1, p[1] - ny * 0.1], b = [q[0] - nx * 0.1, q[1] - ny * 0.1];
        const z0 = r.parapetTopZ, z1 = r.railing.topZ;
        for (let k = 1; k <= 4; k++) bar(a, b, z0 + ((z1 - z0) * k) / 4 - 0.03, 0.03, 0.04, terrace);
        const posts = Math.max(2, Math.round(L / 1.5) + 1);
        for (let k = 0; k < posts; k++) {
          const t = k / (posts - 1);
          const c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const g = new THREE.BoxGeometry(0.05, z1 - z0, 0.05);
          g.translate(c[0], (z0 + z1) / 2, c[1]);
          add(g, mat.metal, { to: terrace });
        }
      });
    }
  }

  function bar(a, b, z, h, w = 0.04, to = group) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const g = new THREE.BoxGeometry(L, h, w);
    g.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0]));
    g.translate((a[0] + b[0]) / 2, z + h / 2, (a[1] + b[1]) / 2);
    add(g, mat.metal, { to });
  }

  // --- terrace, pergola, chimney
  const E = H.elements;
  if (E.terrace) add(extrudePlan(insetPolygon(E.terrace.polygon, GAP), E.terrace.topZ - 0.15, E.terrace.topZ + 0.02), mat.terrace, { to: terrace });
  if (E.pergola) {
    const pg = E.pergola, s = pg.posts.size, base = E.terrace?.topZ ?? 0;
    for (const x of pg.posts.x) {
      const g = new THREE.BoxGeometry(s, pg.topZ - base, s);
      g.translate(x, (pg.topZ + base) / 2, pg.posts.y);
      add(g, mat.metal, { to: terrace });
    }
    for (const x of pg.beamsAcross.x) {
      const g = new THREE.BoxGeometry(0.08, pg.beamDepth, pg.beamsAcross.to - pg.beamsAcross.from);
      g.translate(x, pg.topZ - pg.beamDepth / 2, (pg.beamsAcross.from + pg.beamsAcross.to) / 2);
      add(g, mat.metal, { to: terrace });
    }
    const xs = pg.posts.x;
    bar([Math.min(...xs) - s / 2, pg.posts.y], [Math.max(...xs) + s / 2, pg.posts.y], pg.topZ - pg.beamDepth, pg.beamDepth, s, terrace);
  }
  if (E.chimney) {
    const c = E.chimney;
    // rises from the roof slab of the volume it stands in
    const roof = H.roof.parts.find((r) => r.over && pointInPolygon(c.center, r.polygon));
    const base = roof ? roof.surfaceZ - 0.75 : 0;
    const g = new THREE.BoxGeometry(c.size[0], c.topZ - base, c.size[1]);
    g.translate(c.center[0], (c.topZ + base) / 2, c.center[1]);
    add(g, mat.accent);
    edgesOf(g);
  }

  // --- architectural edge lines: volume silhouettes
  const levels = [...new Set([0, ...volumes.map((v) => v.topZ)])].sort((x, y) => x - y);
  const solidAt = (p, z) => volumes.some((v) => v.baseZ <= z && v.topZ > z && pointInPolygon(p, v.polygon));
  for (const v of volumes) {
    outline(v.polygon, v.topZ + 0.002);
    for (const [x, y] of v.polygon) {
      for (let i = 0; i < levels.length - 1; i++) {
        const z0 = levels[i], z1 = levels[i + 1];
        if (z1 > v.topZ + 1e-6) break;
        const zm = (z0 + z1) / 2, e = 0.05;
        const q = [[x - e, y - e], [x + e, y - e], [x + e, y + e], [x - e, y + e]].map((p) => solidAt(p, zm));
        const k = q.filter(Boolean).length;
        const straight = k === 2 && (q[0] === q[1] || q[1] === q[2]);
        if (k > 0 && k < 4 && !straight) line(v3(x, y, z0), v3(x, y, z1));
      }
    }
  }

  function outline(poly, z) {
    poly.forEach((p, i) => line(v3(p[0], p[1], z), v3(...poly[(i + 1) % poly.length], z)));
  }
  function edgesOf(geo) {
    const eg = new THREE.EdgesGeometry(geo, 20);
    const pos = eg.attributes.position;
    for (let i = 0; i < pos.count; i += 2) line(new THREE.Vector3().fromBufferAttribute(pos, i), new THREE.Vector3().fromBufferAttribute(pos, i + 1));
  }

  const lineGeo = new THREE.BufferGeometry().setFromPoints(edges);
  const lines = new THREE.LineSegments(lineGeo, mat.edge);
  lines.name = 'edges';
  group.add(lines);

  const box = new THREE.Box3().setFromObject(group);
  return { group, terrace, box };
}
