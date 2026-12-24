"""Paint PELAGOS outcrop atlases from the Bedrock box UVs with Pillow."""

import json
import random
from pathlib import Path

from PIL import Image, ImageColor

PACK = Path(__file__).resolve().parents[1] / "packs/resource_pack"
OUTPUT = PACK / "textures/blocks"

# Shadow, midtone, light, bevel, then the two mineral accents.
PALETTES = {
    "limestone": ("#595348", "#8C8373", "#BEB5A2", "#DDD5C3", "#CF6730", "#9FB0C2"),
    "sandstone": ("#5C3B22", "#8F5E36", "#BD8651", "#D9A773", "#F2C963", "#DCE6F2"),
    "shale": ("#161920", "#272D38", "#3D4657", "#59647A", "#5CE6F5", "#E06C84"),
}

# Place short seams on exposed facets. Each entry selects a bone, cube and
# face, followed by a palette index and face-local pixel coordinates.
SEAMS = {
    "limestone": [
        ("incrustaciones", 0, "up", 4, [(0, 0), (1, 0), (2, 1)]),
        ("incrustaciones", 0, "north", 4, [(1, 0)]),
        ("incrustaciones", 1, "up", 5, [(0, 1), (1, 0)]),
        ("incrustaciones", 2, "up", 4, [(0, 0)]),
        ("estratos", 3, "north", 5, [(4, 0), (5, 0), (6, 1)]),
        ("estratos", 0, "south", 4, [(7, 0), (8, 1)]),
    ],
    "sandstone": [
        ("cupula", 4, "up", 4, [(1, 1), (2, 1), (1, 2)]),
        ("cupula", 5, "up", 5, [(1, 0), (2, 1)]),
        ("cupula", 3, "north", 4, [(1, 0), (2, 1)]),
        ("cupula", 2, "south", 5, [(1, 0), (1, 1)]),
        ("lobulos", 0, "east", 5, [(1, 1), (2, 1)]),
        ("lobulos", 1, "west", 4, [(2, 0)]),
    ],
    "shale": [
        ("crestas", 3, "up", 5, [(1, 1), (2, 1), (3, 0)]),
        ("crestas", 3, "north", 4, [(4, 0)]),
        ("crestas", 2, "up", 4, [(0, 2)]),
        ("crestas", 4, "up", 4, [(2, 1), (3, 1)]),
        ("crestas", 5, "up", 5, [(3, 0), (4, 0)]),
        ("lajas", 2, "south", 5, [(5, 0), (6, 0)]),
    ],
}


def box_faces(cube):
    u, v = cube["uv"]
    w, h, d = cube["size"]
    yield "up", u + d, v, w, d
    yield "down", u + d + w, v, w, d
    for side, width in (("east", d), ("north", w), ("west", d), ("south", w)):
        yield side, u, v + d, width, h
        u += width


def stone_face(rock, bone, face, w, h, rng):
    """Return rows of palette indices, with small connected facets instead of noise."""
    if face == "down":
        return [[0] * w for _ in range(h)]

    if face == "up":
        rows = [[2] * w for _ in range(h)]
        # A broken rim along two lit edges, with a chipped opposite corner.
        for x in range(rng.randint(w // 2, w)):
            rows[0][x] = 3
        for y in range(rng.randint(1, h)):
            rows[y][0] = 3
        if w >= 3 and h >= 2:
            rows[-1][-1] = 1
            if rock == "shale":
                rows[-1][:-1] = [3] * (w - 1)
        if w >= 4 and h >= 3:
            x = rng.randrange(1, w - 2)
            y = rng.randrange(1, h - 1)
            rows[y][x:x + 2] = [1, 1]
            if rock == "sandstone":
                rows[y + 1][x] = 1
        return rows

    # Low layers sit under an overhang. Keep thin shale edges legible in shade.
    lit = face in ("north", "east")
    if bone == "crestas" and h == 1:
        # Break up the stacked planes with a bright cutting edge and a dark tip.
        edge = [1 if lit else 0] * w
        length = max(1, w // 2)
        edge[:length] = [3 if lit else 2] * length
        return [edge]
    rows = [[1 if lit else 0] * w for _ in range(h)]
    if h > 1:
        rows[-1] = [0] * w
    rim = 2 if lit else 1
    if bone == "base":
        rim = 1
    if bone == "incrustaciones":
        rim = 3 if lit else 2
    rows[0] = [rim] * w
    if w >= 3:
        length = rng.randint(1, w // 2)
        rows[0][:length] = [min(3, rim + 1)] * length
        rows[0][-1] = max(0, rim - 1)
        if h >= 3:
            rows[1][:length] = [rim] * length
        if rock == "sandstone" and h >= 3:
            rows[-1][1:3] = [1, 1]
    return rows


def draw_atlas(rock, colors):
    path = PACK / "models/blocks" / f"{rock}_outcrop.geo.json"
    geometry = json.loads(path.read_text(encoding="utf-8"))["minecraft:geometry"][0]
    desc = geometry["description"]
    size = desc["texture_width"], desc["texture_height"]
    if size != (64, 64):
        raise ValueError(f"Unexpected atlas dimensions for {rock}: {size}")

    rng = random.Random(rock)
    palette = [ImageColor.getcolor(color, "RGBA") for color in colors]
    atlas = Image.new("RGBA", size)
    seams = {(b, i, f): (tone, points) for b, i, f, tone, points in SEAMS[rock]}
    for bone in geometry["bones"]:
        name = bone["name"]
        for index, cube in enumerate(bone["cubes"]):
            for face, u, v, w, h in box_faces(cube):
                key = name, index, face
                rows = stone_face(rock, name, face, w, h, rng)
                if key in seams:
                    tone, points = seams.pop(key)
                    for x, y in points:
                        rows[y][x] = tone
                for y, row in enumerate(rows, v):
                    for x, tone in enumerate(row, u):
                        if not (0 <= x < 64 and 0 <= y < 64):
                            raise ValueError(f"{rock} {key}: UV outside atlas at {(x, y)}")
                        if atlas.getpixel((x, y))[3]:
                            raise ValueError(f"{rock} {key}: UV overlap at {(x, y)}")
                        atlas.putpixel((x, y), palette[tone])
    if seams:
        raise ValueError(f"{rock}: missing faces for {list(seams)}")
    return atlas


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for material, colors in PALETTES.items():
        draw_atlas(material, colors).save(OUTPUT / f"{material}_outcrop.png")
