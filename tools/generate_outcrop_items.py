"""Generate the four 16x16 PELAGOS mineral sprites with Pillow."""

from pathlib import Path

from PIL import Image, ImageColor

OUTPUT = Path(__file__).resolve().parents[1] / "packs/resource_pack/textures/items"

# Each row starts at its x offset. S = shadow, B = base, H = highlight,
# V = vein. A dot leaves space between facets or crystal tips.
SPRITES = {
    "titanium": (
        "#2D3742", {"S": "#6B7A8C", "B": "#9FB0C2", "H": "#DDE7F0"},
        [
            (9, "HHH"),
            (7, "HHBBBH"),
            (5, "HHBBBBBH"),
            (3, "HHBBBBBBHSS"),
            (2, "HBBBBBBHSSBS"),
            (2, "BHBBBHHSSBBS"),
            (2, "BBHHHSSBBSS"),
            (2, "SBBBSBBSS"),
            (3, "SBBSBSS"),
            (4, "SSSS"),
        ],
    ),
    "silver": (
        "#2A303B", {"S": "#7E8B9E", "B": "#C5D0DE", "H": "#F5F9FF"},
        [
            (6, "HHB"),
            (5, "HHBBS"),
            (5, "HBBBS"),
            (5, "BBBSB..HB"),
            (3, "HBSBSSBHHBS"),
            (2, "HHHBSSSHHBBS"),
            (2, "HBBBSBHBBBS"),
            (3, "BBBSHHBSSS"),
            (3, "SSSHHBBBBS"),
            (4, "SSBBBHBS"),
            (6, "SBBSS"),
            (7, "SS"),
        ],
    ),
    "lead": (
        "#181C24", {"S": "#3A4252", "B": "#586378", "H": "#8491A8"},
        [
            (4, "HHHHHHH"),
            (3, "HBBBBBBBBS"),
            (2, "BBBBBBBBBSS"),
            (2, "BHHHHHHHBBSS"),
            (1, "BBSSBBBBBSSSSS"),
            (1, "BSSSBBBSSSSSSS"),
            (2, "SSSSBBSSSSSS"),
            (4, "SSSSSSSS"),
        ],
    ),
    "lithium": (
        "#3B262B", {"S": "#8F6D72", "B": "#D4B8B4", "V": "#F2798F", "H": "#FFF0ED"},
        [
            (12, "HH"),
            (10, "HHBV"),
            (9, "HBBVS"),
            (8, "HBHVBS"),
            (7, "HBHVBSS"),
            (6, "HBHVBHS"),
            (5, "HBHVBHVS"),
            (4, "HBBVBHVS"),
            (4, "BBVBHVSS"),
            (3, "HBVBHVSS"),
            (3, "BVBHVSS"),
            (2, "HVBVSS"),
            (2, "BBSS"),
            (2, "SS"),
        ],
    ),
}


def draw_sprite(outline, tones, rows):
    image = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    edge = ImageColor.getcolor(outline, "RGBA")
    colors = {key: ImageColor.getcolor(value, "RGBA") for key, value in tones.items()}
    pixels = {}
    for y, (start, row) in enumerate(rows, start=(16 - len(rows)) // 2):
        for x, key in enumerate(row, start=start):
            if key == ".":
                continue
            if not (1 <= x <= 14 and 1 <= y <= 14):
                raise ValueError(f"No space for the outline at {(x, y)}")
            pixels[x, y] = colors[key]

    # Outline only exposed sides, keeping diagonal edges one pixel thick.
    for (x, y), color in pixels.items():
        image.putpixel((x, y), color)
        for point in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if point not in pixels:
                image.putpixel(point, edge)
    return image


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, sprite in SPRITES.items():
        draw_sprite(*sprite).save(OUTPUT / f"{name}.png")
