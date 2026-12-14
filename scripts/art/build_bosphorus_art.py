#!/usr/bin/env python3
"""
CAELUS'un kendi Boğaz çizimi (telifsiz, sıfırdan çizildi).

Çıktılar:
  public/assets/v7/bosphorus-art.svg               durağan sahne (img olarak da kullanılır)
  src/components/home/bosphorusArtMotion.generated.ts  hareketli katmanın verisi

Hiçbir fotoğraf, video ya da başkasına ait çizim kullanılmaz; tüm şekiller
aşağıdaki sayılardan üretilir. Yeniden üretmek için:
  python3 scripts/art/build_bosphorus_art.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
W, H = 1600, 600
HORIZON = 400


class Lcg:
    """Belirlenimci sözde rastgele sayı üreteci (her çalıştırmada aynı çizim)."""

    def __init__(self, seed: int) -> None:
        self.s = seed & 0xFFFFFFFF

    def next(self) -> float:
        self.s = (1664525 * self.s + 1013904223) & 0xFFFFFFFF
        return self.s / 0x100000000

    def rng(self, a: float, b: float) -> float:
        return a + (b - a) * self.next()


def f(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


# ---------------------------------------------------------------- köprü
T1 = (760.0, 168.0)   # Avrupa yakası kulesi (yakın, büyük)
T2 = (1280.0, 214.0)  # Asya yakası kulesi (uzak, küçük)
ANCHOR_L = (548.0, 356.0)
ANCHOR_R = (1500.0, 346.0)
MID_CTRL_Y = 472.0


def deck_y(x: float) -> float:
    return 352.0 + (345.0 - 352.0) * (x - ANCHOR_L[0]) / (ANCHOR_R[0] - ANCHOR_L[0])


def cable_y(x: float) -> float:
    t = (x - T1[0]) / (T2[0] - T1[0])
    return (1 - t) ** 2 * T1[1] + 2 * (1 - t) * t * MID_CTRL_Y + t ** 2 * T2[1]


def cable_path() -> str:
    return (
        f"M{f(ANCHOR_L[0])} {f(ANCHOR_L[1])} Q660 250 {f(T1[0])} {f(T1[1])} "
        f"Q1020 {f(MID_CTRL_Y)} {f(T2[0])} {f(T2[1])} Q1400 286 {f(ANCHOR_R[0])} {f(ANCHOR_R[1])}"
    )


def side_cable_y(x: float, x0: float, y0: float, cx: float, cy: float, x1: float, y1: float) -> float:
    # x boyunca neredeyse doğrusal ikinci derece eğri için t'yi sayısal bul
    lo, hi = 0.0, 1.0
    for _ in range(40):
        t = (lo + hi) / 2
        bx = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1
        if bx < x:
            lo = t
        else:
            hi = t
    t = (lo + hi) / 2
    return (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t ** 2 * y1


def suspenders() -> list[tuple[float, float, float]]:
    out = []
    x = T1[0] + 14
    while x < T2[0] - 8:
        out.append((x, cable_y(x), deck_y(x)))
        x += 15
    x = ANCHOR_L[0] + 26
    while x < T1[0] - 8:
        out.append((x, side_cable_y(x, ANCHOR_L[0], ANCHOR_L[1], 660, 250, T1[0], T1[1]), deck_y(x)))
        x += 15
    x = T2[0] + 12
    while x < ANCHOR_R[0] - 20:
        out.append((x, side_cable_y(x, T2[0], T2[1], 1400, 286, ANCHOR_R[0], ANCHOR_R[1]), deck_y(x)))
        x += 13
    return out


def deck_lights() -> list[tuple[float, float]]:
    pts = []
    x = ANCHOR_L[0] + 10
    while x < ANCHOR_R[0] - 4:
        pts.append((x, deck_y(x) - 2.2))
        x += 31
    return pts


def tower(x: float, top: float, base: float, gap: float, w: float, beams: list[float]) -> str:
    parts = [
        f'<rect x="{f(x - gap / 2 - w / 2)}" y="{f(top)}" width="{f(w)}" height="{f(base - top)}"/>',
        f'<rect x="{f(x + gap / 2 - w / 2)}" y="{f(top)}" width="{f(w)}" height="{f(base - top)}"/>',
    ]
    for by in beams:
        parts.append(f'<rect x="{f(x - gap / 2)}" y="{f(by)}" width="{f(gap)}" height="{f(w * 0.8)}"/>')
    return "".join(parts)


# ---------------------------------------------------------------- kıyılar
def hills(points: list[tuple[float, float]], close_y: float) -> str:
    d = f"M{f(points[0][0])} {f(close_y)} L{f(points[0][0])} {f(points[0][1])}"
    for i in range(1, len(points)):
        (x0, y0), (x1, y1) = points[i - 1], points[i]
        mx = (x0 + x1) / 2
        d += f" Q{f(x0 + (x1 - x0) * 0.25)} {f(y0)} {f(mx)} {f((y0 + y1) / 2)} T{f(x1)} {f(y1)}"
    d += f" L{f(points[-1][0])} {f(close_y)} Z"
    return d


def europe_skyline(r: Lcg) -> tuple[str, list[tuple[float, float, float, float]]]:
    """Yakın kıyı: tepeler önünde kat kat evler; pencere ışıklarını da döndürür."""
    rects = []
    windows = []
    hill_pts = [(0, 298), (180, 316), (380, 334), (540, 352), (620, 374), (700, 398), (790, 410)]

    def hill_y(xx: float) -> float:
        for (x0, y0), (x1, y1) in zip(hill_pts, hill_pts[1:]):
            if x0 <= xx <= x1:
                return y0 + (y1 - y0) * (xx - x0) / (x1 - x0)
        return 410.0

    def house(x: float, base: float, w: float, hgt: float, lit: float) -> None:
        rects.append(f'<rect x="{f(x)}" y="{f(base - hgt)}" width="{f(w + 0.6)}" height="{f(hgt + 6)}"/>')
        if r.next() < lit:
            for _ in range(1 + int(r.next() * 2)):
                windows.append((x + r.rng(2, max(3, w - 4)), base - hgt + r.rng(3, max(4, hgt - 3)), 2.0, 2.4))

    # yamaçtaki evler: tepe çizgisine oturur
    x = 4.0
    while x < 600:
        w = r.rng(9, 20)
        house(x, hill_y(x + w / 2) + 14, w, r.rng(9, 20), 0.4)
        x += w + r.rng(0, 5)
    # sahil sırası: caminin çevresi boş kalır
    x = 0.0
    while x < 690:
        w = r.rng(14, 30)
        if 392 < x + w and x < 516:
            x = 516.0
            continue
        house(x, 414.0, w, r.rng(12, 32) * (1.05 - x / 1600), 0.5)
        x += w + r.rng(0, 4)
    # Ortaköy esinli cami: kubbe, yarım kubbeler, iki ince minare
    mx, base = 452.0, 412.0
    mosque = [
        f'<rect x="{f(mx - 40)}" y="{f(base - 22)}" width="80" height="30"/>',
        f'<ellipse cx="{f(mx)}" cy="{f(base - 22)}" rx="26" ry="24"/>',
        f'<ellipse cx="{f(mx - 30)}" cy="{f(base - 20)}" rx="12" ry="10"/>',
        f'<ellipse cx="{f(mx + 30)}" cy="{f(base - 20)}" rx="12" ry="10"/>',
        f'<rect x="{f(mx - 1.2)}" y="{f(base - 56)}" width="2.4" height="10"/>',
    ]
    for mxx in (mx - 52, mx + 52):
        mosque.append(f'<rect x="{f(mxx - 2.2)}" y="{f(base - 72)}" width="4.4" height="80"/>')
        mosque.append(f'<rect x="{f(mxx - 3.8)}" y="{f(base - 52)}" width="7.6" height="2.4"/>')
        mosque.append(f'<path d="M{f(mxx - 2.4)} {f(base - 72)} L{f(mxx)} {f(base - 94)} L{f(mxx + 2.4)} {f(base - 72)} Z"/>')
    for wx in (mx - 18, mx - 8, mx + 4, mx + 14):
        windows.append((wx, base - 10, 2.4, 5.0))
    return "".join(rects) + "".join(mosque), windows


def asia_lights(r: Lcg) -> list[tuple[float, float]]:
    pts = []
    for _ in range(60):
        x = r.rng(1060, 1600)
        top = 392 - (x - 1060) / 540 * 36
        pts.append((x, r.rng(top + 6, 397)))
    return pts


# ---------------------------------------------------------------- bulut ve su
def cloud(cx: float, cy: float, length: float, thick: float, r: Lcg) -> str:
    """Yassı, katmanlı bulut: üst kenarı tümsekli, alt kenarı düz."""
    n = 7
    top = []
    for i in range(n + 1):
        x = cx - length / 2 + length * i / n
        bump = math.sin(math.pi * i / n) * thick * r.rng(0.6, 1.15)
        top.append((x, cy - bump))
    d = f"M{f(top[0][0])} {f(cy)}"
    for i in range(1, len(top)):
        (x0, y0), (x1, y1) = top[i - 1], top[i]
        d += f" Q{f((x0 + x1) / 2)} {f(min(y0, y1) - thick * 0.35)} {f(x1)} {f(y1)}"
    d += f" Q{f(cx + length / 2 + 20)} {f(cy + thick * 0.18)} {f(cx + length / 3)} {f(cy + thick * 0.22)}"
    d += f" L{f(cx - length / 3)} {f(cy + thick * 0.22)} Q{f(cx - length / 2 - 20)} {f(cy + thick * 0.18)} {f(top[0][0])} {f(cy)} Z"
    return d


def stratus(cx: float, cy: float, length: float, thick: float, r: Lcg, layers: int = 4) -> list[str]:
    """Uzun, ince katman bulutlar: üst üste binen mercek biçimli şeritler."""
    out = []
    for i in range(layers):
        ln = length * r.rng(0.45, 1.0)
        x = cx + r.rng(-length * 0.28, length * 0.28)
        y = cy + r.rng(-thick * 0.9, thick * 0.9)
        t = thick * r.rng(0.5, 1.1)
        out.append(
            f"M{f(x - ln / 2)} {f(y)} Q{f(x - ln * 0.1)} {f(y - t)} {f(x + ln / 2)} {f(y + t * 0.1)} "
            f"Q{f(x + ln * 0.05)} {f(y + t * 0.45)} {f(x - ln / 2)} {f(y)} Z"
        )
    return out


def glints(r: Lcg, count: int, x0: float = 0, x1: float = W) -> list[tuple[float, float, float, float]]:
    out = []
    for _ in range(count):
        depth = r.next() ** 1.6          # ufka yakın olanlar daha sık
        y = HORIZON + 6 + depth * (H - HORIZON - 8)
        length = 3 + depth * r.rng(14, 46)
        op = 0.14 + depth * r.rng(0.06, 0.26)
        out.append((r.rng(x0, x1), y, length, op))
    return out


def moon_column(r: Lcg) -> list[tuple[float, float, float, float]]:
    out = []
    for _ in range(46):
        depth = r.next()
        y = HORIZON + 4 + depth * 170
        spread = 8 + depth * 70
        length = 4 + depth * 26
        out.append((1210 + r.rng(-spread, spread), y, length, 0.18 + (1 - depth) * 0.35))
    return out


# ---------------------------------------------------------------- feribot
FERRY = {
    "hull": "M0 0 L132 0 L124 11 L10 11 Z",
    "deck": "M14 0 L14 -15 L100 -15 L114 0 Z",
    "cabin": "M30 -15 L30 -25 L78 -25 L88 -15 Z",
    "mast": "M54 -25 L54 -38 L56 -38 L56 -25 Z",
    "wake": "M2 7 L-210 15 L-210 12 Z",
}


def ferry_windows() -> list[tuple[float, float]]:
    pts = [(x, -9.0) for x in range(22, 100, 7)]
    pts += [(x, -20.0) for x in range(36, 80, 8)]
    return pts


# ---------------------------------------------------------------- yaz
def build() -> None:
    r = Lcg(1453)
    sus = suspenders()
    dl = deck_lights()
    skyline, windows = europe_skyline(r)
    asia = asia_lights(r)
    static_glints = glints(r, 150)
    column = moon_column(r)
    stars = [(r.rng(0, W), r.rng(10, 230), r.rng(0.5, 1.2), r.rng(0.25, 0.6)) for _ in range(70)]
    clouds_static = []
    for cx, cy, ln, th, col, op in (
        (360, 150, 820, 16, "#8E9CB0", 0.09),
        (1020, 84, 980, 12, "#7F8EA4", 0.08),
        (1330, 150, 520, 9, "#E3DAC6", 0.10),
        (1110, 250, 760, 13, "#8696AD", 0.08),
        (240, 262, 620, 10, "#6F7F96", 0.10),
    ):
        for d in stratus(cx, cy, ln, th, r, 5):
            clouds_static.append((d, col, op))

    far = hills([(0, 386), (260, 380), (520, 388), (860, 383), (1120, 389), (1400, 382), (1600, 386)], 402)
    asia_shore = hills([(1040, 400), (1180, 380), (1330, 366), (1460, 372), (1600, 352)], 404)
    europe_hill = hills([(0, 298), (180, 316), (380, 334), (540, 352), (620, 374), (700, 398), (790, 410)], 420)

    s = []
    s.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Bosphorus at dusk">')
    s.append("<title>Bosphorus at dusk · CAELUS original illustration</title>")
    s.append("<defs>")
    s.append('<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#060B15"/><stop offset=".45" stop-color="#0D192B"/><stop offset=".8" stop-color="#1C2C43"/><stop offset="1" stop-color="#33435A"/></linearGradient>')
    s.append('<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16263B"/><stop offset=".35" stop-color="#0C1726"/><stop offset="1" stop-color="#050A12"/></linearGradient>')
    s.append('<radialGradient id="haze" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#D8C49A" stop-opacity=".22"/><stop offset="1" stop-color="#D8C49A" stop-opacity="0"/></radialGradient>')
    s.append('<radialGradient id="halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#EDE6D4" stop-opacity=".22"/><stop offset="1" stop-color="#EDE6D4" stop-opacity="0"/></radialGradient>')
    s.append('<linearGradient id="refl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E6CB92" stop-opacity=".42"/><stop offset="1" stop-color="#E6CB92" stop-opacity="0"/></linearGradient>')
    s.append("</defs>")
    s.append(f'<rect width="{W}" height="{HORIZON + 2}" fill="url(#sky)"/>')
    s.append("<g fill=\"#E9E3D4\">" + "".join(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(rr)}" opacity="{op:.2f}"/>' for x, y, rr, op in stars) + "</g>")
    s.append('<circle cx="1210" cy="116" r="95" fill="url(#halo)"/>')
    s.append('<circle cx="1210" cy="116" r="14" fill="#EDE6D4" opacity=".92"/>')
    for d, col, op in clouds_static:
        s.append(f'<path d="{d}" fill="{col}" opacity="{op}"/>')
    s.append(f'<ellipse cx="1000" cy="{HORIZON}" rx="760" ry="80" fill="url(#haze)"/>')
    s.append(f'<path d="{far}" fill="#17253A"/>')
    s.append(f'<path d="{asia_shore}" fill="#122034"/>')
    s.append('<g fill="#E6CB92">' + "".join(f'<circle cx="{f(x)}" cy="{f(y)}" r=".9" opacity=".55"/>' for x, y in asia) + "</g>")
    # köprü
    s.append(f'<g fill="#C9D1DC" opacity=".82">{tower(T2[0], T2[1], 399, 9, 3.2, [T2[1] + 4, 286])}</g>')
    s.append(f'<g fill="#D6DCE4" opacity=".9">{tower(T1[0], T1[1], 404, 13, 4.4, [T1[1] + 5, 262])}</g>')
    s.append(f'<path d="{cable_path()}" fill="none" stroke="#D6DCE4" stroke-width="2.2" opacity=".85"/>')
    s.append('<g stroke="#B9C3D0" stroke-width=".7" opacity=".55">' + "".join(f'<line x1="{f(x)}" y1="{f(cy)}" x2="{f(x)}" y2="{f(dy)}"/>' for x, cy, dy in sus) + "</g>")
    s.append(f'<path d="M{f(ANCHOR_L[0])} {f(deck_y(ANCHOR_L[0]))} L{f(ANCHOR_R[0])} {f(deck_y(ANCHOR_R[0]))}" stroke="#AAB5C4" stroke-width="3.4" opacity=".85"/>')
    s.append('<g fill="#F0D8A4">' + "".join(f'<circle cx="{f(x)}" cy="{f(y)}" r="1.5" opacity=".85"/>' for x, y in dl) + "</g>")
    s.append('<g fill="#F2DDB0"><circle cx="760" cy="164" r="1.8"/><circle cx="1280" cy="211" r="1.4"/></g>')
    # su
    s.append(f'<rect y="{HORIZON}" width="{W}" height="{H - HORIZON}" fill="url(#sea)"/>')
    dashes = []
    for x, _ in dl:
        y = HORIZON + 3.0
        k = 0
        while y < HORIZON + 78:
            ln = r.rng(1.5, 5.5)
            dashes.append(f'<line x1="{f(x + r.rng(-2.5, 2.5) - ln / 2)}" y1="{f(y)}" x2="{f(x + ln / 2)}" y2="{f(y)}" opacity="{max(0.05, 0.5 - k * 0.045):.2f}"/>')
            y += r.rng(3, 7)
            k += 1
    s.append('<g stroke="#EBCF96" stroke-width="1.1" stroke-linecap="round">' + "".join(dashes) + "</g>")
    s.append('<g stroke="#A9BBD0" stroke-linecap="round">' + "".join(
        f'<line x1="{f(x)}" y1="{f(y)}" x2="{f(x + ln)}" y2="{f(y)}" stroke-width="{f(0.6 + (y - HORIZON) / 200)}" opacity="{op:.2f}"/>' for x, y, ln, op in static_glints
    ) + "</g>")
    s.append('<g stroke="#EFE6D2" stroke-linecap="round">' + "".join(
        f'<line x1="{f(x)}" y1="{f(y)}" x2="{f(x + ln)}" y2="{f(y)}" stroke-width="1" opacity="{op:.2f}"/>' for x, y, ln, op in column
    ) + "</g>")
    # yakın kıyı (Avrupa)
    s.append(f'<path d="{europe_hill}" fill="#0B1525"/>')
    s.append(f'<g fill="#070E19">{skyline}</g>')
    s.append('<g fill="#E8C98C">' + "".join(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" opacity=".7"/>' for x, y, w, h in windows) + "</g>")
    s.append(f'<rect y="{H - 70}" width="{W}" height="70" fill="#03060B" opacity=".35"/>')
    s.append("</svg>")
    out_svg = ROOT / "public/assets/v7/bosphorus-art.svg"
    out_svg.write_text("".join(s) + "\n", encoding="utf-8")

    r2 = Lcg(1923)
    motion = {
        "viewBox": f"0 0 {W} {H}",
        "clouds": [{"d": d, "fill": "#9AA8BB", "opacity": 0.07} for d in stratus(560, 200, 900, 11, r2, 4)]
        + [{"d": d, "fill": "#D9D0BD", "opacity": 0.07} for d in stratus(1240, 128, 620, 8, r2, 3)],
        "glintsA": [[round(x, 1), round(y, 1), round(l, 1), round(o, 2)] for x, y, l, o in glints(r2, 60)],
        "glintsB": [[round(x, 1), round(y, 1), round(l, 1), round(o, 2)] for x, y, l, o in glints(r2, 50)],
        "twinkles": [[round(x, 1), round(y, 1)] for x, y in dl[1::3]]
        + [[round(x + 1.1, 1), round(y + 1.3, 1)] for x, y, _w, _h in windows[::4]],
        "ferry": {**FERRY, "y": 512, "windows": ferry_windows()},
    }
    ts = (
        "/* Bu dosya scripts/art/build_bosphorus_art.py ile üretildi; elle değiştirmeyin. */\n"
        "/* CAELUS'un kendi çizimi: Boğaz sahnesinin hareketli katmanı (bulut, ışıltı, feribot). */\n"
        f"export const BOSPHORUS_ART_MOTION = {json.dumps(motion, ensure_ascii=False, separators=(',', ':'))} as const;\n"
    )
    (ROOT / "src/components/home/bosphorusArtMotion.generated.ts").write_text(ts, encoding="utf-8")
    print(out_svg.stat().st_size, "bytes svg")


if __name__ == "__main__":
    build()
