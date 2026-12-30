"""
The hybrid battery of a Prius Plus (ZVW40, lithium-ion, 56 cells), built from the named sizes below:

    /opt/homebrew/bin/blender -b --factory-startup -P build.py    # writes battery.glb (through pack.mjs)

All sizes are in millimeters, in the pack's own frame: X from the front-most point of the case to the rear, Y to the
car's right, Z up from the floor. Everything is drawn by this script: no picture and no hand-made file goes in.
See ../CLAUDE.md, "The hybrid battery".
"""
import math
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- Sizes

GRADES = {}


def size(value, grade, note=''):
    """A size with how sure it is: `published` (Toyota), `measured` (off photos, about 10 mm), or `guessed`."""
    assert grade in ('published', 'measured', 'guessed')
    GRADES.setdefault(grade, []).append(note)
    return value


CASE_LENGTH = size(830, 'published', 'case without the air ducts behind it')
FLANGE_WIDTH = size(220, 'published', 'over the floor flanges')
TOTAL_HEIGHT = size(370, 'published', 'up to the brackets on the lid')
CELL = size((14, 111, 112), 'published', 'one cell: along the car, across, up')
CELLS_PER_BLOCK = size(7, 'published', 'the battery ECU has eight chips that watch seven cells each')
BLOCKS_PER_STACK = size(4, 'measured', 'two stacks of 28 cells')

BODY = size(92, 'measured', 'half the width of the tall box')
LID = size(336, 'measured', 'height of the tall box; three photos fitted together say 338')
SHELL_FRONT = size(236, 'measured', 'where the tall box starts; the fit says 234')
NOSE_TOP = size(186, 'measured', 'height of the low nose')
SHIELD = size((174, 186, 220, 264), 'measured', 'the step from the nose up to the lid: foot, neck, shoulder, end')
WINDOW = size((58, 144, 2, 72), 'measured', "the service plug's hole in the nose: X from, X to, Y from, Y to")
PITCH = size(17.5, 'measured', 'from cell to cell; 17 to 18')
STACK_FRONT = size(268, 'measured', "front of the first cell; the straps' places fit within 10")
STACK_FLOOR = size((22, 170), 'measured', 'bottom of the lower and the upper cells')
RECESS = size((308, 743, 145, 218, 7), 'measured', "the sides' long recess: X from, X to, Z from, Z to, depth")
RECESS_RIBS = size(((442, 476), (589, 624)), 'measured', 'what divides the recess into three')
SIDE_BOLTS = size(((339, 173), (417, 203), (494, 174), (535, 202), (569, 175), (650, 204), (718, 177)), 'measured', 'X, Z')
LOW_BOLTS = size(((415, 48), (532, 48), (645, 48)), 'measured', 'X, Z')
SIDE_BRACKETS = size((393, 670), 'measured', 'X of the two small bridges in the recess, at Z 177')
TOP_STEPS = size(((321, 345), (391, 466), (535, 603), (703, 760)), 'measured', 'the pressed fields along the upper edge')
CREASE = size(66, 'measured', 'below it, the sides step in')
FLANGE_HOLES = size((120, 456, 818), 'measured', 'X of the holes that bolt the pack to the floor')
FLANGE_BOLTS = size((47, 222, 358, 514, 669), 'measured', 'X')
LID_BRACKETS = size((405, 670), 'measured', 'X of the two brackets on the lid')
LABEL_LEFT = size((298, 497, 228, 288), 'measured', 'X from, X to, Z from, Z to')
LABEL_RIGHT = size((412, 764, 228, 291), 'measured', 'X from, X to, Z from, Z to')
MOUTH = size((33, 98, 69, (76, 227)), 'measured', 'rear air openings: width, height, distance from the middle, heights')
RAIL = size((150, 168), 'measured', 'the steel rail between the stacks')
BUS_ROW = size((35, 30, 18), 'measured', 'orange covers: distance from the middle, width, height')
ECU = size((38, 186, 28, 152), 'measured', 'X from, X to, Z from, Z to; it stands along the left wall')

SHEET = size(1.2, 'guessed', 'thickness of the steel')
DUCT_DEPTH = size(58, 'guessed', 'how far the rear ducts stick out')
DUCT_FOOT = size((-20, -8), 'guessed', 'how low the left and the right duct reach')
CHANNEL = size((59, 82), 'guessed', "the air channels beside the cells: inner and outer distance from the middle")
END_PLATE = size(768, 'guessed', 'X of the pressed plates behind the stacks')
CELL_LOOK = size('plain aluminum, vent in the middle of the lid', 'guessed', 'no photo of a bare cell from this pack')
RELAY_BLOCK = size((8, 176, -48, 82, 12, 88), 'guessed', 'black junction block: X, Y, Z from and to')
HOOD = size((-30, -16, 58, 22, 92), 'guessed', 'steel sleeve for the cables: front, Y from, Y to, Z from, Z to')

# Which block sits where isn't published, so this table is ASSUMED: 1 to 4 in the lower stack from front to rear, and
# 5 to 8 in the upper one, back to the front. (stack, place from the front, whether cell 1 is the front one)
BLOCKS_ASSUMED = True
BLOCKS = {
    1: (0, 0, True), 2: (0, 1, True), 3: (0, 2, True), 4: (0, 3, True),
    5: (1, 3, False), 6: (1, 2, False), 7: (1, 1, False), 8: (1, 0, False),
}  # fmt: skip

# ---------------------------------------------------------------- Materials: color (sRGB), metalness, roughness

LOOKS = {
    'steel': ('#a3adb4', 0.85, 0.42), 'steel-inner': ('#b9c0c4', 0.9, 0.34), 'zinc': ('#d6dadc', 0.95, 0.24),
    'cell': ('#b4babd', 0.75, 0.38), 'plate': ('#c9a183', 0.95, 0.3), 'aluminum': ('#c4c8ca', 0.85, 0.36),
    'black': ('#1d1f22', 0.0, 0.55), 'black-gloss': ('#151618', 0.0, 0.3), 'rubber': ('#101113', 0.0, 0.8),
    'orange': ('#ee4d14', 0.0, 0.42), 'plug': ('#f4431a', 0.0, 0.36), 'connector': ('#e9e6da', 0.0, 0.5),
    'label': ('#eceeee', 0.0, 0.6), 'label-red': ('#cf2f27', 0.0, 0.6), 'label-ink': ('#6d757b', 0.0, 0.7),
    'label-yellow': ('#f0b31e', 0.0, 0.6), 'label-blue': ('#2d5fae', 0.0, 0.6), 'wire-blue': ('#3f6fb5', 0.0, 0.5),
    'wire-brown': ('#7a5136', 0.0, 0.5),
}  # fmt: skip
# Thin sheets are seen from behind once the case is open.
TWO_SIDED = {'steel', 'steel-inner', 'black', 'black-gloss'}

# ---------------------------------------------------------------- Drawing


def to_blender(p):
    """The pack's frame to Blender's, which the glTF exporter turns into y up, front +z, and the car's left +x."""
    return Vector((-p[1], p[0] - CASE_LENGTH / 2, p[2])) / 1000


class Geo:
    """Triangles with a normal per corner, by material."""

    def __init__(self):
        self.verts, self.faces, self.normals, self.mats = [], [], [], []

    def add(self, verts, faces, mat, normals=None, sharp=40):
        """`normals` is one per vertex. Without it, big faces win over the bevels beside them, up to `sharp` degrees."""
        base = len(self.verts)
        verts = [Vector(v) for v in verts]
        self.verts += verts
        flat, spread = [], []
        for face in faces:
            n = Vector()
            for i in range(1, len(face) - 1):
                n += (verts[face[i]] - verts[face[0]]).cross(verts[face[i + 1]] - verts[face[0]])
            spread.append(n)
            flat.append(n.normalized())
        around = {}
        if normals is None:
            for k, face in enumerate(faces):
                for v in face:
                    around.setdefault(v, []).append(k)
        limit = math.cos(math.radians(sharp))
        for k, face in enumerate(faces):
            if flat[k].length < 0.5:
                continue
            self.faces.append([base + v for v in face])
            self.mats.append(mat)
            if normals:
                self.normals.append([Vector(normals[v]) for v in face])
            else:
                self.normals.append([sum((spread[j] for j in around[v] if flat[j].dot(flat[k]) > limit), Vector()).normalized() for v in face])
        return self

    def put(self, other, place):
        """Another shape, moved by a matrix."""
        base = len(self.verts)
        turn = place.to_3x3().inverted().transposed()
        flip = place.determinant() < 0
        self.verts += [place @ v for v in other.verts]
        for face, normals, mat in zip(other.faces, other.normals, other.mats):
            step = -1 if flip else 1
            self.faces.append([base + v for v in face][::step])
            self.normals.append([(turn @ n).normalized() for n in normals][::step])
            self.mats.append(mat)
        return self


def frame(origin, a, b):
    """A matrix whose x and y lie along `a` and `b`, and z along their normal."""
    a, b = Vector(a).normalized(), Vector(b).normalized()
    c = a.cross(b)
    m = Matrix((a, b, c)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


def fillet(points, radius, steps=4):
    """A polygon with round corners. `radius` is one for all, or one per corner."""
    out = []
    n = len(points)
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * n
    for i in range(n):
        p, before, after = Vector(points[i]), Vector(points[i - 1]), Vector(points[(i + 1) % n])
        a, b = (before - p).normalized(), (after - p).normalized()
        half = math.acos(max(-1, min(1, a.dot(b)))) / 2
        if radii[i] <= 0 or half > math.pi / 2 - 0.02:
            out.append(p)
            continue
        reach = min(radii[i] / math.tan(half), (before - p).length * 0.49, (after - p).length * 0.49)
        r = reach * math.tan(half)
        middle = p + (a + b).normalized() * (r / math.sin(half))
        start, end = p + a * reach - middle, p + b * reach - middle
        turn = start.angle_signed(end)
        for k in range(steps + 1):
            t = -turn * k / steps
            out.append(middle + Vector((start.x * math.cos(t) - start.y * math.sin(t), start.x * math.sin(t) + start.y * math.cos(t))))
    return out


def rect(x0, x1, y0, y1, radius=0, steps=4):
    return fillet([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], radius, steps) if radius else [Vector(p) for p in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]


def circle(x, y, r, n=14):
    return [Vector((x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n))) for k in range(n)]


def area(points):
    return sum(points[i - 1].x * points[i].y - points[i].x * points[i - 1].y for i in range(len(points))) / 2


def shrink(points, by):
    """The outline moved inward."""
    sign = 1 if area(points) > 0 else -1
    out = []
    n = len(points)
    for i in range(n):
        a, b = (points[i] - points[i - 1]).normalized(), (points[(i + 1) % n] - points[i]).normalized()
        na, nb = Vector((-a.y, a.x)) * sign, Vector((-b.y, b.x)) * sign
        m = (na + nb).normalized()
        out.append(points[i] + m * (by / max(0.4, m.dot(na))))
    return out


def inside(points, x, y):
    hit = False
    for i in range(len(points)):
        a, b = points[i - 1], points[i]
        if (a.y > y) != (b.y > y) and x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x:
            hit = not hit
    return hit


def depth_in(points, x, y):
    """How far a place lies inside an outline; negative outside."""
    best = 1e9
    for i in range(len(points)):
        a, b = points[i - 1], points[i]
        dx, dy = b.x - a.x, b.y - a.y
        t = max(0, min(1, ((x - a.x) * dx + (y - a.y) * dy) / ((dx * dx + dy * dy) or 1)))
        best = min(best, (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2)
    return math.sqrt(best) * (1 if inside(points, x, y) else -1)


class Press:
    """A field pressed into (or out of) a sheet: `height` within `outline`, over a slope `slope` wide."""

    def __init__(self, outline, height, slope=6):
        self.outline, self.height, self.slope = [Vector(p) for p in outline], height, slope
        xs, ys = [p.x for p in self.outline], [p.y for p in self.outline]
        self.box = min(xs), max(xs), min(ys), max(ys)

    def lines(self):
        return [self.outline if t == 0 else shrink(self.outline, self.slope * t) for t in (0, 0.3, 0.7, 1)]

    def at(self, x, y):
        if not (self.box[0] <= x <= self.box[1] and self.box[2] <= y <= self.box[3]):
            return 0
        t = max(0, min(1, depth_in(self.outline, x, y) / self.slope))
        return self.height * t * t * (3 - 2 * t)


class Profile:
    """A bent sheet seen from its edge: (a, b) corners with a bend radius each. `v` runs along it."""

    def __init__(self, points, radii, steps=4, outward=1):
        self.at_points = []
        n = len(points)
        for i in range(n):
            if 0 < i < n - 1 and radii[i]:
                self.at_points += fillet([points[i - 1], points[i], points[i + 1]], [0, radii[i], 0], steps)[1:-1]
            else:
                self.at_points.append(Vector(points[i]))
        self.v = [0]
        for i in range(1, len(self.at_points)):
            self.v.append(self.v[-1] + (self.at_points[i] - self.at_points[i - 1]).length)
        ways = [(self.at_points[i + 1] - self.at_points[i]).normalized() for i in range(len(self.at_points) - 1)]
        self.ways = []
        for i in range(len(self.at_points)):
            # At the ends of a bend the sheet is still straight.
            near = [w for w, span in ((ways[i - 1] if i else None, i - 1), (ways[i] if i < len(ways) else None, i)) if w]
            spans = [(self.at_points[k + 1] - self.at_points[k]).length for k in (i - 1, i) if 0 <= k < len(ways)]
            if len(near) == 2 and max(spans) > 3 * min(spans):
                self.ways.append(near[spans.index(max(spans))])
            else:
                self.ways.append(sum(near, Vector((0, 0))).normalized())
        self.outward = outward
        self.length = self.v[-1]

    def get(self, v):
        v = max(0, min(self.length, v))
        i = max(0, min(len(self.v) - 2, next((k for k in range(len(self.v) - 1) if self.v[k + 1] >= v), len(self.v) - 2)))
        t = (v - self.v[i]) / (self.v[i + 1] - self.v[i])
        way = self.ways[i].lerp(self.ways[i + 1], t).normalized()
        return self.at_points[i].lerp(self.at_points[i + 1], t), way, Vector((way.y, -way.x)) * self.outward

    def where(self, axis, value, after=0):
        """`v` of the first place whose a (0) or b (1) is `value`."""
        for i in range(len(self.v) - 1):
            p, q = self.at_points[i][axis], self.at_points[i + 1][axis]
            if self.v[i + 1] > after and min(p, q) <= value <= max(p, q) and p != q:
                return self.v[i] + (value - p) / (q - p) * (self.v[i + 1] - self.v[i])
        raise ValueError(value)


def sheet(geo, mat, outline, place, presses=(), holes=(), profile=None, rolls=None, rim=SHEET, extra=()):
    """
    A pressed steel sheet. Its points lie only where the metal bends, so it stays light, and its normals come from
    the pressed heights themselves. `place(u, a, b)` puts it into the pack; `rolls` is (from, to, radius): round edges along u.
    """
    outline = [Vector(p) for p in outline]
    holes = [[Vector(p) for p in hole] for hole in holes]
    loops = [outline, *holes, *extra]
    for press in presses:
        loops += press.lines()
    points, edges = [], []
    for loop in loops:
        base = len(points)
        points += [Vector((p.x, p.y)) for p in loop]
        edges += [(base + i, base + (i + 1) % len(loop)) for i in range(len(loop))]
    us, vs = [p.x for p in outline], [p.y for p in outline]
    u0, u1, v0, v1 = min(us) - 1, max(us) + 1, min(vs) - 1, max(vs) + 1

    def line(a, b):
        edges.append((len(points), len(points) + 1))
        points.extend([Vector(a), Vector(b)])

    if profile:
        for v in profile.v[1:-1]:
            line((u0, v), (u1, v))
    if rolls:
        lo, hi, r = rolls
        for k in (0.03, 0.15, 0.4, 0.7, 1):
            line((lo + r * k, v0), (lo + r * k, v1))
            line((hi - r * k, v0), (hi - r * k, v1))

    def height(u, v):
        h = sum(press.at(u, v) for press in presses)
        if rolls:
            for d in (u - rolls[0], rolls[1] - u):
                if d < rolls[2]:
                    x = rolls[2] - max(0, d)
                    h -= rolls[2] - math.sqrt(max(0, rolls[2] ** 2 - x * x))
        return h

    flat = profile or None

    def surface(u, v):
        (p, _, n) = flat.get(v) if flat else (Vector((v, 0)), None, None)
        h = height(u, v)
        return Vector(place(u, p.x + n.x * h, p.y + n.y * h)) if flat else Vector(place(u, v, h))

    found, _, tris, *_ = delaunay_2d_cdt(points, edges, [], 0, 1e-4)

    def within(x, y):
        return inside(outline, x, y) and not any(inside(hole, x, y) for hole in holes)

    kept = [t for t in tris if within(sum(found[i].x for i in t) / 3, sum(found[i].y for i in t) / 3)]
    used = sorted({i for t in kept for i in t})
    index = {old: new for new, old in enumerate(used)}
    verts, normals = [], []
    # The slope comes from the heights, never from the points: their rounding would show as facets on a flat, shiny sheet.
    e = 0.004
    zero = Vector(place(0, 0, 0))
    du = Vector(place(1, 0, 0)) - zero
    for i in used:
        u, v = found[i]
        verts.append(surface(u, v))
        way, n = flat.get(v)[1:] if flat else (Vector((1, 0)), Vector((0, 1)))
        hu = max(-6, min(6, (height(u + e, v) - height(u - e, v)) / (2 * e)))
        hv = (height(u, v + e) - height(u, v - e)) / (2 * e)
        dn, dt = Vector(place(0, n.x, n.y)) - zero, Vector(place(0, way.x, way.y)) - zero
        normals.append((dn - du * hu - dt * hv).normalized())
    faces = []
    for t in kept:
        a, b, c = (index[i] for i in t)
        n = (verts[b] - verts[a]).cross(verts[c] - verts[a])
        faces.append((a, b, c) if n.dot(normals[a] + normals[b] + normals[c]) > 0 else (a, c, b))
    geo.add(verts, faces, mat, normals)
    if rim:
        # The cut edge, so that the sheet doesn't look like paper.
        count = {}
        for f in faces:
            for i in range(3):
                pair = (f[i], f[(i + 1) % 3])
                count[pair] = True
        for (a, b) in [p for p in count if (p[1], p[0]) not in count]:
            out = (verts[b] - verts[a]).cross(normals[a]).normalized()
            geo.add([verts[a], verts[b], verts[b] - normals[b] * rim, verts[a] - normals[a] * rim], [(1, 0, 3, 2)], mat, [out] * 4)
    return geo


def box(geo, mat, x0, x1, y0, y1, z0, z1, bevel=1.5, steps=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((x0 + (v.co.x + 0.5) * (x1 - x0), y0 + (v.co.y + 0.5) * (y1 - y0), z0 + (v.co.z + 0.5) * (z1 - z0)))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=steps, profile=0.5, affect='EDGES')
    bm.verts.index_update()
    geo.add([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], mat, sharp=70)
    bm.free()
    return geo


def slab(geo, mat, outline, thick, place, holes=(), bevel=0.8, both=True):
    """A flat shape with a thickness and broken edges. `place` is a matrix: the outline in x and y, `thick` along z."""
    outline = [Vector(p) for p in outline]
    if area(outline) < 0:
        outline.reverse()
    holes = [list(map(Vector, h)) for h in holes]
    holes = [h if area(h) < 0 else h[::-1] for h in holes]
    loops = [outline, *holes]
    verts, faces, small = [], [], []
    for loop in loops:
        n = len(loop)
        # A hole grows where the outline shrinks.
        tight = shrink(loop, bevel) if loop is outline else shrink(loop, -bevel)
        base = len(verts)
        rows = [(tight if both else loop, 0), (loop, bevel if both else 0), (loop, thick - bevel), (tight, thick)]
        for points, z in rows:
            verts += [Vector((p.x, p.y, z)) for p in points]
        for row in range(3):
            if row == 0 and not both:
                continue
            for i in range(n):
                j = (i + 1) % n
                faces.append((base + row * n + i, base + row * n + j, base + (row + 1) * n + j, base + (row + 1) * n + i))
        small.append((base, n))
    for row, flip in ((0, True), (3, False)):
        if row == 0 and not both:
            continue
        ids, points, edges = [], [], []
        for base, n in small:
            start = len(points)
            ids += range(base + row * n, base + (row + 1) * n)
            points += [Vector((verts[base + row * n + i].x, verts[base + row * n + i].y)) for i in range(n)]
            edges += [(start + i, start + (i + 1) % n) for i in range(n)]
        found, _, tris, origin, *_ = delaunay_2d_cdt(points, edges, [], 0, 1e-5)
        cuts = [[points[k] for k in range(sum(n for _, n in small[:h]), sum(n for _, n in small[: h + 1]))] for h in range(len(small))]
        for t in tris:
            x, y = sum(found[i].x for i in t) / 3, sum(found[i].y for i in t) / 3
            if not inside(cuts[0], x, y) or any(inside(c, x, y) for c in cuts[1:]):
                continue
            a, b, c = (ids[origin[i][0]] for i in t)
            up = (verts[b] - verts[a]).cross(verts[c] - verts[a]).z > 0
            faces.append((a, b, c) if up != flip else (a, c, b))
    shape = Geo().add(verts, faces, mat, sharp=60)
    return geo.put(shape, place)


def lathe(geo, mat, rings, place, n=12, turn=0.0):
    """Rings of (radius, height) around z; a radius may be a function of the corner's index. Closed at the top."""
    verts, faces = [], []
    for r, z in rings:
        for k in range(n):
            t = 2 * math.pi * k / n + turn
            verts.append(Vector((r * math.cos(t), r * math.sin(t), z)))
    for row in range(len(rings) - 1):
        for k in range(n):
            j = (k + 1) % n
            faces.append((row * n + k, row * n + j, (row + 1) * n + j, (row + 1) * n + k))
    faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return geo.put(Geo().add(verts, faces, mat), place)


def bolt(geo, at, way, stud=0):
    """A hex bolt with its washer, or a nut on a stud. `way` points out of the metal."""
    way = Vector(way).normalized()
    side = Vector((0, 0, 1)).cross(way)
    side = side.normalized() if side.length > 0.1 else Vector((1, 0, 0))
    place = frame(at, side, way.cross(side))
    lathe(geo, 'zinc', [(8.2, 0), (6.8, 2)], place, 10)
    lathe(geo, 'zinc', [(5.9, 1.8), (5.9, 6.4), (4.9, 7.4)], place, 6)
    if stud:
        lathe(geo, 'steel-inner', [(3, 7), (3, stud - 1), (2.3, stud)], place, 8)


def spline(points, step):
    """Even steps along a smooth curve through the points."""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
    fine = []
    for i in range(1, len(pts) - 2):
        a, b, c, d = pts[i - 1 : i + 3]
        for k in range(24):
            t = k / 24
            fine.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    fine.append(pts[-2])
    out, rest = [fine[0]], 0
    total = sum((fine[i + 1] - fine[i]).length for i in range(len(fine) - 1))
    step = total / max(2, round(total / step))
    for i in range(len(fine) - 1):
        length = (fine[i + 1] - fine[i]).length
        while rest + length >= step:
            t = (step - rest) / length
            fine[i] = fine[i].lerp(fine[i + 1], t)
            out.append(fine[i].copy())
            length = (fine[i + 1] - fine[i]).length
            rest = 0
        rest += length
    if (out[-1] - fine[-1]).length > step / 2:
        out.append(fine[-1])
    return out


def tube(geo, mat, points, radius, step=8, n=8, ridge=0):
    """A cable along a curve. With a `ridge`, it's the corrugated tube around high-voltage cables."""
    line = spline(points, step / 2 if ridge else step)
    verts, faces, side = [], [], Vector((0.3, 0.5, 0.8))
    for i, p in enumerate(line):
        way = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
        side = (side - way * side.dot(way)).normalized()
        up = way.cross(side)
        r = radius - (ridge if i % 2 else 0)
        verts += [p + (side * math.cos(2 * math.pi * k / n) + up * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    for i in range(len(line) - 1):
        for k in range(n):
            j = (k + 1) % n
            faces.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
    faces += [tuple(range(n))[::-1], tuple(range(len(verts) - n, len(verts)))]
    return geo.add(verts, faces, mat, sharp=85)


def loft(geo, mat, sections, caps=(True, True)):
    """A hose through outlines that have the same number of points each, given in 3D."""
    n = len(sections[0])
    verts = [Vector(p) for s in sections for p in s]
    faces = []
    for i in range(len(sections) - 1):
        for k in range(n):
            j = (k + 1) % n
            faces.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
    middle = sum((Vector(p) for p in sections[0]), Vector()) / n
    a, b, c = (verts[i] for i in faces[0][:3])
    if (b - a).cross(c - a).dot(a - middle) < 0:
        faces = [f[::-1] for f in faces]
        ends = tuple(range(n)), tuple(range(len(verts) - n, len(verts)))[::-1]
    else:
        ends = tuple(range(n))[::-1], tuple(range(len(verts) - n, len(verts)))
    faces += [end for end, wanted in zip(ends, caps) if wanted]
    return geo.add(verts, faces, mat, sharp=50)


# ---------------------------------------------------------------- Nodes

materials, meshes = {}, {}


def material(name):
    if name not in materials:
        color, metal, rough = LOOKS[name]
        m = materials[name] = bpy.data.materials.new(name)
        m.use_nodes = True
        shader = m.node_tree.nodes['Principled BSDF']
        rgb = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        shader.inputs['Base Color'].default_value = [*((c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in rgb), 1]
        shader.inputs['Metallic'].default_value = metal
        shader.inputs['Roughness'].default_value = rough
        m.use_backface_culling = name not in TWO_SIDED
    return materials[name]


def mesh_of(name, geo, origin):
    """A Blender mesh whose own middle is `origin`."""
    mesh = bpy.data.meshes.new(name)
    zero = to_blender(origin)
    mesh.from_pydata([to_blender(v) - zero for v in geo.verts], [], geo.faces)
    used = list(dict.fromkeys(geo.mats))
    for m in used:
        mesh.materials.append(material(m))
    mesh.polygons.foreach_set('material_index', [used.index(m) for m in geo.mats])
    mesh.polygons.foreach_set('use_smooth', [True] * len(geo.faces))
    mesh.normals_split_custom_set([(-n.y, n.x, n.z) for face in geo.normals for n in face])
    mesh.update()
    return mesh


world = {}


def node(name, parent=None, at=None, geo=None, mesh=None, **extras):
    """A named node at `at` (the pack's frame). Without a place it shares its parent's."""
    at = Vector(at) if at is not None else (world[parent] if parent else Vector((CASE_LENGTH / 2, 0, 0)))
    data = mesh or (mesh_of(name, geo, at) if geo else None)
    thing = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(thing)
    world[name] = at
    thing.location = to_blender(at) - (to_blender(world[parent]) if parent else Vector())
    if parent:
        thing.parent = bpy.data.objects[parent]
    for key, value in extras.items():
        thing[key] = value
    return thing


# ---------------------------------------------------------------- The parts


def wave(x, phase=0):
    """The floor flange's wavy edge: wide where a bolt goes through."""
    near = min(abs(x - b) for b in (*FLANGE_HOLES, *FLANGE_BOLTS))
    t = max(0, min(1, (near - 10) / 26))
    return 9 * t * t * (3 - 2 * t)


def side_shell(side):
    """The tall box's pressed side with its floor flange, and the nose's side plate in front of it."""
    geo = Geo()
    place = lambda u, a, b: (u, side * a, b)
    half = FLANGE_WIDTH / 2
    bend = Profile([(half, 2), (BODY, 2), (BODY, LID), (BODY - 22, LID)], [0, 7, 11, 0], 4, 1)
    z = lambda value: bend.where(1, value, 25)
    x0, x1, z0, z1, deep = RECESS
    fields = [(x0, RECESS_RIBS[0][0] + 7), (RECESS_RIBS[0][1] - 7, RECESS_RIBS[1][0] + 7), (RECESS_RIBS[1][1] - 7, x1)]
    presses = [Press(rect(a, b, z(z0), z(z1), [14 if a == x0 else 8, 14 if b == x1 else 8, 14 if b == x1 else 8, 14 if a == x0 else 8]), -deep, 7) for a, b in fields]
    presses += [Press(rect(a, b, z(LID - 38), z(LID - 14), 6, 3), -3.5, 5) for a, b in TOP_STEPS]
    presses += [Press(rect(SHELL_FRONT + 26, 850, z(24), z(CREASE), 9), -4, 7)]
    presses += [Press(rect(x - 34, x + 34, z(31), z(59), 7, 3), -2.5, 5) for x, _ in LOW_BOLTS]
    presses += [Press(circle(CASE_LENGTH + 4, z(183), 27, 20), -6, 8)]
    presses += [Press(rect(SHELL_FRONT - 20, SHELL_FRONT + 22, z(20), z(LID - 14), 6, 3), -3, 6)]
    edge = [Vector((x, wave(x))) for x in range(SHELL_FRONT, CASE_LENGTH + 1, 11)]
    if edge[-1].x < CASE_LENGTH:
        edge.append(Vector((CASE_LENGTH, 0)))
    outline = edge + [Vector((CASE_LENGTH, bend.length)), Vector((SHELL_FRONT, bend.length))]
    holes = [circle(x, 10, 5.5) for x in FLANGE_HOLES if x > SHELL_FRONT]
    sheet(geo, 'steel', outline, place, presses, holes, bend)

    for x, height in SIDE_BOLTS:
        bolt(geo, (x, side * (BODY - deep), height), (0, side, 0))
    for x, height in LOW_BOLTS:
        bolt(geo, (x, side * (BODY - 6.5), height), (0, side, 0))
    for x in SIDE_BRACKETS:
        hat = Profile([(x - 30, 1.4), (x - 15, 1.4), (x - 12, 11), (x + 12, 11), (x + 15, 1.4), (x + 30, 1.4)], [0, 2, 2, 2, 2, 0], 1, -1)
        ends = fillet([(168, 0), (187, 0), (187, hat.length), (168, hat.length)], 7, 3)
        sheet(geo, 'steel-inner', ends, lambda u, a, b: (a, side * (BODY - deep + b), u), (), [circle(177, hat.length / 2, 3.5, 10)], hat)
        for foot in (x - 23, x + 23):
            lathe(geo, 'steel', [(4, 0), (3, 1.6)], frame((foot, side * (BODY - deep + 1.4), 177), (1, 0, 0), (0, 0, -side)), 10)
    for x in FLANGE_BOLTS:
        bolt(geo, (x, side * (half - 10), 2), (0, 0, 1))
    for x in (334, 705):
        box(geo, 'steel', x - 8, x + 8, min(side * 87, side * 97), max(side * 87, side * 97), 34, 38, 1)
        box(geo, 'steel', x - 8, x + 8, min(side * 94, side * 97), max(side * 94, side * 97), 34, 48, 1)

    # The nose's side plate.
    low = Profile([(half, 2.5), (BODY + 0.6, 2.5), (BODY + 0.6, LID)], [0, 7, 0], 4, 1)
    y = lambda value: low.where(1, value, 25)
    end = SHELL_FRONT + 14
    shape = [(1, 112), (1, 162), (12, NOSE_TOP - 6), (176, NOSE_TOP - 6), (182, 240), (198, 264), (end, 256)]
    top = fillet([(14, y(40)), *((a, y(b)) for a, b in shape), (end, y(22))], [18, 20, 14, 10, 12, 14, 12, 8, 0], 3)
    edge = [Vector((x, wave(x))) for x in range(24, end, 9)] + [Vector((end, wave(end)))]
    outline = edge + top[::-1]
    if side < 0:
        pad = fillet([(46, y(168)), (140, y(166)), (184, y(210)), (220, y(208)), (220, y(108)), (204, y(66)), (62, y(44)), (28, y(84))], [14, 24, 14, 14, 14, 18, 18, 18], 4)
        pads = [Press(pad, 4.5, 8)]
        bolts = [(230, 86), (27, 48), (15, 138)]
    else:
        pads = [
            Press(fillet([(30, y(166)), (106, y(166)), (106, y(120)), (26, y(120))], 12, 4), 4, 7),
            Press(fillet([(92, y(40)), (150, y(108)), (162, y(108)), (150, y(40))], 8, 4), 4, 7),
            Press(fillet([(172, y(40)), (180, y(160)), (222, y(200)), (224, y(40))], 12, 4), 4, 7),
            Press(circle(60, y(74), 19, 18), 4, 6),
        ]
        bolts = [(236, 60), (128, 140), (15, 138)]
    sheet(geo, 'steel', outline, place, pads, [circle(121, 10, 5.5)], low)
    for x, height in bolts:
        bolt(geo, (x, side * (BODY + 0.6), height), (0, side, 0))

    # The warning label: only its fields, no copied text.
    a, b, c, d = LABEL_LEFT if side < 0 else LABEL_RIGHT
    paint = lambda mat, p, q, r, s, lift: slab(geo, mat, rect(p, q, r, s), 0.3, frame((0, side * (BODY + lift), 0), (1, 0, 0) if side < 0 else (1, 0, 0), (0, 0, 1)) if side < 0 else Matrix(((1, 0, 0, 0), (0, 0, 1, BODY + lift), (0, 1, 0, 0), (0, 0, 0, 1))), (), 0.05, False)
    paint('label', a, b, c, d, 0.15)
    first = a if side < 0 else b - 90
    signs = (first + 3, first + 47) if side < 0 else (first + 3, first + 44)
    paint('label-red', *signs, d - 15, d - 3, 0.5)
    for k in range(3):
        for row in range(2):
            paint(('label-yellow', 'label-red', 'label-blue')[(k + row) % 3], signs[0] + 3 + k * 14, signs[0] + 12 + k * 14, d - 28 - row * 13, d - 19 - row * 13, 0.5)
    text = (first + 53, b - 6) if side < 0 else (a + 6, first - 4)
    for k in range(7):
        paint('label-ink', text[0], text[1] - (26 if k % 3 == 2 else 0), d - 9 - k * 7, d - 6.4 - k * 7, 0.5)
    return geo


def case_top():
    geo = Geo()
    x0, x1 = SHIELD[3] - 12, CASE_LENGTH - 2
    place = lambda u, v, h: (v, u, LID + 1.6 + h)
    presses = [Press(rect(-46, 70, a, b, 9, 3), 3, 6) for a, b in ((290, 372), (438, 515), (530, 636), (704, 790))]
    sheet(geo, 'steel', rect(-80, 80, x0, x1, 5, 3), place, presses)
    for x in (276, 532, 816):
        bolt(geo, (x, -62, LID + 1.6), (0, 0, 1), 17)
        bolt(geo, (x + (18 if x == 532 else 0), 72, LID + 1.6), (0, 0, 1), 17)
    for x in LID_BRACKETS:
        top = TOTAL_HEIGHT - 1.4
        low = LID + 3
        hat = Profile([(-82, low), (-66, low), (-60, low + 17), (-50, top), (50, top), (60, low + 17), (66, low), (82, low)], [0, 5, 6, 7, 7, 6, 5, 0], 2, -1)
        outline = fillet([(x - 20, 0), (x + 20, 0), (x + 20, hat.length), (x - 20, hat.length)], 6, 3)
        middle = hat.length / 2
        ridge = [Press(rect(x - 11, x + 11, middle - 42, middle + 42, 7, 3), 2.6, 5)]
        sheet(geo, 'steel', outline, lambda u, a, b: (u, a, b), ridge, [circle(x, 9, 3.5, 10), circle(x, hat.length - 9, 3.5, 10)], hat)
    # The two tongues at the rear that the ducts hang on.
    for y in (-34, 34):
        slab(geo, 'steel', fillet([(y - 14, LID - 34), (y + 14, LID - 34), (y + 14, LID + 1), (y - 14, LID + 1)], [11, 11, 0, 0], 3), 1.6, frame((CASE_LENGTH - 3, 0, 0), (0, 1, 0), (0, 0, 1)), [circle(y, LID - 20, 4, 10)], 0.4)
    flat = lambda mat, a, b, c, d, lift: slab(geo, mat, rect(a, b, c, d), 0.3, frame((0, 0, LID + 4.6 + lift), (1, 0, 0), (0, 1, 0)), (), 0.05, False)
    flat('label', 296, 366, -30, 4, 0.15)
    flat('label-blue', 298, 312, -28, 2, 0.5)
    for k in range(4):
        flat('label-ink', 318, 360 - 12 * (k % 2), -26 + k * 7, -23.4 + k * 7, 0.5)
    return geo


def case_front():
    """Toyota's "shield": the nose's cover, which steps up to the lid."""
    geo = Geo()
    foot, neck, shoulder, end = SHIELD
    top = LID + 4
    bend = Profile([(1, 44), (1, NOSE_TOP), (foot, NOSE_TOP + 2), (neck, 288), (shoulder, top), (end, top)], [0, 14, 9, 22, 14, 0], 4, -1)
    half = BODY + 2
    a, b, c, d = WINDOW
    on = lambda x: bend.where(0, x, 150)
    hole = fillet([(c, on(a)), (d, on(a)), (d, on(b)), (c + 14, on(b)), (c + 14, on(b) - 12), (c, on(b) - 12)], 5, 3)
    presses = [
        Press(rect(-74, -12, on(22), on(70), 10), 2.5, 7),
        Press(rect(-34, 40, bend.where(1, 214, 150), bend.where(1, 316, 150), 12), -3, 7),
    ]
    sheet(geo, 'steel', rect(-half, half, 0, bend.length), lambda u, p, q: (p, u, q), presses, [hole], bend, (-half, half, 9))
    # Its cheeks.
    for side in (-1, 1):
        shape = fillet([(foot + 7, NOSE_TOP - 12), (neck + 8.5, 286), (shoulder + 4, top - 8.6), (end, top - 8.6), (end, 300), (250, 262), (244, 216), (214, 200), (204, NOSE_TOP - 12)], [4, 14, 9, 0, 6, 12, 12, 10, 4], 3)
        sheet(geo, 'steel', shape, lambda u, v, h: (u, side * (half - 0.2 + h), v), [Press(circle(224, 238, 15, 16), -1.8, 4)])
        bolt(geo, (224, side * (half - 1.8), 238), (0, side, 0))
    # The sleeve that the high-voltage cables come out of.
    front, y0, y1, z0, z1 = HOOD
    ring = lambda x, grow: [(x, p.x, p.y) for p in rect(y0 - grow, y1 + grow, z0 - grow, z1 + grow, 12 + grow)]
    loft(geo, 'steel', [ring(2, 7), ring(-2, 2), ring(-6, 0), ring(front, 0)], (False, False))
    loft(geo, 'steel', [ring(front, 0), ring(front, -1.4), ring(0, -1.4)], (False, False))
    # Clips for the wiring that passes by, and the orange warning beside the plug.
    box(geo, 'black', 128, 176, -58, -48, NOSE_TOP + 2, NOSE_TOP + 10, 2)
    box(geo, 'black', neck - 13, neck - 3, -70, -14, 236, 246, 2)
    flat = lambda mat, p, q, r, s, lift: slab(geo, mat, rect(p, q, r, s), 0.3, frame((0, 0, NOSE_TOP + 1.9 + lift), (1, 0, 0), (0, 1, 0)), (), 0.05, False)
    flat('label', 90, 158, -40, -6, 0.15)
    flat('orange', 92, 122, -38, -8, 0.5)
    for k in range(4):
        flat('label-ink', 126, 154 - 8 * (k % 2), -36 + k * 7.6, -33 + k * 7.6, 0.5)
    return geo


def case_base():
    geo = Geo()
    half = FLANGE_WIDTH / 2
    xs = list(range(16, CASE_LENGTH, 9)) + [CASE_LENGTH]
    edge = lambda x: half - 1 - max(wave(x), 26 * max(0, 1 - (x - 16) / 22) ** 2)
    outline = [Vector((x, edge(x))) for x in xs] + [Vector((x, -edge(x))) for x in reversed(xs)]
    presses = [Press(rect(a, b, -66, 66, 12), 4, 8) for a, b in ((50, 220), (262, 420), (440, 598), (618, 776))]
    holes = [circle(x, s * (half - 10), 5.5) for x in FLANGE_HOLES for s in (-1, 1)]
    sheet(geo, 'steel', outline, lambda u, v, h: (u, v, 0.2 + h), presses, holes)
    # The cross members that the lower stack stands on.
    for x in (290, 510, 735):
        box(geo, 'steel-inner', x - 14, x + 14, -78, 78, 2, 20, 3)
    return geo


def cell_mesh():
    """One cell around its own middle, terminals up."""
    geo = Geo()
    thick, wide, tall = CELL
    t, w, h = thick / 2, wide / 2, tall / 2
    outline = lambda by: rect(-t + by, t - by, -w + by, w - by, 2.2 - by, 1)
    # A can with a lid that sits a little deeper than its seam.
    rings = [(0.8, -h), (0, -h + 0.8), (0, h - 0.9), (0.9, h), (1.9, h - 0.9)]
    loft(geo, 'cell', [[(p.x, p.y, z) for p in outline(by)] for by, z in rings])
    raised = lambda x, y0, y1, up: loft(geo, 'cell', [[(p.x, p.y, z) for p in rect(-x + by, x - by, y0 + by, y1 - by, 1.4, 1)] for by, z in ((0, h - 1), (0.6, h - 0.9 + up))], (False, True))
    raised(3.4, -9, 9, 0.9)
    for y in (-BUS_ROW[0], BUS_ROW[0]):
        raised(4.4, y - 8, y + 8, 2.4)
        lathe(geo, 'cell', [(2.6, 1), (2.2, 13)], frame((0, y, h), (1, 0, 0), (0, 1, 0)), 6)
    return geo


def spacers_mesh():
    """The black frames of one block, around its middle: they hold seven cells apart, and air passes between their ribs."""
    geo = Geo()
    _, wide, tall = CELL
    w, h = wide / 2, tall / 2
    long = CELLS_PER_BLOCK * PITCH / 2
    gap = PITCH - CELL[0]
    for k in range(CELLS_PER_BLOCK):
        x = -long + (k + 1) * PITCH - gap / 2
        box(geo, 'black', x - 0.5, x + 0.5, -w + 1, w - 1, -h + 1, h - 1, 0)
        for r in range(5):
            z = -h + 21 + r * 17.5
            box(geo, 'black', x - gap / 2 + 0.05, x + gap / 2 - 0.05, -w - 0.6, w + 0.6, z - 1.3, z + 1.3, 0)
    for side in (-1, 1):
        for z0, z1 in ((-h - 1.5, -h + 10), (h - 12, h - 0.5)):
            box(geo, 'black', -long + 0.3, long - 0.3, min(side * (w - 0.5), side * (w + 2.4)), max(side * (w - 0.5), side * (w + 2.4)), z0, z1, 0)
            for k in range(CELLS_PER_BLOCK if z0 > 0 else 0):
                x = -long + (k + 0.5) * PITCH - gap / 2
                box(geo, 'black', x - 4.6, x + 4.6, min(side * (w + 1), side * (w + 3.6)), max(side * (w + 1), side * (w + 3.6)), z0 + 2.5, z1 - 2.5, 0)
    return geo


def bus_row(shifted):
    """One row of clip-together orange covers over a stack, the plates in them, and the nuts. Every plate joins two cells."""
    geo = Geo()
    _, wide, tall = BUS_ROW
    count = BLOCKS_PER_STACK * CELLS_PER_BLOCK
    half = count * PITCH / 2
    center = lambda k: -half + k * PITCH + CELL[0] / 2
    groups = [[0], *[[k, k + 1] for k in range(1, count - 1, 2)], [count - 1]] if shifted else [[k, k + 1] for k in range(0, count, 2)]
    for cells in groups:
        a, b = center(cells[0]) - PITCH / 2 + 0.6, center(cells[-1]) + PITCH / 2 - 0.6
        holes = [rect(center(k) - 5.6, center(k) + 5.6, -7, 6) for k in cells]
        slab(geo, 'orange', rect(a, b, -wide / 2, wide / 2), 3, frame((0, 0, 7), (1, 0, 0), (0, 1, 0)), holes, 0.6, False)
        # The tall outer wall with its clip, and the low inner one.
        box(geo, 'orange', a, b, wide / 2 - 2.4, wide / 2, -4, tall - 1.5, 0.7)
        box(geo, 'orange', (a + b) / 2 - 5, (a + b) / 2 + 5, wide / 2 - 0.4, wide / 2 + 1.6, 0, tall - 5, 0)
        box(geo, 'orange', a + 1.5, b - 1.5, wide / 2 - 7, wide / 2 - 2, 9.6, tall, 0)
        box(geo, 'orange', a, b, -wide / 2, -wide / 2 + 2, 0, tall - 5, 0)
        box(geo, 'plate', a + 3.5, b - 3.5, -8.5, 7.5, 2.2, 4, 0)
        for k in cells:
            lathe(geo, 'zinc', [(5, 4), (5, 9.2), (4.2, 10)], frame((center(k), 0, 0), (1, 0, 0), (0, 1, 0)), 6)
    return geo


STACK_LENGTH = BLOCKS_PER_STACK * CELLS_PER_BLOCK * PITCH
STACK_MIDDLE = STACK_FRONT + STACK_LENGTH / 2


def stack_frame(tier):
    """What presses 28 cells together: end plates, the strips along the edges, and a strap after every seventh cell."""
    geo = Geo()
    floor = STACK_FLOOR[tier]
    middle, top = floor + CELL[2] / 2, floor + CELL[2]
    rear = STACK_FRONT + STACK_LENGTH
    box(geo, 'steel-inner', STACK_FRONT - 8, STACK_FRONT - 1, -56, 56, floor - 2, top + 1, 2)
    box(geo, 'steel-inner', rear, rear + 6, -56, 56, floor - 2, top + 1, 2)
    for x in (-18, 18):
        for z in (30, 82):
            bolt(geo, (STACK_FRONT - 8, x * 1.6, floor + z), (-1, 0, 0))
    for side in (-1, 1):
        y = sorted((side * 58.2, side * 60))
        for z0, z1 in ((floor + 1, floor + 4), (top - 3, top + 1)):
            box(geo, 'steel-inner', STACK_FRONT - 6, rear + 5, *y, z0, z1, 0.6)
        for k in range(1, BLOCKS_PER_STACK):
            x = STACK_FRONT + k * CELLS_PER_BLOCK * PITCH - (PITCH - CELL[0]) / 2
            box(geo, 'steel-inner', x - 5, x + 5, *sorted((side * 58, side * 60.6)), floor, top - 1, 0.8)
            box(geo, 'steel-inner', x - 9, x + 9, *sorted((side * 58, side * 63)), top - 9, top - 3, 1)
    # The pressed plate that closes the stack behind, between the two air openings.
    base = floor - 6
    place = lambda u, v, h: (END_PLATE + h, u, v)
    outline = fillet([(-52, base), (52, base), (52, base + 118), (66, base + 126), (66, base + 142), (-66, base + 142), (-66, base + 126), (-52, base + 118)], [0, 0, 6, 6, 4, 4, 6, 6], 3)
    presses = [Press(fillet([(-36, base + 16), (36, base + 16), (36, base + 112), (-36, base + 112)], 14), 9, 11), Press(rect(-24, 24, base + 58, base + 74, 7), -4, 6)]
    sheet(geo, 'steel-inner', outline, place, presses)
    for y in (-22, 22):
        for z in (30, 98):
            bolt(geo, (END_PLATE + 9, y, base + z), (1, 0, 0))
    # Its foot, bolted to what it stands on.
    foot = [Vector((p.x, p.y)) for p in fillet([(-60, END_PLATE), (60, END_PLATE), (52, 806), (20, 812), (0, 800), (-20, 812), (-52, 806)], [0, 0, 8, 8, 14, 8, 8], 3)]
    slab(geo, 'steel-inner', foot, 1.6, frame((0, 0, base), (0, 1, 0), (-1, 0, 0)) @ Matrix.Diagonal((1, -1, 1, 1)), (), 0.4)
    for y in (-34, 34):
        bolt(geo, (797, y, base + 1.6), (0, 0, 1), 16)
    return geo


def rails():
    """The steel rails between the stacks: the upper one stands on them."""
    geo = Geo()
    low, high = RAIL
    dips = (300, 455, 545, 690)
    for side in (-1, 1):
        bend = Profile([(80, low - 14), (80, high), (56, high)], [0, 5, 0], 3, 1)

        def edge(x):
            t = max(0, 1 - min(abs(x - d) for d in dips) / 36)
            return 14 * (1 - t * t * (3 - 2 * t))

        xs = list(range(252, 770, 12)) + [772]
        outline = [Vector((x, edge(x))) for x in xs] + [Vector((772, bend.length)), Vector((252, bend.length))]
        sheet(geo, 'steel-inner', outline, lambda u, a, b: (u, side * a, b), (), [circle(d, 9, 3.6, 10) for d in dips], bend)
        # The feet of the upper stack, which the case's side bolts reach.
        for x in (417, 535, 650):
            tab = fillet([(x - 21, high - 2), (x + 21, high - 2), (x + 21, high + 18), (x + 7, high + 18), (x + 5, high + 23), (x - 5, high + 23), (x - 7, high + 18), (x - 21, high + 18)], [5, 5, 5, 2, 2, 2, 2, 5], 2)
            place = frame((0, side * 80.4, 0), (1, 0, 0), (0, 0, 1)) if side < 0 else Matrix(((1, 0, 0, 0), (0, 0, 1, 80.4), (0, 1, 0, 0), (0, 0, 0, 1)))
            slab(geo, 'steel-inner', tab, 2, place, [circle(x, high + 8, 4, 10)], 0.5)
    for x in (300, 510, 725):
        box(geo, 'steel-inner', x - 12, x + 12, -78, 78, high - 7, high - 1.5, 1.5)
    return geo


def channel(side):
    """The black air channels along one side of both stacks, up to their mouths in the rear."""
    geo = Geo()
    inner, outer = CHANNEL
    wide, tall, off, heights = MOUTH
    for tier, floor in enumerate(STACK_FLOOR):
        lo, hi = floor + 6, floor + CELL[2] - 13
        bend = Profile([(inner + 3, lo), (outer, lo), (outer, hi), (inner + 3, hi)], [0, 8, 8, 0], 3, 1)
        v = lambda z: bend.where(1, z, 20)
        ribs = [Press(rect(STACK_FRONT + 14, 752, v(lo + 16 + k * 24), v(lo + 28 + k * 24), 5, 3), -1.6, 4) for k in range(3)]
        sheet(geo, 'black', rect(STACK_FRONT - 4, 764, 0, bend.length), lambda u, a, b: (u, side * a, b), ribs, (), bend)
        z0, z1 = heights[tier] - tall / 2, heights[tier] + tall / 2
        y0, y1 = off - wide / 2, off + wide / 2
        ring = lambda x, grow, a=y0, b=y1, c=z0, d=z1: [(x, side * p.x, p.y) for p in rect(a - grow, b + grow, c - grow, d + grow, 9 + grow, 3)]
        start = [(764, side * p.x, p.y) for p in rect(inner + 2, outer, lo, hi, 8, 3)]
        loft(geo, 'black-gloss', [start, ring(776, 0), ring(CASE_LENGTH - 5, 0), ring(CASE_LENGTH - 4, 0.5), ring(CASE_LENGTH - 1, 0.5), ring(CASE_LENGTH, -0.6), ring(CASE_LENGTH, -1.6), ring(CASE_LENGTH - 2, -2.2), ring(766, -2.2)], (False, False))
    return geo


def duct(side):
    """The tall black duct behind one side: it joins the upper and the lower opening, and goes down to the floor."""
    geo = Geo()
    foot = DUCT_FOOT[0 if side < 0 else 1]
    back = CASE_LENGTH + DUCT_DEPTH
    front = CASE_LENGTH + 2
    # Height, front, rear, and inner and outer edge. The left one ends wider.
    flare = 9 if side < 0 else 3
    levels = [
        (foot, front - 2, back + 4 + flare, 42 - flare, 96), (foot + 12, front - 2, back + 5 + flare, 42 - flare, 96),
        (58, front, back + 5, 46, 95), (112, front, back + 2, 47, 94), (138, front, back - 5, 48, 93), (170, front, back - 6, 48, 93),
        (196, front, back - 2, 48, 93), (250, front, back - 4, 48, 93), (284, front, back - 8, 49, 92), (301, front + 1, back - 17, 51, 90), (309, front + 5, back - 27, 55, 86),
    ]  # fmt: skip
    loft(geo, 'black-gloss', [[(p.x, side * p.y, z) for p in rect(a, b, c, d, min(12, (b - a) / 2.3), 3)] for z, a, b, c, d in levels], (True, True))
    # The tongue that bolts it to the case, and a raised field for the side's name.
    box(geo, 'black-gloss', front, front + 5, *sorted((side * 23, side * 62)), LID - 52, LID - 8, 2)
    bolt(geo, (front + 5, side * 34, LID - 20), (1, 0, 0))
    box(geo, 'black-gloss', back - 10, back - 1.6, *sorted((side * 60, side * 82)), 212, 238, 1.5)
    return geo


def ecu():
    geo = Geo()
    x0, x1, z0, z1 = ECU
    up = frame((0, -86, 0), (0, 0, 1), (1, 0, 0))
    slab(geo, 'aluminum', rect(z0, z1, x0, x1, 9), 5, up, (), 1.2)
    slab(geo, 'aluminum', rect(z0 + 6, z1 - 7, x0 + 7, x1 - 7, 9), 22, up @ Matrix.Translation((0, 0, 4)), (), 3.5)
    slab(geo, 'aluminum', rect(z0 + 22, z1 - 24, x0 + 26, x1 - 26, 8), 2.5, up @ Matrix.Translation((0, 0, 25.5)), (), 1.2)
    slab(geo, 'aluminum', rect(z0 + 8, z1 - 9, x0 + 9, x1 - 9, 9), 3.4, frame((0, -85.5, 0), (1, 0, 0), (0, 0, 1)) @ Matrix(((0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))), (), 2)
    for x in (x0 + 12, x1 - 12):
        bolt(geo, (x, -88, z1 + 7), (0, 1, 0))
        slab(geo, 'aluminum', rect(z1 - 8, z1 + 15, x - 10, x + 10, 6, 3), 3, up, (), 0.6)
    # The wide orange connector takes the cells' sense wires, the white one goes to the car.
    box(geo, 'orange', 102, 168, -82, -64, z1 - 9, z1 + 8, 1.5)
    for k in range(5):
        box(geo, 'orange', 105 + k * 12.6, 114 + k * 12.6, -65, -62.6, z1 - 6, z1 + 5, 0.6)
    box(geo, 'connector', 56, 88, -80, -64, z1 - 9, z1 + 7, 1.5)
    box(geo, 'connector', 62, 82, -65, -62, z1 - 5, z1 + 3, 0.8)
    return geo


def relays():
    geo = Geo()
    x0, x1, y0, y1, z0, z1 = RELAY_BLOCK
    box(geo, 'black', x0 + 34, x1, y0, y1, z0, z0 + 34, 3)
    box(geo, 'black', x0, x0 + 38, y0 + 26, y1 - 6, z0, z0 + 22, 3)
    # Three relays side by side, and the current sensor behind them.
    for k in range(3):
        box(geo, 'black', x0 + 42 + k * 31, x0 + 70 + k * 31, y0 + 5, y0 + 47, z0 + 32, z1 - (0 if k < 2 else 14), 2.5)
    box(geo, 'label', x0 + 48, x0 + 64, y0 + 4.6, y0 + 5.2, z0 + 44, z0 + 60, 0)
    box(geo, 'black', x0 + 138, x1 - 4, y0 + 6, y0 + 44, z0 + 32, z1 - 24, 2)
    for y in (4, 50):
        slab(geo, 'zinc', rect(x0 + 5, x0 + 31, y - 13, y + 13, 2, 1), 2.4, frame((0, 0, z0 + 21), (1, 0, 0), (0, 1, 0)), (), 0.6)
        lathe(geo, 'zinc', [(4, 0), (4, 17), (3, 19)], frame((x0 + 18, y, z0 + 23), (1, 0, 0), (0, 1, 0)), 10)
    for y in (-16, 27, 72):
        box(geo, 'black', x0 + 2, x0 + 34, y - 3, y + 3, z0 + 18, z0 + 38, 1.5)
    # The service plug's black socket on its orange base.
    a, b, c, d = WINDOW
    box(geo, 'orange', a + 4, b - 4, c + 6, d - 4, z1 - 42, z1 + 14, 2.5)
    for x in (a + 12, b - 28):
        box(geo, 'orange', x, x + 16, d - 5, d - 1, z1 - 34, z1 + 6, 1.2)
    ring = lambda z, grow: [(p.x, p.y, z) for p in rect(a + 6 - grow, b - 6 + grow, c + 7 - grow, d - 7 + grow, 4 + grow, 2)]
    loft(geo, 'black', [ring(z1 + 12, 0), ring(NOSE_TOP - 9, 0), ring(NOSE_TOP - 8, -1), ring(NOSE_TOP - 8, -2.5), ring(z1 + 24, -3)], (False, True))
    return geo


PLUG_HINGE = (WINDOW[0] + 20, 38, NOSE_TOP + 15)


def service_plug():
    geo = Geo()
    a, b, c, d = WINDOW
    box(geo, 'plug', a + 11, b - 11, c + 12, d - 12, NOSE_TOP - 40, NOSE_TOP + 8, 2.5)
    box(geo, 'plug', a + 14, b - 26, c + 16, d - 16, NOSE_TOP + 6, NOSE_TOP + 16, 2.5)
    box(geo, 'plug', b - 28, b - 13, c + 20, d - 20, NOSE_TOP + 6, NOSE_TOP + 12, 1.5)
    for y in (c + 11, d - 17):
        box(geo, 'plug', a + 12, a + 30, y, y + 6, NOSE_TOP + 6, NOSE_TOP + 22, 1.8)
    return geo


def plug_handle():
    """The lever, folded flat. It swings up around `hinge` before the plug comes out."""
    geo = Geo()
    x, y, z = PLUG_HINGE
    outline = fillet([(x - 7, y - 25), (x + 66, y - 22), (x + 66, y + 22), (x - 7, y + 25)], [4, 13, 13, 4], 5)
    window = fillet([(x + 12, y - 15), (x + 56, y - 13), (x + 56, y + 13), (x + 12, y + 15)], [4, 7, 7, 4], 3)
    slab(geo, 'plug', outline, 8, frame((0, 0, z - 1), (1, 0, 0), (0, 1, 0)), [window], 1.8)
    for side in (-1, 1):
        lathe(geo, 'plug', [(6.5, 0), (6.5, 3), (5.5, 4)], frame((x, y + side * 24, z + 2), (1, 0, 0), (0, 0, -side)), 14)
    return geo


def wiring():
    """Orange tubes hold the high voltage, and thin wires in one of them tell the ECU every cell's voltage."""
    geo = Geo()
    top = STACK_FLOOR[1] + CELL[2] + 12
    # From the junction block up to the upper stack, down to the lower one, and from the service plug to both.
    tube(geo, 'orange', [(150, 30, 80), (178, 34, 104), (200, 34, 150), (214, 30, 220), (232, 24, 276), (262, 12, top + 4), (300, 6, top + 6)], 6.5, 7.6, 6, 1.3)
    tube(geo, 'orange', [(168, 58, 70), (196, 62, 104), (216, 58, 160), (224, 44, 226), (236, 30, 282), (262, 33, top + 4)], 5.8, 7.6, 6, 1.2)
    tube(geo, 'orange', [(160, 6, 62), (192, 4, 74), (222, 14, 104), (240, 30, 132), (262, 35, 146)], 5.8, 7.6, 6, 1.2)
    box(geo, 'orange', 203, 222, 48, 70, 118, 156, 2.5)
    box(geo, 'orange', 200, 225, 51, 67, 128, 146, 2)
    # The long cable over the upper stack, between its two rows of covers.
    tube(geo, 'orange', [(300, 6, top + 6), (360, 2, top + 5), (460, -1, top + 4), (565, 0, top + 4)], 6, 26, 10)
    # The sense wires: in a tube from both stacks, and open just before the ECU's connector.
    tube(geo, 'orange', [(256, -34, top + 3), (238, -34, 270), (224, -42, 214), (208, -52, 184), (190, -62, 176)], 7, 7.6, 6, 1.3)
    for k in range(5):
        mat = ('wire-brown', 'connector', 'wire-blue', 'rubber', 'wire-brown')[k]
        x = 108 + k * 13
        tube(geo, mat, [(192, -62 + (k - 2) * 2, 176), (178 - (4 - k) * 5, -66 + k, 176 + (k % 2) * 3), (x + 4, -73, 172), (x, -73, 158)], 1.7, 9, 5)
    # The black one to the car's own wiring, and its white connector.
    tube(geo, 'rubber', [(72, -72, 158), (78, -66, 168), (110, -52, 170), (160, -40, 160), (206, -28, 150), (222, -26, 126)], 4.5, 14, 7)
    box(geo, 'connector', 212, 232, -38, -16, 104, 128, 1.5)
    return geo


def busbar_lid():
    """The black sheet over the rear part of the upper stack's covers."""
    geo = Geo()
    z = STACK_FLOOR[1] + CELL[2] + BUS_ROW[2] + 1
    holes = [rect(x, x + 14, y, y + 4) for x, y in ((590, 10), (640, -24), (690, 14), (730, -20))]
    slab(geo, 'black-gloss', fillet([(562, -30), (572, -36), (756, -36), (756, 36), (572, 36), (562, 30)], 4, 2), 2, frame((0, 0, z), (1, 0, 0), (0, 1, 0)), holes, 0.6)
    return geo


# ---------------------------------------------------------------- Put it together


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    middle = CASE_LENGTH / 2
    # `out` is the way a part comes off, in meters: x to the car's left, y up, z to the front. The same words as in the car's file.
    table = {str(k): {'stack': ('lower', 'upper')[s], 'place': p + 1, 'cellOneInFront': f} for k, (s, p, f) in BLOCKS.items()}
    node('battery', None, (middle, 0, 0), blocks=table, blocksAssumed=BLOCKS_ASSUMED)

    node('case', 'battery')
    node('case-top', 'case', (middle, 0, LID), case_top(), out=[0, 0.24, 0])
    node('case-front', 'case', (130, 0, NOSE_TOP), case_front(), out=[0, 0.16, 0.2])
    node('case-sides', 'case')
    node('case-side-left', 'case-sides', (middle, -BODY, 160), side_shell(-1), out=[0.3, 0, 0])
    node('case-side-right', 'case-sides', (middle, BODY, 160), side_shell(1), out=[-0.3, 0, 0])
    node('case-base', 'case', (middle, 0, 0), case_base(), out=[0, -0.14, 0])

    node('frame', 'battery')
    node('frame-lower', 'frame', (STACK_MIDDLE, 0, STACK_FLOOR[0]), stack_frame(0), out=[0, 0, 0])
    node('frame-upper', 'frame', (STACK_MIDDLE, 0, STACK_FLOOR[1]), stack_frame(1), out=[0, 0.1, 0])
    node('rails', 'frame', (STACK_MIDDLE, 0, RAIL[1]), rails(), out=[0, 0.05, 0])

    cell, spacers = mesh_of('cell', cell_mesh(), (0, 0, 0)), mesh_of('spacers', spacers_mesh(), (0, 0, 0))
    span = CELLS_PER_BLOCK * PITCH
    for number, (stack, place, forward) in BLOCKS.items():
        name = f'block-{number}'
        at = Vector((STACK_FRONT + (place + 0.5) * span, 0, STACK_FLOOR[stack] + CELL[2] / 2))
        node(name, 'battery', at, stack=('lower', 'upper')[stack], out=[0, 0.1 * stack, 0])
        for k in range(CELLS_PER_BLOCK):
            slot = k if forward else CELLS_PER_BLOCK - 1 - k
            node(f'cell-{number}-{k + 1}', name, at + Vector((-span / 2 + slot * PITCH + CELL[0] / 2, 0, 0)), mesh=cell)
        node(f'spacers-{number}', name, at, mesh=spacers)

    node('busbars', 'battery')
    rows = [mesh_of('bus-row-a', bus_row(False), (0, 0, 0)), mesh_of('bus-row-b', bus_row(True), (0, 0, 0))]
    for tier, tier_name in enumerate(('lower', 'upper')):
        top = STACK_FLOOR[tier] + CELL[2]
        node(f'busbars-{tier_name}', 'busbars', (STACK_MIDDLE, 0, top), out=[0, 0.05 + 0.11 * tier, 0])
        for k, side in enumerate((1, -1)):
            row = node(f'busbars-{tier_name}-{"right" if side > 0 else "left"}', f'busbars-{tier_name}', (STACK_MIDDLE, side * BUS_ROW[0], top), mesh=rows[k])
            row.rotation_euler = (0, 0, 0 if side > 0 else math.pi)
    node('busbar-lid', 'busbars', (659, 0, 301), busbar_lid(), out=[0, 0.2, 0])

    node('wiring', 'battery', (210, 0, 180), wiring(), out=[0, 0.08, 0.1])
    node('ecu', 'battery', (112, -72, 90), ecu(), out=[0.14, 0.06, 0.16])
    node('relays', 'battery', (90, 20, 50), relays(), out=[0, 0, 0.2])
    node('service-plug', 'battery', (100, 38, NOSE_TOP), service_plug(), out=[0, 0.3, 0.2])
    # In the file's axes: turning around the car's crosswise axis lifts the lever's far end.
    # Packing moves and scales the nodes that hold a shape, so what turns is a node of its own above it.
    node('service-plug-handle', 'service-plug', PLUG_HINGE, hinge=[1, 0, 0], openAngle=math.radians(95))
    node('look-service-plug-handle', 'service-plug-handle', PLUG_HINGE, plug_handle())

    node('air-channels', 'battery')
    node('ducts', 'battery')
    for side, name in ((-1, 'left'), (1, 'right')):
        node(f'air-channel-{name}', 'air-channels', (STACK_MIDDLE, side * 74, 150), channel(side), out=[-side * 0.15, 0, 0])
        node(f'duct-{name}', 'ducts', (858, side * 70, 150), duct(side), out=[0, 0, -0.14])


def report():
    drawn = 0
    for thing in bpy.data.objects:
        if thing.type != 'MESH':
            continue
        n = sum(len(p.vertices) - 2 for p in thing.data.polygons)
        drawn += n
        if thing.data.users == 1 or thing.name in ('cell-1-1', 'spacers-1') or thing.name.startswith('busbars-lower'):
            print(f'{thing.name:24}{n:7} triangles x {thing.data.users}')
    corners = [thing.matrix_world @ Vector(c) for thing in bpy.data.objects if thing.type == 'MESH' and thing.name.startswith('case') for c in thing.bound_box]
    spans = [round((max(c[i] for c in corners) - min(c[i] for c in corners)) * 1000) for i in (1, 0, 2)]
    print(f'{drawn} triangles drawn. The case is {spans[0]} x {spans[1]} x {spans[2]} mm, with the cable sleeve in front and the studs.')
    print('Sizes: ' + ', '.join(f'{len(v)} {k}' for k, v in GRADES.items()))


if __name__ == '__main__':
    build()
    bpy.context.view_layer.update()
    report()
    with tempfile.TemporaryDirectory() as folder:
        raw = os.path.join(folder, 'battery.glb')
        bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', export_extras=True, export_yup=True, export_apply=False, export_texcoords=False, export_animations=False)
        result = subprocess.run(['node', os.path.join(HERE, 'pack.mjs'), raw, os.path.join(HERE, 'battery.glb')])
    sys.stdout.flush()
    # Blender ends with 0 even after an error, so say it ourselves.
    os._exit(result.returncode)
