#!/usr/bin/env python3
"""
CAELUS Fleet Studio görseli (telifsiz, sıfırdan çizildi).

Akşam limanında yanaşık duran isimsiz bir yolcu katamaranı ve altında,
gemi mimarlığı çizimlerindeki gibi ince bir boy ölçü çizgisi.

Çıktı:
  public/assets/v7/fleet-studio-art.svg

Hiçbir fotoğraf, logo ya da başkasına ait çizim kullanılmaz; tüm şekiller
aşağıdaki sayılardan üretilir. Yeniden üretmek için:
  python3 scripts/art/build_fleet_studio_art.py
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
W, H = 1200, 630
WATER = 452  # su çizgisi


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


def sky() -> list[str]:
    return [
        '<linearGradient id="fsSky" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0" stop-color="#18233A"/>'
        '<stop offset="0.55" stop-color="#4A4A63"/>'
        '<stop offset="0.82" stop-color="#B57A5E"/>'
        '<stop offset="1" stop-color="#E2A574"/>'
        "</linearGradient>",
        '<linearGradient id="fsSea" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0" stop-color="#3A3D4F"/>'
        '<stop offset="1" stop-color="#0D1320"/>'
        "</linearGradient>",
        '<linearGradient id="fsHull" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0" stop-color="#F2F1EC"/>'
        '<stop offset="1" stop-color="#C9CCD2"/>'
        "</linearGradient>",
        '<radialGradient id="fsLamp" cx="0.5" cy="0.5" r="0.5">'
        '<stop offset="0" stop-color="#FFD9A0" stop-opacity="0.9"/>'
        '<stop offset="1" stop-color="#FFD9A0" stop-opacity="0"/>'
        "</radialGradient>",
    ]


def clouds(r: Lcg) -> list[str]:
    out = []
    for i in range(7):
        y = r.rng(70, 300)
        x = r.rng(-100, 1100)
        w = r.rng(260, 520)
        h = r.rng(6, 14)
        op = 0.10 + 0.12 * (y / 300)
        col = "#F3C9A6" if y > 200 else "#9AA3BC"
        out.append(
            f'<path d="M{f(x)} {f(y)} q{f(w*0.25)} {f(-h)} {f(w*0.5)} 0 t{f(w*0.5)} 0 '
            f'q{f(-w*0.5)} {f(h*0.9)} {f(-w)} 0z" fill="{col}" opacity="{f(op)}"/>'
        )
    return out


def far_shore(r: Lcg) -> list[str]:
    pts = [f"M0 {WATER}"]
    x = 0.0
    while x <= W:
        y = WATER - 28 - 18 * abs(((x / 300.0) % 2) - 1) - r.rng(0, 6)
        pts.append(f"L{f(x)} {f(y)}")
        x += 40
    pts.append(f"L{W} {WATER}Z")
    lights = []
    for _ in range(40):
        lx = r.rng(0, W)
        ly = r.rng(WATER - 24, WATER - 6)
        lights.append(f'<circle cx="{f(lx)}" cy="{f(ly)}" r="1.2" fill="#FFD9A0" opacity="{f(r.rng(0.4, 0.9))}"/>')
    return [f'<path d="{" ".join(pts)}" fill="#2A2D40"/>'] + lights


def pier() -> list[str]:
    out = [f'<rect x="0" y="{WATER - 8}" width="300" height="22" fill="#1A1D28"/>']
    out.append(f'<rect x="0" y="{WATER - 10}" width="300" height="3" fill="#3A3E4C"/>')
    for i, x in enumerate((40, 150, 260)):
        top = WATER - 120
        out.append(f'<rect x="{x}" y="{top}" width="3" height="112" fill="#2B2F3B"/>')
        out.append(f'<rect x="{x - 8}" y="{top - 3}" width="19" height="4" fill="#2B2F3B"/>')
        out.append(f'<circle cx="{x + 1.5}" cy="{top + 4}" r="26" fill="url(#fsLamp)"/>')
        out.append(f'<circle cx="{x + 1.5}" cy="{top + 3}" r="3" fill="#FFE7C2"/>')
        # suya düşen lamba yansıması
        for k in range(5):
            yy = WATER + 18 + k * 13
            ww = 10 - k
            out.append(
                f'<rect x="{f(x + 1.5 - ww / 2)}" y="{yy}" width="{ww}" height="2.4" fill="#FFD9A0" opacity="{f(0.55 - k * 0.09)}"/>'
            )
    # bollard'lar
    for x in (70, 200):
        out.append(f'<rect x="{x}" y="{WATER - 16}" width="8" height="8" fill="#2B2F3B"/>')
    return out


def ferry() -> tuple[list[str], list[str]]:
    """Yolcu katamaranı, yan görünüş. Pruva sağda."""
    x0, x1 = 360, 1080  # kıç, baş
    base = WATER + 6
    out: list[str] = []
    refl: list[str] = []

    # gövde (çift gövdeli katamaranın yandan görünen dış gövdesi)
    hull = (
        f"M{x0} {base - 58} L{x1 - 70} {base - 58} "
        f"Q{x1 - 10} {base - 56} {x1 + 18} {base - 40} "
        f"L{x1 - 40} {base} L{x0 + 18} {base} L{x0} {base - 20}Z"
    )
    out.append(f'<path d="{hull}" fill="url(#fsHull)"/>')
    # koyu sheer şeridi ve su hattı boyası
    out.append(
        f'<path d="M{x0} {base - 30} L{x1 - 30} {base - 30} L{x1 - 2} {base - 22} L{x0 + 6} {base - 22}Z" fill="#14305E"/>'
    )
    out.append(f'<path d="M{x0 + 18} {base - 6} L{x1 - 44} {base - 6} L{x1 - 40} {base} L{x0 + 18} {base}Z" fill="#7A2E2A"/>')

    # ana güverte salonu
    d1 = base - 58
    salon = (
        f"M{x0 + 20} {d1} L{x0 + 20} {d1 - 46} L{x1 - 170} {d1 - 46} "
        f"Q{x1 - 110} {d1 - 44} {x1 - 70} {d1}Z"
    )
    out.append(f'<path d="{salon}" fill="#ECEBE5"/>')
    # salon pencere bandı
    out.append(
        f'<path d="M{x0 + 34} {d1 - 34} L{x1 - 178} {d1 - 34} Q{x1 - 130} {d1 - 32} {x1 - 104} {d1 - 14} '
        f'L{x0 + 34} {d1 - 14}Z" fill="#1B2232"/>'
    )
    # pencere bölmeleri ve sıcak iç ışık
    r = Lcg(2024)
    x = x0 + 40
    while x < x1 - 190:
        lit = r.next() > 0.35
        col = "#F6D29A" if lit else "#2A3346"
        out.append(f'<rect x="{x}" y="{d1 - 31}" width="22" height="14" fill="{col}" opacity="{0.85 if lit else 1}"/>')
        if lit:
            refl.append(f'<rect x="{x}" y="{2 * WATER - (d1 - 17) + 8}" width="22" height="3" fill="#F6D29A" opacity="0.28"/>')
        x += 28

    # üst güverte ve köprüüstü
    d2 = d1 - 46
    upper = (
        f"M{x0 + 140} {d2} L{x0 + 140} {d2 - 34} L{x1 - 300} {d2 - 34} "
        f"Q{x1 - 250} {d2 - 32} {x1 - 214} {d2}Z"
    )
    out.append(f'<path d="{upper}" fill="#F4F3EE"/>')
    out.append(
        f'<path d="M{x1 - 330} {d2 - 26} L{x1 - 296} {d2 - 26} Q{x1 - 262} {d2 - 24} {x1 - 238} {d2 - 8} L{x1 - 330} {d2 - 8}Z" fill="#141A28"/>'
    )
    x = x0 + 156
    while x < x1 - 350:
        out.append(f'<rect x="{x}" y="{d2 - 24}" width="16" height="10" fill="#2A3346"/>')
        x += 24
    # baca/hava alığı ve direk
    out.append(f'<path d="M{x0 + 170} {d2 - 34} L{x0 + 176} {d2 - 60} L{x0 + 238} {d2 - 60} L{x0 + 246} {d2 - 34}Z" fill="#D9DADF"/>')
    out.append(f'<rect x="{x0 + 176}" y="{d2 - 60}" width="62" height="6" fill="#14305E"/>')
    mx = x1 - 360
    out.append(f'<rect x="{mx}" y="{d2 - 96}" width="3" height="62" fill="#C9CCD2"/>')
    out.append(f'<rect x="{mx - 16}" y="{d2 - 80}" width="35" height="2.5" fill="#C9CCD2"/>')
    out.append(f'<circle cx="{mx + 1.5}" cy="{d2 - 98}" r="2.6" fill="#FFF3DA"/>')
    # seyir fenerleri
    out.append(f'<circle cx="{x1 - 214}" cy="{d2 - 4}" r="2.2" fill="#6EE7A8"/>')
    out.append(f'<circle cx="{x0 + 22}" cy="{d1 - 40}" r="2" fill="#FFF3DA"/>')
    # küpeşte çizgisi
    out.append(f'<path d="M{x0 + 140} {d2 - 40} L{x1 - 300} {d2 - 40}" stroke="#AEB3BC" stroke-width="1.4"/>')

    # su hattındaki koyu temas gölgesi
    out.append(f'<path d="M{x0 + 10} {base + 1} L{x1 - 36} {base + 1}" stroke="#0B0F18" stroke-width="3" opacity="0.7"/>')
    # gövdenin suya yansıması (sönük, kırık şeritler)
    for k in range(9):
        yy = WATER + 10 + k * 9
        inset = k * 18
        refl.append(
            f'<rect x="{x0 + 20 + inset}" y="{yy}" width="{x1 - x0 - 90 - inset * 2}" height="3" fill="#D7D8DC" opacity="{f(0.16 - k * 0.015)}"/>'
        )
    return out, refl


def dimension_line() -> list[str]:
    """Gemi mimarlığı çizimlerindeki gibi ince tam boy (LOA) ölçü çizgisi."""
    y = WATER + 118
    x0, x1 = 360, 1098
    col = "#9BA3B0"
    out = [
        f'<path d="M{x0} {y} L{x1} {y}" stroke="{col}" stroke-width="1" opacity="0.7"/>',
        f'<path d="M{x0} {y - 8} L{x0} {y + 8} M{x1} {y - 8} L{x1} {y + 8}" stroke="{col}" stroke-width="1" opacity="0.7"/>',
        f'<path d="M{x0} {y} l10 -4 l0 8z M{x1} {y} l-10 -4 l0 8z" fill="{col}" opacity="0.7"/>',
    ]
    # istasyon çentikleri
    n = 10
    for i in range(1, n):
        xx = x0 + (x1 - x0) * i / n
        out.append(f'<path d="M{f(xx)} {y - 4} L{f(xx)} {y + 4}" stroke="{col}" stroke-width="1" opacity="0.45"/>')
    return out


def build() -> str:
    r = Lcg(1907)
    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice" '
        'role="img" aria-label="CAELUS Fleet Studio">',
        "<defs>",
        *sky(),
        "</defs>",
        f'<rect width="{W}" height="{WATER}" fill="url(#fsSky)"/>',
        *clouds(r),
        *far_shore(r),
        f'<rect y="{WATER}" width="{W}" height="{H - WATER}" fill="url(#fsSea)"/>',
    ]
    # gökyüzü parıltısının suya düşen sıcak yansıması
    for k in range(14):
        y = WATER + 6 + k * 12
        w = r.rng(80, 260)
        x = r.rng(0, W - w)
        parts.append(f'<rect x="{f(x)}" y="{y}" width="{f(w)}" height="2" fill="#E2A574" opacity="{f(0.16 - k * 0.01)}"/>')
    ship, refl = ferry()
    parts += refl
    parts += ship
    parts += pier()
    parts += dimension_line()
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def main() -> None:
    out = ROOT / "public" / "assets" / "v7" / "fleet-studio-art.svg"
    out.write_text(build(), encoding="utf-8")
    print(f"wrote {out.relative_to(ROOT)} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
