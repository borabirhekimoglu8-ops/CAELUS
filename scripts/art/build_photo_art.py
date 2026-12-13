"""
CAELUS fotoğraf makyajı: kullanıcının verdiği iki fotoğrafı CAELUS paletine (gece laciverti,
altın ışık, buz mavisi) taşıyan, yağlı boya dokulu (Kuwahara) geniş sahnelere çevirir.

  python3 -I build_photo_art.py <bogaz.jpg> <feribot.jpg> <cikti_klasoru>

Çıktı:
  bosphorus-photo-art.webp    1600x600, köprüler sağda, sol taraf yazı için karanlık
  fleet-studio-photo-art.webp 1200x630, feribot sağda, solda su
Kaynak fotoğraflar repoya konmaz.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


def box_mean(a: np.ndarray, r: int) -> np.ndarray:
    """(2r+1)^2 kutu ortalaması, kenarlar yansıtılarak; a: HxW veya HxWxC."""
    pad = [(r + 1, r), (r + 1, r)] + ([(0, 0)] if a.ndim == 3 else [])
    p = np.pad(a, pad, mode="reflect").astype(np.float64)
    c = p.cumsum(0).cumsum(1)
    k = 2 * r + 1
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s / (k * k)


def shift(a: np.ndarray, dy: int, dx: int) -> np.ndarray:
    """Kenar tekrarlı kaydırma (np.roll gibi sarmaz)."""
    h, w = a.shape[:2]
    pad = [(abs(dy), abs(dy)), (abs(dx), abs(dx))] + [(0, 0)] * (a.ndim - 2)
    p = np.pad(a, pad, mode="edge")
    return p[abs(dy) - dy : abs(dy) - dy + h, abs(dx) - dx : abs(dx) - dx + w]


def kuwahara(rgb: np.ndarray, q: int) -> np.ndarray:
    """Dört çeyrekli Kuwahara (q: çeyrek yarıçapı): kenarı korur, yüzeyi fırça gibi düzleştirir."""
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    mean = box_mean(rgb, q)
    m1 = box_mean(lum, q)
    var = box_mean(lum * lum, q) - m1 * m1
    best = np.full(lum.shape, np.inf)
    out = rgb.copy()
    for dy in (-q, q):
        for dx in (-q, q):
            v = shift(var, dy, dx)
            mu = shift(mean, dy, dx)
            take = v < best
            best = np.where(take, v, best)
            out[take] = mu[take]
    return out


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def grade(rgb, exposure, sat_keep, shadow_tint, high_tint, gamma):
    """Pozlama, doygunluk, gölgeye lacivert ve ışığa altın ton (split-tone)."""
    x = np.clip(rgb * exposure, 0, 1) ** gamma
    lum = (x @ np.array([0.299, 0.587, 0.114]))[..., None]
    x = lum + (x - lum) * sat_keep
    sh = (1 - lum) ** 2
    hi = smoothstep(0.35, 1.0, lum)
    x = x + np.array(shadow_tint) * sh
    x = x * (1 + (np.array(high_tint) - 1) * hi)
    return np.clip(x, 0, 1)


def bloom(rgb: np.ndarray, thresh: float, radius: float, amount: float) -> np.ndarray:
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    hi = rgb * smoothstep(thresh, 1.0, lum)[..., None]
    img = Image.fromarray((hi * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))
    return np.clip(rgb + amount * np.asarray(img, dtype=np.float64) / 255.0, 0, 1)


def grain_vignette(rgb: np.ndarray, grain: float, vig: float, center=(0.5, 0.5), seed=7) -> np.ndarray:
    h, w, _ = rgb.shape
    rng = np.random.default_rng(seed)
    n = rng.normal(0, grain, (h, w, 1))
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx / w - center[0]) * 1.2) ** 2 + ((yy / h - center[1])) ** 2)
    v = 1 - vig * smoothstep(0.35, 0.95, d)
    return np.clip(rgb * v[..., None] + n, 0, 1)


def place_right(photo: np.ndarray, W: int, feather: int, bg) -> np.ndarray:
    """Fotoğrafı sağa yerleştirir; sol kenarı gece laciverti zemine yumuşakça erir."""
    h, pw, _ = photo.shape
    canvas = np.ones((h, W, 3)) * (np.array(bg) / 255.0)
    x0 = W - pw
    a = smoothstep(0, 1, np.arange(pw) / feather)[None, :, None]
    canvas[:, x0:] = canvas[:, x0:] * (1 - a) + photo * a
    return canvas


def to_arr(img: Image.Image) -> np.ndarray:
    return np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0


def build_bosphorus(src: Path, out: Path) -> None:
    W, H = 1600, 600
    crop = Image.open(src).convert("RGB").crop((0, 150, 496, 520))  # üç köprü
    pw = 1180
    ph = round(crop.height * pw / crop.width)
    photo = crop.resize((pw, ph), Image.LANCZOS).filter(ImageFilter.MedianFilter(3))
    top = 130  # üçüncü köprü üstte kalsın
    photo = photo.crop((0, top, pw, top + H))
    a = to_arr(photo)
    a = grade(a, exposure=1.05, sat_keep=0.82, shadow_tint=(0.0, 0.012, 0.035), high_tint=(1.05, 1.0, 0.86), gamma=1.12)
    a = bloom(a, 0.45, 6, 0.6)
    a = bloom(a, 0.6, 22, 0.25)
    scene = place_right(a, W, 420, (6, 11, 20))
    yy = np.arange(H) / H
    scene = scene * (0.7 + 0.3 * smoothstep(0.0, 0.3, yy))[:, None, None]
    scene = grain_vignette(scene, 0.01, 0.3, center=(0.7, 0.55))
    Image.fromarray((scene * 255).round().astype(np.uint8)).save(out / "bosphorus-photo-art.webp", quality=84, method=6)


def water_extension(patch: np.ndarray, width: int) -> np.ndarray:
    """Su dokusunu aynalayarak sola uzatır; yatay bulanıklık ek yerlerini gizler."""
    tiles, flip, total = [], False, 0
    while total < width:
        tiles.append(patch[:, ::-1] if flip else patch)
        flip = not flip
        total += patch.shape[1]
    ext = np.concatenate(tiles[::-1], axis=1)[:, -width:]
    img = Image.fromarray((ext * 255).round().astype(np.uint8))
    img = img.resize((width // 4, img.height), Image.BILINEAR).resize((width, img.height), Image.BICUBIC)
    return np.asarray(img, dtype=np.float64) / 255.0


def build_fleet(src: Path, out: Path) -> None:
    W, H = 1200, 630
    crop = Image.open(src).convert("RGB").crop((0, 60, 415, 400))  # üst yapı, pencere bandı, burun
    pw = round(crop.width * H / crop.height)
    photo = to_arr(crop.resize((pw, H), Image.LANCZOS))
    patch = photo[:, : round(pw * 0.2)]  # fotoğrafın solundaki açık su
    ext = water_extension(patch, W - pw)
    scene = np.concatenate([ext, photo], axis=1)
    seam = 80
    a = smoothstep(0, 1, np.arange(seam) / seam)[None, :, None]
    x0 = W - pw
    scene[:, x0 : x0 + seam] = ext[:, -seam:] * (1 - a) + photo[:, :seam] * a
    scene = kuwahara(scene, 2)
    scene = grade(scene, exposure=0.86, sat_keep=0.6, shadow_tint=(0.0, 0.015, 0.04), high_tint=(1.06, 1.0, 0.85), gamma=1.15)
    scene = bloom(scene, 0.72, 10, 0.3)
    sharp = Image.fromarray((scene * 255).round().astype(np.uint8)).filter(ImageFilter.UnsharpMask(2, 50, 2))
    scene = grain_vignette(to_arr(sharp), 0.012, 0.45, center=(0.66, 0.5))
    Image.fromarray((scene * 255).round().astype(np.uint8)).save(out / "fleet-studio-photo-art.webp", quality=84, method=6)


if __name__ == "__main__":
    bos, fer, dst = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    dst.mkdir(parents=True, exist_ok=True)
    build_bosphorus(bos, dst)
    build_fleet(fer, dst)
