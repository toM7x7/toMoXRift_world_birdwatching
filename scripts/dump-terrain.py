# Dump scripts/terrain.py over a grid, for scripts/check-ground.ts (the TypeScript port must give the same values).
#   python scripts/dump-terrain.py  -> output/terrain-dump.json
#   npx --no-install tsx scripts/check-ground.ts
import json
import os
import random
import terrain as T

HERE = os.path.dirname(os.path.abspath(__file__))
STEP = 0.37
X0, X1, Z0, Z1 = -62.0, 80.0, -50.0, 62.0
pts = []
nx = int((X1 - X0) / STEP) + 1
nz = int((Z1 - Z0) / STEP) + 1
for j in range(nz):
    for i in range(nx):
        pts.append((X0 + i * STEP, Z0 + j * STEP))
# the named sample points of terrain.py, the far surroundings, and random points
pts += [(0, 46), (0, 11), (0, 3), (0, -5), (-10, -13), (5, -8), (0, -30.5), (0, -44), (-43, 13), (-43.5, 5.5), (-43, -2),
        (-51.5, 5), (-20, -33), (60, 16), (46, 16), (55, 20.5), (26, -16), (51.5, -8), (-27, -19.5), (-8, -30.5)]
for x in range(-220, 221, 20):
    for z in range(-220, 221, 20):
        pts.append((float(x), float(z)))
rnd = random.Random(7)
for _ in range(20000):
    pts.append((rnd.uniform(-66, 82), rnd.uniform(-54, 66)))
out = {"x": [], "z": [], "base": [], "h": [], "hole": [], "water": [], "forest": []}
for x, z in pts:
    out["x"].append(x)
    out["z"].append(z)
    out["base"].append(T.height_base(x, z))
    out["h"].append(T.height(x, z))
    out["hole"].append(T.hole_at(x, z))
    out["water"].append(T.water_surface(x, z))
    out["forest"].append(T.is_forest(x, z))
path = os.path.join(HERE, "..", "output", "terrain-dump.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w", encoding="utf-8") as f:
    json.dump(out, f)
print(os.path.normpath(path), len(pts), "points")
