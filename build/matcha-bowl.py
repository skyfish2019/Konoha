# Konoha喫茶(サンプル)の抹茶椀を描く。形も材質もこのスクリプトだけで作る(外部の素材は使わない)。
# 使い方: /Applications/Blender.app/Contents/MacOS/Blender -b -P build/matcha-bowl.py -- 出力.webp
import bpy, bmesh, math, random, sys
from mathutils import Vector, noise

OUT = sys.argv[sys.argv.index('--') + 1]
rnd = random.Random(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

SEG = 192
# 断面 (半径, 高さ): 高台の裏 → 外側 → 口縁 → 内側 → 見込みの中心
OUTER = [(0.0, 0.10), (0.36, 0.10), (0.40, 0.02), (0.50, 0.0), (0.53, 0.04), (0.54, 0.15),
         (0.68, 0.19), (0.86, 0.30), (0.98, 0.48), (1.035, 0.72), (1.04, 0.95), (1.025, 1.15), (1.012, 1.27)]
LIP = [(1.006, 1.305), (0.990, 1.322), (0.970, 1.318), (0.957, 1.300)]
INNER = [(0.950, 1.25), (0.955, 1.05), (0.945, 0.80), (0.89, 0.55), (0.76, 0.38), (0.52, 0.28), (0.25, 0.25), (0.0, 0.245)]
TEA_Z = 0.59

def wobble(theta, z):  # 手びねりらしい、わずかないびつさ(内外を同じだけ動かして厚みは保つ)
    k = min(1.0, max(0.0, (z - 0.15) / 1.1))
    n = noise.noise(Vector((math.cos(theta) * 1.3, math.sin(theta) * 1.3, z * 1.1)))
    return 1 + k * (0.022 * n + 0.008 * math.sin(2 * theta + 0.7)), k * 0.014 * math.sin(3 * theta + 1.9)

def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True

def lathe(name, profile, mats, foot_below=0.0):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r == 0.0:
            rings.append([bm.verts.new((0, 0, z))])
            continue
        ring = []
        for i in range(SEG):
            t = 2 * math.pi * i / SEG
            s, dz = wobble(t, z)
            ring.append(bm.verts.new((r * s * math.cos(t), r * s * math.sin(t), z + dz)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(SEG):
            j = (i + 1) % SEG
            if len(a) == 1:
                f = bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1:
                f = bm.faces.new((a[i], a[j], b[0]))
            else:
                f = bm.faces.new((a[i], a[j], b[j], b[i]))
            zmax = max(v.co.z for v in f.verts)
            f.material_index = 1 if zmax < foot_below else 0
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    for m in mats:
        me.materials.append(m)
    scene.collection.objects.link(obj)
    smooth(obj)
    mod = obj.modifiers.new('sub', 'SUBSURF')
    mod.levels = mod.render_levels = 2
    return obj

def material(name, stops, scale, rough, detail=8.0, bump=0.0, bump_scale=40.0, coat=0.0, spec=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = detail
    nz.inputs['Roughness'].default_value = 0.65
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = stops[0]
    els[1].position, els[1].color = stops[-1]
    for pos, col in stops[1:-1]:
        els.new(pos).color = col
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Specular'].default_value = spec
    bsdf.inputs['Clearcoat'].default_value = coat
    bsdf.inputs['Clearcoat Roughness'].default_value = 0.08
    if bump:
        nz2 = nt.nodes.new('ShaderNodeTexNoise')
        nz2.inputs['Scale'].default_value = bump_scale
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = 0.03
        nt.links.new(tc.outputs['Object'], nz2.inputs['Vector'])
        nt.links.new(nz2.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m

def rgb(h):  # sRGB の16進 → リニア
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

glaze = material('glaze', [(0.30, rgb('0e0d0b')), (0.48, rgb('1d1a13')), (0.62, rgb('39301c')), (0.74, rgb('4d3a22'))],
                 1.7, 0.16, bump=0.12, bump_scale=14, coat=0.35)
clay = material('clay', [(0.35, rgb('5a4332')), (0.65, rgb('8a6a50'))], 14, 0.85, bump=0.6, bump_scale=60, spec=0.2)
tea = material('tea', [(0.36, rgb('8fab45')), (0.50, rgb('aec565')), (0.64, rgb('d6e2a0'))],
               2.6, 0.48, bump=0.55, bump_scale=38, spec=0.35)
foam = material('foam', [(0.3, rgb('bdd177')), (0.7, rgb('e6efbe'))], 9, 0.22, spec=0.6)

lathe('bowl', OUTER + LIP + INNER, [glaze, clay], foot_below=0.165)

def inner_radius(z):
    pts = sorted((zz, r) for r, zz in INNER)
    for (z0, r0), (z1, r1) in zip(pts, pts[1:]):
        if z0 <= z <= z1:
            return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    return pts[-1][1]

R = inner_radius(TEA_Z) + 0.012
tea_profile = [(R * k, TEA_Z + 0.012 * max(0.0, k - 0.93) / 0.07) for k in (1.0, 0.97, 0.93, 0.8, 0.6, 0.4, 0.2)]
lathe('tea', tea_profile + [(0.0, TEA_Z)], [tea])

# 泡: 縁に沿った細かい泡と、表面に散る粒
def sphere(radius, loc):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
    me = bpy.data.meshes.new('b')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(foam)
    o = bpy.data.objects.new('b', me)
    o.location = loc
    scene.collection.objects.link(o)
    smooth(o)

def bubble(r_frac, theta, size):
    s, _ = wobble(theta, TEA_Z)
    d = R * r_frac * s
    sphere(size, (d * math.cos(theta), d * math.sin(theta), TEA_Z - size * 0.45))

for _ in range(1100):  # 縁
    bubble(1 - abs(rnd.gauss(0, 0.045)) - 0.012, rnd.uniform(0, 6.283), rnd.uniform(0.006, 0.019))
for _ in range(1600):  # 全面の細かい泡
    bubble(math.sqrt(rnd.random()) * 0.96, rnd.uniform(0, 6.283), rnd.uniform(0.003, 0.009))
for cx, cy, n in ((-0.22, 0.30, 44), (0.36, -0.10, 26), (0.05, 0.55, 22), (-0.45, -0.05, 14)):  # かたまり
    for _ in range(n):
        x, y = rnd.gauss(cx, 0.07), rnd.gauss(cy, 0.05)
        if math.hypot(x, y) < R * 0.95:
            size = rnd.uniform(0.008, 0.038)
            sphere(size, (x, y, TEA_Z - size * 0.4))

# 背景は透過。影はページ側の CSS で付ける(明るい背景でも縁が出ないように)

cam = bpy.data.cameras.new('cam')
cam.lens = 85
co = bpy.data.objects.new('cam', cam)
elev, dist = math.radians(40), 7.5
target = Vector((0, 0, 0.64))
co.location = target + Vector((0, -math.cos(elev) * dist, math.sin(elev) * dist))
co.rotation_euler = (target - co.location).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(co)
scene.camera = co

def area(loc, power, size, color):
    l = bpy.data.lights.new('a', 'AREA')
    l.energy, l.size, l.color = power, size, color
    o = bpy.data.objects.new('a', l)
    o.location = loc
    o.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)

area((-3.2, -1.6, 3.6), 190, 1.6, (1.0, 0.91, 0.78))   # 暖色の主光源
area((3.4, 2.4, 2.4), 150, 0.9, (0.86, 0.92, 1.0))     # 輪郭を出す背面光
area((2.8, -3.0, 1.4), 35, 3.0, (1.0, 0.95, 0.9))      # 弱い補助光
area((0.0, 0.6, 4.2), 55, 2.2, (1.0, 0.96, 0.88))      # 抹茶に落ちる上からの光

w = bpy.data.worlds.new('w')
scene.world = w
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.045, 0.04, 1)

scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = 'GPU'
except Exception as e:
    print('GPU unavailable:', e)
scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 880, 660
scene.view_settings.view_transform = 'Filmic'
scene.view_settings.look = 'Medium High Contrast'
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 88
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
