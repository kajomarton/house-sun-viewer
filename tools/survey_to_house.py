"""Convert the geodetic survey (S-JTSK DXF + point list) into house-local terrain data.

Usage: python3 -I tools/survey_to_house.py <survey.dxf> <survey_points.txt> [--write data/terrain.json] [--report]

House frame (see data/house.json): origin = outer W corner of the ground floor, metres,
+x along the 19.0 m side (towards NE), +y across the house towards the terrace (SE), z relative to +-0.000.
The plan frame is "y down", i.e. mirrored with respect to East/North; the fit accounts for that.

No absolute coordinates are written to the output (the repo is public); the transform is
printed with --report only.
"""
import json, math, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import krovak

H0 = 279.0  # +-0.000 in m a.s.l. (foundation plan)

# ---------------------------------------------------------------- DXF
def read_dxf(path):
    L = [l.rstrip('\r\n') for l in open(path, encoding='latin-1')]
    pairs = [(int(L[i].strip()), L[i + 1]) for i in range(0, len(L) - 1, 2)]
    ents, sec, cur = [], None, None
    for i, (c, v) in enumerate(pairs):
        if c == 2 and i and pairs[i - 1][1] == 'SECTION':
            sec = v
        if c == 0:
            if cur and sec == 'ENTITIES':
                ents.append(cur)
            cur = {'type': v, 'xs': [], 'ys': [], 'layer': None, 'flags': 0}
            continue
        if cur is None:
            continue
        if c == 8: cur['layer'] = v
        elif c == 70: cur['flags'] = int(v)
        elif c in (10, 11): cur['xs'].append(float(v))
        elif c in (20, 21): cur['ys'].append(float(v))
    for e in ents:
        # DXF stores (-Y, -X) of S-JTSK, i.e. (East, North) of the grid
        e['pts'] = list(zip(e['xs'], e['ys']))
    return ents

def same(p, q, tol=0.02):
    return abs(p[0] - q[0]) < tol and abs(p[1] - q[1]) < tol

def plot_polygon(ents):
    """Building plot = parcels west of the proposed (red, layer 2) boundary, closed by cadastral lines (layer 1)."""
    red = [e for e in ents if e['layer'] == '2' and e['type'] == 'LWPOLYLINE']
    assert len(red) == 1, 'expected one proposed-boundary polyline'
    R = red[0]['pts']                      # R[0] = W corner, R[1] = N corner, R[-1] = on the road boundary
    closed = [e['pts'] for e in ents if e['layer'] == '1' and e['type'] == 'LWPOLYLINE' and e['flags'] & 1
              and any(same(p, R[-1]) for p in e['pts'])]
    assert len(closed) == 1, 'expected one cadastral parcel polygon touching the red line'
    Q = closed[0]
    i = next(k for k, p in enumerate(Q) if same(p, R[-1]))
    poly = list(R)
    # walk the parcel polygon from the red line end until we reach a vertex of an open cadastral line leading to R[0]
    k = (i + 1) % len(Q)
    while True:
        poly.append(Q[k])
        link = [e['pts'] for e in ents if e['layer'] == '1' and e['type'] == 'LWPOLYLINE'
                and same(e['pts'][0], Q[k]) and any(same(p, R[0]) for p in e['pts'])]
        if link:
            seg = link[0]
            j = next(m for m, p in enumerate(seg) if same(p, R[0]))
            poly.extend(seg[1:j])
            break
        k = (k + 1) % len(Q)
        assert k != i, 'could not close plot polygon'
    return poly

# ---------------------------------------------------------------- survey points
EXCLUDE = ('studna', 'eli', 'plyn', 'kolik')  # objects standing above ground (well ring, poles, gas boxes, stakes)

def read_points(path):
    pts = []
    for line in open(path, encoding='latin-1'):
        f = line.split()
        if len(f) < 4:
            continue
        num, Y, X, H = int(f[0]), float(f[1]), float(f[2]), float(f[3])
        code = ' '.join(f[4:])
        pts.append({'num': num, 'E': -Y, 'N': -X, 'H': H, 'code': code,
                    'use': not any(w in code.replace(' ', '') for w in EXCLUDE)})
    return pts

# ---------------------------------------------------------------- geometry helpers
def area(poly):
    return abs(sum(poly[i][0] * poly[i - 1][1] - poly[i - 1][0] * poly[i][1] for i in range(len(poly)))) / 2

def inside(p, poly):
    x, y = p; c = False
    for i in range(len(poly)):
        x1, y1 = poly[i - 1]; x2, y2 = poly[i]
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            c = not c
    return c

def fit_rigid(src, dst):
    """2D rotation+translation (no scale) mapping src->dst, least squares."""
    n = len(src)
    sx = sum(p[0] for p in src) / n; sy = sum(p[1] for p in src) / n
    dx = sum(p[0] for p in dst) / n; dy = sum(p[1] for p in dst) / n
    a = b = 0.0
    for (x, y), (u, v) in zip(src, dst):
        x -= sx; y -= sy; u -= dx; v -= dy
        a += x * u + y * v; b += x * v - y * u
    th = math.atan2(b, a); c, s = math.cos(th), math.sin(th)
    return th, (dx - (c * sx - s * sy), dy - (s * sx + c * sy))

def delaunay(P):
    """Bowyer-Watson; returns list of index triples."""
    xs = [p[0] for p in P]; ys = [p[1] for p in P]
    mx, my = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    d = max(max(xs) - min(xs), max(ys) - min(ys)) * 20
    pts = list(P) + [(mx - d, my - d), (mx + d, my - d), (mx, my + d)]
    n = len(P)
    tris = [(n, n + 1, n + 2)]
    def circ(t):
        (ax, ay), (bx, by), (cx, cy) = pts[t[0]], pts[t[1]], pts[t[2]]
        D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D
        uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D
        return ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2
    cache = {}
    for i in range(n):
        x, y = pts[i]
        bad = []
        for t in tris:
            if t not in cache: cache[t] = circ(t)
            ux, uy, r2 = cache[t]
            if (x - ux) ** 2 + (y - uy) ** 2 < r2 - 1e-9:
                bad.append(t)
        edges = {}
        for t in bad:
            for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                k = tuple(sorted(e)); edges[k] = edges.get(k, 0) + 1
        tris = [t for t in tris if t not in bad]
        for (a, b), cnt in edges.items():
            if cnt == 1:
                tris.append((a, b, i))
    return [t for t in tris if max(t) < n]

class TIN:
    def __init__(self, xy, z):
        self.xy, self.z = xy, z
        self.tris = delaunay(xy)
    def at(self, p):
        """Linear interpolation; None outside the convex hull."""
        x, y = p
        for a, b, c in self.tris:
            (x1, y1), (x2, y2), (x3, y3) = self.xy[a], self.xy[b], self.xy[c]
            det = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3)
            if abs(det) < 1e-12: continue
            l1 = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / det
            l2 = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / det
            l3 = 1 - l1 - l2
            if min(l1, l2, l3) >= -1e-9:
                return l1 * self.z[a] + l2 * self.z[b] + l3 * self.z[c]
        return None
    def nearest(self, p, k=4):
        d = sorted(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2, zz) for q, zz in zip(self.xy, self.z))[:k]
        w = [1 / max(dd, 1e-6) for dd, _ in d]
        return sum(wi * zz for wi, (_, zz) in zip(w, d)) / sum(w)

# ---------------------------------------------------------------- registration
# Plot corners traced on the site plan, in the house frame (data/house.json site.plot), paired with
# the survey plot polygon vertices: W corner, N corner, road end of the red line, SW road corner.
SITEPLAN_CORNERS = [(-2.4, -3.4), (20.6, -3.7), (20.7, 43.1), (-2.1, 33.3)]
SURVEY_CORNER_IDX = [0, 1, 3, 5]

def main():
    dxf_path, txt_path = sys.argv[1], sys.argv[2]
    report = '--report' in sys.argv
    ents = read_dxf(dxf_path)
    poly_g = plot_polygon(ents)
    pts = read_points(txt_path)

    # house plan (x, y-down) -> mirrored (x, -y) -> rotate+translate -> grid (E, N)
    src = [(x, -y) for x, y in SITEPLAN_CORNERS]
    dst = [poly_g[i] for i in SURVEY_CORNER_IDX]
    th, (tE, tN) = fit_rigid(src, dst)
    c, s = math.cos(th), math.sin(th)
    def to_grid(p):
        x, y = p[0], -p[1]
        return (c * x - s * y + tE, s * x + c * y + tN)
    def to_house(q):
        u, v = q[0] - tE, q[1] - tN
        x = c * u + s * v; y = -s * u + c * v
        return (x, -y)
    resid = [math.dist(to_grid(a), b) for a, b in zip(SITEPLAN_CORNERS, dst)]

    ex = to_grid((1, 0)); o = to_grid((0, 0))
    az_grid = math.degrees(math.atan2(ex[0] - o[0], ex[1] - o[1])) % 360
    Yc, Xc = -o[0], -o[1]
    gn = krovak.grid_north_azimuth(Yc, Xc)          # true azimuth of grid north
    az_true = (az_grid + gn) % 360
    lat, lon = krovak.inverse(Yc, Xc)

    poly_h = [to_house(q) for q in poly_g]
    used = [p for p in pts if p['use']]
    xy = [to_house((p['E'], p['N'])) for p in used]
    zz = [p['H'] - H0 for p in used]
    tin = TIN(xy, zz)

    # design "original terrain" (R.T.) labels from the site plan at house/terrace corners, m a.s.l.
    rt = {'W corner (0,0)': ((0, 0), 280.00), 'N corner (19,0)': ((19, 0), 280.50),
          'E corner (19,7.1)': ((19, 7.1), 279.25), 'terrace E (19,11.1)': ((19, 11.1), 278.75),
          'terrace S (4.9,11.1)': ((4.9, 11.1), 278.75)}
    fp = [(x * 0.5, y * 0.5) for x in range(0, 39) for y in range(0, 15)]
    fp = [p for p in fp if not (p[0] < 4.9 and p[1] > 6.2)]
    fz = [tin.at(p) for p in fp]; fz = [v for v in fz if v is not None]

    if report:
        print('DXF: AutoCAD R14, $INSUNITS absent; coordinates are S-JTSK metres stored as (-Y, -X) = (East, North).')
        print('Survey points:', len(pts), 'used for terrain:', len(used), ' height range %.2f..%.2f m a.s.l. (Bpv)' % (min(p['H'] for p in pts), max(p['H'] for p in pts)))
        print('Plot polygon vertices:', len(poly_g), ' area %.2f m2' % area(poly_g))
        print('Fit house->S-JTSK: rotation %.3f deg (mirrored y), residuals at plot corners:' % math.degrees(th), ['%.2f' % r for r in resid])
        print('House origin (0,0) in S-JTSK: Y=%.2f X=%.2f   ~ lat %.5f lon %.5f (Bessel)' % (Yc, Xc, lat, lon))
        print('Grid azimuth of house +x: %.2f deg; grid north at true azimuth %.2f deg -> true azimuth of +x: %.2f deg' % (az_grid, gn, az_true))
        print('Elevation check (survey TIN vs site plan R.T.):')
        for k, (p, h) in rt.items():
            v = tin.at(p)
            print('  %-22s survey %s  site plan %.2f  diff %s' % (k, '%.2f' % (v + H0) if v is not None else '  n/a ', h, '%+.2f' % (v + H0 - h) if v is not None else 'n/a'))
        print('Survey ground under footprint: min %.2f mean %.2f max %.2f m a.s.l. (%d samples)' % (min(fz) + H0, sum(fz) / len(fz) + H0, max(fz) + H0, len(fz)))
        inplot = [p for p, q in zip(used, xy) if inside(q, poly_h)]
        print('Survey points inside plot:', len(inplot), ' heights %.2f..%.2f' % (min(p['H'] for p in inplot), max(p['H'] for p in inplot)))
    out = '--write' in sys.argv and sys.argv[sys.argv.index('--write') + 1]
    if out:
        data = build_terrain(locals())
        with open(out, 'w') as fh:
            json.dump(data, fh, separators=(',', ':'))
        if report:
            for k, v in data['stats'].items():
                print('  %s: %s' % (k, v))
            print('Wrote', out, '(%d vertices, %d triangles)' % (len(data['mesh']['vertices']) // 3, len(data['mesh']['triangles']) // 3))
    return locals()

# ---------------------------------------------------------------- design terrain (finished grade)
# From the site plan: finished terrain around the house and terrace U.T. -0.050; reinforced concrete retaining
# walls on the plot boundary behind the house: NW edge top +1.95 (whole edge), SW edge from +1.95 at the W corner
# falling to +0.55 over 9.5 m, NE edge from +1.95 at the N corner falling to +0.55 over 7.75 m.
PLATFORM_Z = -0.05
PLATFORM_FRONT_Y = 11.1     # terrace front edge
BLEND = 3.0                 # m, grading from the platform to natural terrain downhill (no grading plan: TODO)
WALL_T = 0.3                # retaining wall thickness (not dimensioned: TODO)
WALL_TOP_BACK, WALL_TOP_END = 1.95, 0.55
WALL_SW_LEN, WALL_NE_LEN = 9.5, 7.75
GRID = 0.6

def _offset_chain(chain, d, inward_sign):
    """Offset an open polyline by d to one side (miter joins)."""
    segs = []
    for (x1, y1), (x2, y2) in zip(chain, chain[1:]):
        L = math.hypot(x2 - x1, y2 - y1); nx, ny = -(y2 - y1) / L * inward_sign, (x2 - x1) / L * inward_sign
        segs.append(((x1 + nx * d, y1 + ny * d), (x2 + nx * d, y2 + ny * d)))
    pts = [segs[0][0]]
    for (a1, a2), (b1, b2) in zip(segs, segs[1:]):
        dax, day = a2[0] - a1[0], a2[1] - a1[1]; dbx, dby = b2[0] - b1[0], b2[1] - b1[1]
        den = dax * dby - day * dbx
        if abs(den) < 1e-9:
            pts.append(a2); continue
        t = ((b1[0] - a1[0]) * dby - (b1[1] - a1[1]) * dbx) / den
        pts.append((a1[0] + t * dax, a1[1] + t * day))
    pts.append(segs[-1][1])
    return pts

def _walk(poly, start, step_dir, length):
    """Points along the polygon boundary from vertex `start`, direction +-1, for `length` metres."""
    out = [poly[start]]; i = start; left = length
    while left > 1e-6:
        j = (i + step_dir) % len(poly)
        L = math.dist(poly[i], poly[j])
        if L >= left:
            t = left / L
            out.append((poly[i][0] + t * (poly[j][0] - poly[i][0]), poly[i][1] + t * (poly[j][1] - poly[i][1])))
            break
        out.append(poly[j]); left -= L; i = j
    return out

def _densify(chain, step):
    out = []
    for a, b in zip(chain, chain[1:]):
        n = max(1, int(math.ceil(math.dist(a, b) / step)))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    out.append(chain[-1])
    return out

def _seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t

def build_terrain(V):
    poly, tin, used, xy = V['poly_h'], V['tin'], V['used'], V['xy']
    to_house, ents, az_true = V['to_house'], V['ents'], V['az_true']
    # polygon orientation in the house frame -> which side is inward
    sgn = sum(poly[i - 1][0] * poly[i][1] - poly[i][0] * poly[i - 1][1] for i in range(len(poly)))
    inward = 1 if sgn > 0 else -1
    # wall chain: SW end -> ... -> W corner (0) -> N corner (1) -> NE end; vertex 0 = W corner, 1 = N corner
    sw = _walk(poly, 0, -1, WALL_SW_LEN)[::-1]      # from SW end to W corner
    ne = _walk(poly, 1, +1, WALL_NE_LEN)             # from N corner to NE end
    chain = sw + ne                                  # includes the NW edge (W corner -> N corner)
    # walking order: poly order is 0->1 for the NW edge, so the chain runs in polygon order
    s_cum = [0.0]
    for a, b in zip(chain, chain[1:]): s_cum.append(s_cum[-1] + math.dist(a, b))
    s_w, s_n, s_end = s_cum[len(sw) - 1], s_cum[len(sw)], s_cum[-1]
    def wall_top(s):
        if s <= s_w: return WALL_TOP_END + (WALL_TOP_BACK - WALL_TOP_END) * s / s_w
        if s >= s_n: return WALL_TOP_BACK - (WALL_TOP_BACK - WALL_TOP_END) * (s - s_n) / (s_end - s_n)
        return WALL_TOP_BACK
    center = _offset_chain(chain, WALL_T / 2, inward)
    inner = _offset_chain(chain, WALL_T, inward)

    def natural(p):
        v = tin.at(p)
        return v if v is not None else tin.nearest(p)
    def in_wall_zone(p):
        for a, b in zip(chain, chain[1:]):
            d, _ = _seg_dist(p, a, b)
            if d < WALL_T + 0.15: return True
        return False
    def grade(p):
        n = natural(p)
        if p[1] <= PLATFORM_FRONT_Y: return PLATFORM_Z
        if p[1] >= PLATFORM_FRONT_Y + BLEND: return n
        t = (p[1] - PLATFORM_FRONT_Y) / BLEND; t = t * t * (3 - 2 * t)
        return PLATFORM_Z * (1 - t) + n * t

    verts, zs = [], []
    def add(p, z):
        verts.append(p); zs.append(z)
    # boundary (behind the walls: wall top; elsewhere finished grade)
    bnd = _densify(poly + [poly[0]], 0.5)[:-1]
    for p in bnd:
        best = None
        for k, (a, b) in enumerate(zip(chain, chain[1:])):
            d, t = _seg_dist(p, a, b)
            if d < 0.02: best = s_cum[k] + t * math.dist(a, b)
        add(p, wall_top(best) if best is not None else grade(p))
    for p in _densify(inner, 0.5):
        if inside(p, poly): add(p, PLATFORM_Z)
    xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
    for line_y in (PLATFORM_FRONT_Y, PLATFORM_FRONT_Y + BLEND):
        x = min(xs)
        while x <= max(xs):
            p = (x, line_y)
            if inside(p, poly) and not in_wall_zone(p) and min(math.dist(p, q) for q in bnd) > 0.3: add(p, grade(p))
            x += 0.5
    y = min(ys) + GRID / 2
    while y < max(ys):
        x = min(xs) + GRID / 2
        while x < max(xs):
            p = (x, y)
            if inside(p, poly) and not in_wall_zone(p) and abs(y - PLATFORM_FRONT_Y) > 0.2 \
                    and abs(y - PLATFORM_FRONT_Y - BLEND) > 0.2 and min(math.dist(p, q) for q in bnd) > 0.3:
                add(p, grade(p))
            x += GRID
        y += GRID
    tris = delaunay(verts)
    keep = []
    for a, b, c in tris:
        cx = (verts[a][0] + verts[b][0] + verts[c][0]) / 3; cy = (verts[a][1] + verts[b][1] + verts[c][1]) / 3
        if inside((cx, cy), poly):
            # make every triangle counter-clockwise when seen from above in three.js (x, z=plan y)
            cr = (verts[b][0] - verts[a][0]) * (verts[c][1] - verts[a][1]) - (verts[b][1] - verts[a][1]) * (verts[c][0] - verts[a][0])
            keep.append((a, c, b) if cr > 0 else (a, b, c))

    # contours: DXF splines (layers 47-49), heights derived from the survey TIN, rounded to the 0.5 m interval
    contours = []
    for e in ents:
        if e['type'] != 'SPLINE': continue
        pts = [to_house(p) for p in e['pts']]
        zz = [tin.at(p) for p in pts]; zz = [z for z in zz if z is not None]
        if not zz: continue
        h = round((sum(zz) / len(zz) + H0) * 2) / 2
        contours.append({'z': round(h - H0, 2), 'elevation': h, 'points': [[round(x, 2), round(y, 2)] for x, y in pts]})

    # stats
    nat_in = [natural(p) for p in verts]
    # least-squares plane z = a x + b y + c over the house surroundings (natural terrain, inside the plot,
    # within 8 m of the house + terrace)
    near = [((i, j), natural((i, j))) for i in range(-8, 28) for j in range(-8, 16) if inside((i, j), poly)]
    n = len(near); Sx = sum(p[0] for p, _ in near); Sy = sum(p[1] for p, _ in near); Sz = sum(z for _, z in near)
    Sxx = sum(p[0] ** 2 for p, _ in near); Syy = sum(p[1] ** 2 for p, _ in near); Sxy = sum(p[0] * p[1] for p, _ in near)
    Sxz = sum(p[0] * z for p, z in near); Syz = sum(p[1] * z for p, z in near)
    M = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]]; r = [Sxz, Syz, Sz]
    def solve(M, r):
        import copy
        A = copy.deepcopy(M); b = list(r)
        for i in range(3):
            piv = max(range(i, 3), key=lambda k: abs(A[k][i])); A[i], A[piv] = A[piv], A[i]; b[i], b[piv] = b[piv], b[i]
            for k in range(i + 1, 3):
                f = A[k][i] / A[i][i]
                for j in range(i, 3): A[k][j] -= f * A[i][j]
                b[k] -= f * b[i]
        xsol = [0, 0, 0]
        for i in (2, 1, 0):
            xsol[i] = (b[i] - sum(A[i][j] * xsol[j] for j in range(i + 1, 3))) / A[i][i]
        return xsol
    ga, gb, _ = solve(M, r)
    slope = math.hypot(ga, gb)
    down_az = (az_true + math.degrees(math.atan2(-gb, -ga))) % 360
    # sparse coverage: plot cells farther than 6 m from any used survey point
    far = 0; cells = 0
    for i in range(int(min(xs)), int(max(xs)) + 1):
        for j in range(int(min(ys)), int(max(ys)) + 1):
            p = (i + 0.5, j + 0.5)
            if inside(p, poly):
                cells += 1
                if min(math.dist(p, q) for q in xy) > 6: far += 1
    fin = zs
    stats = {
        'plotAreaM2': round(area(poly), 2),
        'plotAreaStatedM2': 999.51,
        'naturalMinMaxMasl': [round(min(nat_in) + H0, 2), round(max(nat_in) + H0, 2)],
        'finishedMinMaxMasl': [round(min(fin) + H0, 2), round(max(fin) + H0, 2)],
        'slopeAroundHousePct': round(slope * 100, 1),
        'slopeDownhillAzimuthDeg': round(down_az, 0),
        'plotCellsFartherThan6mFromSurveyPoint': '%d of %d m2' % (far, cells),
    }
    R = lambda v: round(v, 3)
    return {
        '_meta': {
            'source': 'Geodetic survey (DXF + point list, S-JTSK / Bpv, metres) converted to the house frame by tools/survey_to_house.py. Absolute coordinates intentionally omitted.',
            'frame': 'Same as data/house.json: x along the house (NE), y across towards the terrace (SE), z relative to +-0.000 = 279.0 m a.s.l.',
            'northAngleDeg': round(az_true, 2),
            'registration': 'Rigid fit of the site-plan plot corners to the surveyed plot polygon; residuals 0.4-0.7 m (hand-traced site plan). Elevations cross-checked against the site plan R.T. labels at 5 house/terrace corners: within 0.06 m.',
            'designTerrain': 'Finished grade = survey TIN, replaced by the platform at -0.05 up to the terrace front (y <= 11.1) and blended back to natural over 3 m downhill. Retaining walls on the NW/SW/NE plot edges behind the house per the site plan.',
            'todo': [
                'No grading plan: the 3 m blend below the terrace and the driveway/parking along the SW edge use natural terrain.',
                'Retaining wall thickness (0.3 m) and exact position (assumed on the plot boundary) are not dimensioned.',
                'Registration is from hand-traced site-plan corners (~0.5 m).',
                'Survey density is low inside the plot (38 points); see stats.plotCellsFartherThan6mFromSurveyPoint.',
                'Contour heights are derived (no labels in the DXF).',
            ],
        },
        'plot': {'polygon': [[R(x), R(y)] for x, y in poly]},
        'mesh': {
            'vertices': [v for (x, y), z in zip(verts, zs) for v in (R(x), R(y), R(z))],
            'boundaryVertexCount': len(bnd),  # the first N vertices trace the plot boundary in order
            'triangles': [i for t in keep for i in t],
        },
        'retainingWalls': [{
            'centerline': [[R(x), R(y)] for x, y in center],
            'topZ': [R(wall_top(s)) for s in s_cum],
            'bottomZ': -0.6,
            'thickness': WALL_T,
            'todo': True,
        }],
        'platform': {'z': PLATFORM_Z, 'frontY': PLATFORM_FRONT_Y, 'blend': BLEND},
        'spotHeights': [[R(x), R(y), R(p['H'] - H0), p['code']] for (x, y), p in zip(xy, used)],
        'contours': contours,
        'stats': stats,
    }

if __name__ == '__main__':
    main()
