"""Compose a vertical or horizontal cover from an authorized frame and model-written copy."""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps


def font(paths, size):
    for path in paths:
        if Path(path).is_file():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                pass
    return ImageFont.load_default()


def bold(size):
    return font(["C:/Windows/Fonts/msyhbd.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/msyh.ttc"], size)


def regular(size):
    return font(["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/msyhbd.ttc"], size)


def wrap(text, face, width):
    chars = list(str(text).strip())
    lines, line = [], ""
    for char in chars:
        candidate = line + char
        if line and face.getlength(candidate) > width:
            if char in "，。！？；：、,.!?;:":
                line += char
                lines.append(line.strip())
                line = ""
            else:
                lines.append(line.strip())
                line = char.lstrip()
        else:
            line = candidate
    if line.strip():
        lines.append(line.strip())
    return lines


def balanced(text, face, width, max_lines):
    lines = wrap(text, face, width)
    if len(lines) <= max_lines:
        return lines
    return []


def selected_font(text, width, maximum, minimum, max_lines=3):
    for size in range(maximum, minimum - 1, -4):
        face = bold(size)
        lines = balanced(text, face, width, max_lines)
        if lines:
            return face, size, lines
    size = minimum
    face = bold(size)
    lines = wrap(text, face, width)[:max_lines]
    if lines:
        tail = "…" if len("".join(lines)) < len(text) else ""
        lines[-1] = lines[-1] + tail
    return face, size, lines


def compose(config):
    source = Path(config["frame"])
    output = Path(config["output"])
    width, height = int(config.get("width") or 1080), int(config.get("height") or 1920)
    landscape = width > height
    original = Image.open(source).convert("RGB")
    original.load()
    # A modest zoom trims phone status bars, embedded headers and bottom watermarks
    # while keeping the selected face prominent.
    zoom = 1.04 if landscape else 1.06
    scaled = ImageOps.fit(
        original,
        (round(width * zoom), round(height * zoom)),
        method=Image.Resampling.LANCZOS,
        centering=(0.5, 0.42),
    )
    left = (scaled.width - width) // 2
    top = (scaled.height - height) // 2
    image = scaled.crop((left, top, left + width, top + height))
    image = ImageEnhance.Contrast(image).enhance(1.06)
    image = ImageEnhance.Color(image).enhance(1.08)

    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    px = overlay.load()
    top = int(height * (0.27 if not landscape else 0.34))
    top_band = int(height * (0.09 if not landscape else 0.075))
    bottom = int(height * 0.30)
    for y in range(height):
        alpha = 30
        if y < top:
            peak = 255 if not landscape else 200
            edge = 255 if not landscape else 190
            if y < top_band:
                alpha = edge + int((peak - edge) * (1 - y / max(1, top_band)))
            else:
                t = (y - top_band) / max(1, top - top_band)
                smooth = t * t * (3 - 2 * t)
                alpha = int(edge + (30 - edge) * smooth)
        if y > bottom:
            t = (y - bottom) / max(1, height - bottom - 1)
            alpha = max(alpha, int(70 + 185 * (t ** 0.5)))
        for x in range(width):
            px[x, y] = (5, 26, 29, min(255, alpha))
    canvas = Image.alpha_composite(image.convert("RGBA"), overlay)
    draw = ImageDraw.Draw(canvas)

    margin = int(width * (0.066 if not landscape else 0.045))
    tag = str(config.get("tag") or "口播").strip().lstrip("#")[:8]
    tag_face = bold(int(width * 0.031))
    tag_box = draw.textbbox((0, 0), tag, font=tag_face)
    tag_w, tag_h = tag_box[2] - tag_box[0], tag_box[3] - tag_box[1]
    tag_x, tag_y = margin, int(height * (0.052 if not landscape else 0.065))
    pad_x, pad_y = int(width * 0.024), int(height * 0.012)
    draw.rounded_rectangle(
        (tag_x, tag_y, tag_x + tag_w + pad_x * 2, tag_y + tag_h + pad_y * 2 + 5),
        radius=int(height * 0.015),
        fill=(7, 101, 89, 232),
        outline=(255, 209, 102, 205),
        width=max(2, int(width / 360)),
    )
    draw.text(
        (tag_x + pad_x, tag_y + pad_y - tag_box[1] + 1),
        tag,
        font=tag_face,
        fill=(250, 255, 253, 255),
    )

    headline = str(config.get("headline") or config.get("fallback") or "口播分享").strip()
    subtext = str(config.get("subtext") or "").strip()
    max_text_width = width - margin * 2
    max_size = int(width * (0.124 if not landscape else 0.066))
    min_size = int(width * (0.074 if not landscape else 0.044))
    face, size, lines = selected_font(headline, max_text_width, max_size, min_size, 3)
    sub_face = regular(int(width * (0.037 if not landscape else 0.025)))
    sub_lines = wrap(subtext, sub_face, max_text_width) if subtext else []
    sub_lines = sub_lines[:2]
    line_gap = int(size * 0.10)
    line_height = size + line_gap
    sub_gap = int(height * 0.026)
    bottom_margin = int(height * (0.095 if not landscape else 0.095))
    sub_line_height = int(width * (0.057 if not landscape else 0.036))
    sub_block = len(sub_lines) * sub_line_height
    accent_height = int(height * 0.006)
    accent_width = int(width * (0.115 if not landscape else 0.08))
    sub_y = height - bottom_margin - sub_block
    accent_y = sub_y - int(height * 0.033)
    headline_bottom = accent_y - int(height * 0.032)
    top_limit = tag_y + tag_h + pad_y * 2 + int(height * 0.085)
    max_block = headline_bottom - top_limit
    while len(lines) * line_height - line_gap > max_block and size > min_size:
        size -= 4
        face = bold(size)
        lines = wrap(headline, face, max_text_width)[:3]
        line_gap = int(size * 0.10)
        line_height = size + line_gap
    headline_y = headline_bottom - (len(lines) * line_height - line_gap)
    for index, line in enumerate(lines):
        y = headline_y + index * line_height
        draw.text((margin + 4, y + 7), line, font=face, fill=(0, 14, 18, 180), stroke_width=4, stroke_fill=(0, 14, 18, 150))
        color = (255, 209, 102, 255) if len(lines) > 1 and index == len(lines) - 1 else (255, 255, 255, 255)
        draw.text((margin, y), line, font=face, fill=color, stroke_width=4, stroke_fill=(6, 28, 31, 238))

    draw.rounded_rectangle(
        (margin, accent_y, margin + accent_width, accent_y + accent_height),
        radius=max(2, accent_height // 2),
        fill=(255, 209, 102, 245),
    )
    for index, line in enumerate(sub_lines):
        y = sub_y + index * sub_line_height
        draw.text((margin + 2, y + 4), line, font=sub_face, fill=(0, 15, 19, 175))
        draw.text((margin, y), line, font=sub_face, fill=(232, 246, 242, 248), stroke_width=2, stroke_fill=(4, 24, 28, 205))

    output.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(output, "JPEG", quality=94, subsampling=1, optimize=True)
    return {"ok": True, "width": width, "height": height, "headline": headline, "lines": lines,
            "subtext": subtext, "tag": tag, "fontSize": size, "bytes": output.stat().st_size}


if __name__ == "__main__":
    try:
        config = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")) if len(sys.argv) > 1 else json.load(sys.stdin)
        result = compose(config)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        print(json.dumps({"ok": False, "message": str(error)[:240]}, ensure_ascii=False))
        raise SystemExit(1)
