"""Aurora 0.25 deg wave trial on a Kaggle T4 (prompt 13, Track C). Runs inside the Kaggle kernel.

Reads the inputs that prep.py built on a CPU runner, runs a 24 h forecast (4 x 6 h steps) and
scores significant wave height against the ECMWF analysis at the valid time, next to two
baselines: persistence (the wave field at init) and ECMWF's own +24 h forecast. It records the GPU,
peak memory and time of every attempt, and stops at the first attempt that runs. Writes
/kaggle/working/aurora_result.json whatever happens.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import traceback
import urllib.request
from datetime import datetime

import numpy as np

RES: dict = {"started_utc": datetime.utcnow().isoformat(timespec="seconds") + "Z", "attempts": []}
OUT = "/kaggle/working/aurora_result.json"
PREP_URL = "__PREP_URL__"
LEVELS = (50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 850, 925, 1000)
REGIONS = {"global_ocean": None, "east_med": (30.0, 20.0, 41.0, 36.0), "north_sea": (51.0, -4.0, 60.0, 9.0)}


def save() -> None:
    with open(OUT, "w") as f:
        json.dump(RES, f, indent=2)


def scores(pred: np.ndarray, truth: np.ndarray, lat: np.ndarray, lon: np.ndarray) -> dict:
    out = {}
    lon180 = np.where(lon > 180, lon - 360, lon)
    for name, box in REGIONS.items():
        m = np.isfinite(truth) & np.isfinite(pred)
        if box:
            s, w, n, e = box
            m &= (lat[:, None] >= s) & (lat[:, None] <= n) & (lon180[None, :] >= w) & (lon180[None, :] <= e)
        if m.sum() == 0:
            out[name] = None
            continue
        wgt = np.broadcast_to(np.cos(np.deg2rad(lat))[:, None], truth.shape)[m]
        d = pred[m] - truth[m]
        out[name] = {
            "n_cells": int(m.sum()),
            "rmse_m": round(float(np.sqrt(np.average(d * d, weights=wgt))), 3),
            "bias_m": round(float(np.average(d, weights=wgt)), 3),
        }
    return out


def main() -> None:
    import torch

    RES["gpu"] = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    RES["gpu_total_gb"] = round(torch.cuda.get_device_properties(0).total_memory / 1e9, 2) if torch.cuda.is_available() else None
    RES["torch"] = torch.__version__
    save()

    t = time.perf_counter()
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "microsoft-aurora", "ecmwf-opendata", "eccodes"], check=True)
    RES["pip_s"] = round(time.perf_counter() - t, 1)

    # Inputs are prepared here with the same prep.py the CPU gate ran (Kaggle's API key for this
    # repository can read but not upload datasets). The URL is pinned to the pushed commit.
    t = time.perf_counter()
    urllib.request.urlretrieve(PREP_URL, "/kaggle/working/prep.py")
    prep = subprocess.run([sys.executable, "/kaggle/working/prep.py"], cwd="/kaggle/working", capture_output=True, text=True)
    RES["prep_s"] = round(time.perf_counter() - t, 1)
    if prep.returncode != 0:
        RES["error"] = "input preparation failed: " + (prep.stderr or prep.stdout)[-1500:]
        return
    import aurora
    from aurora import AuroraWave, Batch, Metadata, rollout

    RES["aurora_version"] = getattr(aurora, "__version__", "unknown")

    path = "/kaggle/working/out/aurora_inputs.npz"
    meta_path = "/kaggle/working/out/prep_report.json"
    rep = json.load(open(meta_path))
    d = np.load(path)
    init = datetime.fromisoformat(rep["init_utc"]).replace(tzinfo=None)
    RES.update(
        init_utc=rep["init_utc"],
        valid_utc=rep["valid_utc"],
        time_mode=rep.get("time_mode"),
        missing_vars=rep.get("missing_vars", []),
        surf_no_data=rep.get("surf_no_data", []),
        surf_derived=rep.get("surf_derived", []),
    )
    if not rep.get("ready_for_gpu"):
        RES["error"] = "inputs incomplete: " + json.dumps({k: rep.get(k) for k in ("missing_vars", "static_missing", "truth_swh_ok")})
        return

    t = time.perf_counter()
    model = AuroraWave()
    model.load_checkpoint()
    model.eval()
    RES["model_has_autocast_flag"] = hasattr(model, "autocast")
    RES["checkpoint_load_s"] = round(time.perf_counter() - t, 1)
    save()

    H, W = 721, 1440
    lat_full = np.linspace(90, -90, H)
    lon_full = np.arange(0, 360, 0.25)

    def field(key: str, shape) -> np.ndarray:
        return d[key] if key in d.files else np.full(shape, np.nan, np.float32)

    # model.surf_vars lists the model's internal channels (direction as sin/cos, a density channel
    # per wave field). The batch takes the raw fields instead: direction in degrees and NaN where
    # there is no data; the model derives sin/cos and densities itself.
    raw_names: list[str] = []
    for n in model.surf_vars:
        if n.endswith("_density"):
            continue
        base = n[:-4] if n.endswith(("_sin", "_cos")) else n
        if base not in raw_names:
            raw_names.append(base)
    RES["batch_surf_vars"] = raw_names

    def raw_field(name: str, i: int) -> np.ndarray:
        dens = d[f"surf/{name}_density/{i}"] if f"surf/{name}_density/{i}" in d.files else None
        if f"surf/{name}_sin/{i}" in d.files:
            sn, cs = d[f"surf/{name}_sin/{i}"], d[f"surf/{name}_cos/{i}"]
            v = (np.rad2deg(np.arctan2(sn, cs)) % 360).astype(np.float32)
        else:
            v = field(f"surf/{name}/{i}", (H, W)).astype(np.float32)
        if dens is not None:
            v = np.where(dens > 0, v, np.nan).astype(np.float32)
        return v

    def make_batch(lat_sl: slice, lon_sl: slice) -> Batch:
        surf = {n: torch.from_numpy(np.stack([raw_field(n, 0), raw_field(n, 1)])[None][..., lat_sl, lon_sl].copy()) for n in raw_names}
        atmos = {n: torch.from_numpy(np.stack([d[f"atmos/{n}/0"], d[f"atmos/{n}/1"]])[None][..., lat_sl, lon_sl].copy()) for n in model.atmos_vars}
        static = {}
        for n in model.static_vars:
            a = d[f"static/{n}"]
            if a.shape[0] == H - 1:
                a = np.concatenate([a, a[-1:]], 0)
            static[n] = torch.from_numpy(a[lat_sl, lon_sl].copy())
        return Batch(
            surf_vars=surf,
            static_vars=static,
            atmos_vars=atmos,
            metadata=Metadata(lat=torch.from_numpy(lat_full[lat_sl].copy()), lon=torch.from_numpy(lon_full[lon_sl].copy()), time=(init,), atmos_levels=LEVELS),
        )

    attempts = [
        ("global_fp32", slice(None), slice(None), False),
        ("global_autocast", slice(None), slice(None), True),
        # Mediterranean, Black Sea and the North Sea approaches: 25-62 N, 0-44 E (no dateline wrap).
        ("regional_fp32", slice(int((90 - 62) / 0.25), int((90 - 62) / 0.25) + 148), slice(0, 176), False),
    ]
    for name, lat_sl, lon_sl, autocast in attempts:
        a = {"name": name, "autocast": autocast}
        RES["attempts"].append(a)
        try:
            torch.cuda.empty_cache()
            torch.cuda.reset_peak_memory_stats()
            model.autocast = autocast
            model.to("cuda")
            batch = make_batch(lat_sl, lon_sl)
            a["grid"] = list(batch.surf_vars[model.surf_vars[0]].shape[-2:])
            t = time.perf_counter()
            step_s = []
            preds = []
            with torch.inference_mode():
                ts = time.perf_counter()
                for p in rollout(model, batch, steps=4):
                    torch.cuda.synchronize()
                    step_s.append(round(time.perf_counter() - ts, 1))
                    preds.append(p.to("cpu"))
                    ts = time.perf_counter()
            a.update(ok=True, forecast_24h_s=round(time.perf_counter() - t, 1), step_s=step_s, peak_gpu_gb=round(torch.cuda.max_memory_allocated() / 1e9, 2))
            swh = preds[-1].surf_vars["swh"][0, 0].numpy()
            lat = preds[-1].metadata.lat.numpy()
            lon = preds[-1].metadata.lon.numpy()
            li = np.round((90 - lat) / 0.25).astype(int)
            lj = np.round((lon % 360) / 0.25).astype(int) % W
            truth = d["truth_swh"][np.ix_(li, lj)]
            persist = d["surf/swh/1"][np.ix_(li, lj)] if "surf/swh/1" in d.files else None
            a["score_swh_vs_ecmwf_analysis"] = {
                "aurora_24h": scores(swh, truth, lat, lon),
                "persistence": scores(persist, truth, lat, lon) if persist is not None else None,
                "ecmwf_fc_24h": scores(d["ecmwf_fc24_swh"][np.ix_(li, lj)], truth, lat, lon) if "ecmwf_fc24_swh" in d.files else None,
            }
            save()
            break
        except Exception as exc:
            a.update(ok=False, error=f"{type(exc).__name__}: {exc}"[:500], peak_gpu_gb=round(torch.cuda.max_memory_allocated() / 1e9, 2) if torch.cuda.is_available() else None)
            model.to("cpu")
            save()
            if "out of memory" not in str(exc).lower():
                break  # only a memory failure is worth a smaller attempt


if __name__ == "__main__":
    t0 = time.perf_counter()
    try:
        main()
    except Exception:
        RES["error"] = traceback.format_exc()[-1500:]
    RES["total_s"] = round(time.perf_counter() - t0, 1)
    save()
    for f in ("/kaggle/working/out/aurora_inputs.npz",):
        try:
            os.remove(f)
        except OSError:
            pass
    print(json.dumps(RES))
