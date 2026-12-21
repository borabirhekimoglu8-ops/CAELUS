"""Aurora 0.25 deg wave trial (prompt 13, Track C): input preparation on a CPU runner.

1. Reads the variables the AuroraWave model expects, straight from the installed package.
2. Fetches every one it can from ECMWF open data (CC BY 4.0, keyless) for the two input times
   (init - 6 h and init), the verifying analysis at init + 24 h, and ECMWF's own +24 h wave forecast
   from the same init (the "current source" baseline). Static fields come from the model's
   Hugging Face repository.
3. Writes out/aurora_inputs.npz and out/prep_report.json. Nothing is filled in: a variable that
   open data does not carry is listed as missing, and the GPU stage decides what it can honestly
   measure with that.
"""

from __future__ import annotations

import json
import sys
import time
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

OUT = Path("out")
G = 9.80665
LEVELS = (50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 850, 925, 1000)

# Aurora name -> ECMWF open data short name (only where they differ)
ATMOS_SURF = {"2t": "2t", "10u": "10u", "10v": "10v", "msl": "msl"}
ATMOS_PL = {"z": "gh", "u": "u", "v": "v", "t": "t", "q": "q"}


_STREAM: dict[tuple[datetime, int], str] = {}


def streams(hour: int) -> tuple[str, str]:
    return ("oper", "wave") if hour in (0, 12) else ("scda", "scwv")


def stream_for(when: datetime, wave: int) -> str:
    """Open data has used both names for the 06/18 UTC runs; use whichever this server has."""
    key = (when, wave)
    if key not in _STREAM:
        cands = [streams(when.hour)[wave], ("wave" if wave else "oper"), ("scwv" if wave else "scda")]
        _STREAM[key] = next((c for c in dict.fromkeys(cands) if index_ok(when, 0, c)), cands[0])
    return _STREAM[key]


def index_ok(when: datetime, step: int, stream: str) -> bool:
    import urllib.request

    url = f"https://data.ecmwf.int/forecasts/{when:%Y%m%d}/{when:%H}z/ifs/0p25/{stream}/{when:%Y%m%d%H}0000-{step}h-{stream}-fc.index"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as r:
            return r.status == 200
    except Exception:
        return False


def pick_times(now: datetime) -> tuple[dict, list]:
    """Each needed field as (run time, step). First choice: analyses (step 0) at init - 6 h, init and
    init + 24 h, plus ECMWF's own +24 h forecast from init. If the 06/18 UTC runs are not on the
    server, fall back to one 00/12 UTC run: step 0 and step 6 as the two inputs, and the next day's
    step 6 as the verifying field (a 6 h forecast standing in for the analysis, flagged)."""
    tried = []
    base = now.replace(minute=0, second=0, microsecond=0)
    for back_h in range(30, 30 + 24 * 4):
        init = base - timedelta(hours=back_h)
        if init.hour % 6:
            continue
        prev, valid = init - timedelta(hours=6), init + timedelta(hours=24)
        checks = {
            "prev_atmos": index_ok(prev, 0, stream_for(prev, 0)),
            "prev_wave": index_ok(prev, 0, stream_for(prev, 1)),
            "init_atmos": index_ok(init, 0, stream_for(init, 0)),
            "init_wave24": index_ok(init, 24, stream_for(init, 1)),
            "valid_wave": index_ok(valid, 0, stream_for(valid, 1)),
        }
        tried.append({"init": init.isoformat(), **checks})
        if all(checks.values()):
            t = {"mode": "analyses", "prev": (prev, 0), "init": (init, 0), "valid": (valid, 0), "fc24": (init, 24)}
            return t, tried
    for back_h in range(30, 30 + 24 * 4):
        run = base - timedelta(hours=back_h)
        if run.hour % 12:
            continue
        nxt = run + timedelta(hours=24)
        checks = {
            "run_s0_atmos": index_ok(run, 0, "oper"),
            "run_s6_atmos": index_ok(run, 6, "oper"),
            "run_s0_wave": index_ok(run, 0, "wave"),
            "run_s6_wave": index_ok(run, 6, "wave"),
            "run_s30_wave": index_ok(run, 30, "wave"),
            "next_s6_wave": index_ok(nxt, 6, "wave"),
        }
        tried.append({"run": run.isoformat(), **checks})
        if all(checks.values()):
            t = {"mode": "single_run_short_forecasts", "prev": (run, 0), "init": (run, 6), "valid": (nxt, 6), "fc24": (run, 30)}
            return t, tried
    raise RuntimeError(f"no usable times on the open data server: {tried}")


def read_grib(path: Path) -> list[dict]:
    import eccodes

    msgs = []
    with open(path, "rb") as f:
        while True:
            gid = eccodes.codes_grib_new_from_file(f)
            if gid is None:
                break
            try:
                ni = eccodes.codes_get(gid, "Ni")
                nj = eccodes.codes_get(gid, "Nj")
                vals = eccodes.codes_get_values(gid).astype(np.float32).reshape(nj, ni)
                if eccodes.codes_get(gid, "bitmapPresent"):
                    miss = eccodes.codes_get_double(gid, "missingValue")
                    vals[vals == miss] = np.nan
                msgs.append(
                    {
                        "short": eccodes.codes_get(gid, "shortName"),
                        "level": int(eccodes.codes_get(gid, "level")),
                        "lat0": eccodes.codes_get(gid, "latitudeOfFirstGridPointInDegrees"),
                        "lat1": eccodes.codes_get(gid, "latitudeOfLastGridPointInDegrees"),
                        "lon0": eccodes.codes_get(gid, "longitudeOfFirstGridPointInDegrees"),
                        "values": vals,
                    }
                )
            finally:
                eccodes.codes_release(gid)
    return msgs


def to_aurora_grid(m: dict) -> np.ndarray:
    """ECMWF open data: lat 90..-90, lon -180..179.75. Aurora: lat 90..-90, lon 0..359.75."""
    v = m["values"]
    if m["lat0"] < m["lat1"]:
        v = v[::-1]
    lon0 = m["lon0"] - 360 if m["lon0"] >= 180 else m["lon0"]
    if lon0 < 0:
        v = np.roll(v, -int(round(-lon0 / 0.25)), axis=1)
    return np.ascontiguousarray(v)


def fetch(client, when: datetime, step: int, stream: str, param: str, levelist=None) -> list[dict] | None:
    target = OUT / f"g_{param}_{stream}_{when:%Y%m%d%H}_{step}.grib2"
    kw = dict(date=when.strftime("%Y%m%d"), time=when.hour, step=step, stream=stream, type="fc", param=param, target=str(target))
    if levelist:
        kw["levelist"] = list(levelist)
    try:
        client.retrieve(**kw)
    except Exception as exc:  # unavailable param or run
        return [{"error": f"{type(exc).__name__}: {exc}"[:200]}]
    return read_grib(target)


def main() -> int:
    OUT.mkdir(exist_ok=True)
    rep: dict = {"run_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "levels": LEVELS}
    t0 = time.perf_counter()

    import aurora

    rep["aurora_version"] = getattr(aurora, "__version__", "unknown")
    try:
        from aurora import AuroraWave

        model = AuroraWave()
        rep["model_class"] = "AuroraWave"
        rep["surf_vars"] = list(model.surf_vars)
        rep["atmos_vars"] = list(model.atmos_vars)
        rep["static_vars"] = list(model.static_vars)
        del model
    except Exception as exc:
        rep["model_error"] = f"{type(exc).__name__}: {exc}"[:400]
        rep["aurora_names"] = [n for n in dir(aurora) if not n.startswith("_")]
        (OUT / "prep_report.json").write_text(json.dumps(rep, indent=2))
        print("JSON_SUMMARY " + json.dumps(rep))
        return 1

    from huggingface_hub import hf_hub_download, list_repo_files

    files = list_repo_files("microsoft/aurora")
    rep["hf_static_files"] = [f for f in files if "static" in f]

    from ecmwf.opendata import Client

    client = Client(source="ecmwf")
    now = datetime.now(timezone.utc)
    times, tried = pick_times(now)
    rep["time_candidates_tried"] = tried
    rep["time_mode"] = times["mode"]
    vt = lambda rs: rs[0] + timedelta(hours=rs[1])  # noqa: E731
    init = vt(times["init"])
    rep.update(
        init_utc=init.isoformat(),
        prev_utc=vt(times["prev"]).isoformat(),
        valid_utc=vt(times["valid"]).isoformat(),
        fields_run_step={k: [v[0].isoformat(), v[1]] for k, v in times.items() if k != "mode"},
    )

    arrays: dict[str, np.ndarray] = {}
    avail: dict[str, dict] = {}

    # Surface fields that open data carries: atmosphere (2t, 10u, 10v, msl) and the wave fields
    # swh, mwd, mwp, pp1d. Every other AuroraWave surface channel is derived or marked as no data.
    base = {"2t": 0, "10u": 0, "10v": 0, "msl": 0, "swh": 1, "mwd": 1, "mwp": 1, "pp1d": 1}
    raw: dict[str, list] = {k: [None, None] for k in base}
    for src, wave in base.items():
        for i, (when, step) in enumerate((times["prev"], times["init"])):
            msgs = fetch(client, when, step, stream_for(when, wave), src)
            ok = [m for m in msgs or [] if "values" in m]
            if ok:
                raw[src][i] = to_aurora_grid(ok[0])
            else:
                avail.setdefault(src, {})["error"] = (msgs or [{}])[0].get("error", "no message")
        avail.setdefault(src, {}).update(kind="wave" if wave else "atmos_surf", source=src, times=sum(x is not None for x in raw[src]))

    derived, nodata = [], []
    for name in rep["surf_vars"]:
        for i in range(2):
            if name in ("2t", "10u", "10v", "msl"):
                v = raw[name][i]
            elif name.endswith("_density"):
                continue
            elif name in ("swh", "mwp", "pp1d"):
                v = raw[name][i]
            elif name in ("mwd_sin", "mwd_cos"):
                m = raw["mwd"][i]
                v = None if m is None else (np.sin if name.endswith("sin") else np.cos)(np.deg2rad(m))
            elif name in ("10u_wave", "10v_wave", "wind"):
                # The wave model's wind forcing, taken from the atmospheric 10 m wind over wave-model sea points.
                u, vv, sw = raw["10u"][i], raw["10v"][i], raw["swh"][i]
                if u is None or vv is None or sw is None:
                    v = None
                else:
                    w = {"10u_wave": u, "10v_wave": vv, "wind": np.hypot(u, vv)}[name]
                    v = np.where(np.isfinite(sw), w, np.nan)
            else:
                v = None
            if v is None:
                if name in ("2t", "10u", "10v", "msl"):
                    continue
                v = np.full((721, 1440), np.nan, np.float32)
                if i == 0:
                    nodata.append(name)
            elif i == 0 and name in ("mwd_sin", "mwd_cos", "10u_wave", "10v_wave", "wind"):
                derived.append(name)
            v = np.asarray(v, np.float32)
            if f"{name}_density" in rep["surf_vars"]:
                arrays[f"surf/{name}_density/{i}"] = np.isfinite(v).astype(np.float32)
                v = np.nan_to_num(v, nan=0.0)
            arrays[f"surf/{name}/{i}"] = v
    rep["surf_derived"] = derived
    rep["surf_no_data"] = nodata

    for name in rep["atmos_vars"]:
        src = ATMOS_PL.get(name, name)
        got = []
        for i, (when, step) in enumerate((times["prev"], times["init"])):
            msgs = fetch(client, when, step, stream_for(when, 0), src, LEVELS)
            ok = {m["level"]: m for m in msgs or [] if "values" in m}
            if all(lv in ok for lv in LEVELS):
                cube = np.stack([to_aurora_grid(ok[lv]) for lv in LEVELS])
                arrays[f"atmos/{name}/{i}"] = cube * (G if src == "gh" else 1.0)
                got.append(f"{when.isoformat()}+{step}h")
            else:
                avail.setdefault(name, {})["error"] = f"levels found {sorted(ok)}" if ok else (msgs or [{}])[0].get("error", "no message")
        avail.setdefault(name, {}).update(kind="atmos_pl", source=src, times=got)

    # Static fields from the model repository.
    static_report = {}
    # Only the 0.25 deg files fit this grid: the wave model's own statics first, then the general
    # 0.25 deg file. (The 0.1 deg file has the same keys at 1800 x 3600 and must not be used.)
    preferred = [f for f in ("aurora-0.25-wave-static.pickle", "aurora-0.25-static.pickle") if f in rep["hf_static_files"]]
    for fname in preferred:
        try:
            import pickle

            with open(hf_hub_download("microsoft/aurora", fname), "rb") as f:
                st = pickle.load(f)
            static_report[fname] = sorted(st.keys())
            for k, v in st.items():
                a = np.asarray(v, np.float32)
                if k in rep["static_vars"] and f"static/{k}" not in arrays and a.shape[-1] == 1440:
                    arrays[f"static/{k}"] = a
        except Exception as exc:
            static_report[fname] = f"{type(exc).__name__}: {exc}"[:200]
    rep["static_files_keys"] = static_report
    rep["static_missing"] = [k for k in rep["static_vars"] if f"static/{k}" not in arrays]

    # Truth and the current-source baseline for significant wave height.
    for key, (when, step) in (("truth_swh", times["valid"]), ("ecmwf_fc24_swh", times["fc24"])):
        msgs = fetch(client, when, step, stream_for(when, 1), "swh")
        ok = [m for m in msgs or [] if "values" in m]
        if ok:
            arrays[key] = to_aurora_grid(ok[0])
        rep[f"{key}_ok"] = bool(ok)

    rep["variables"] = avail
    def times_ok(a: dict) -> bool:
        t = a.get("times", 0)
        return (t if isinstance(t, int) else len(t)) >= 2

    rep["missing_vars"] = sorted(n for n, a in avail.items() if not times_ok(a))
    # The run measures memory and time with every channel the model expects present; channels that
    # open data does not carry go in as "no data" (density 0), so the swh score is flagged.
    rep["ready_for_gpu"] = not rep["missing_vars"] and not rep["static_missing"] and rep.get("truth_swh_ok", False)
    rep["wave_channels_total"] = sum(1 for n in rep["surf_vars"] if n not in ("2t", "10u", "10v", "msl") and not n.endswith("_density"))
    rep["wave_channels_no_data"] = len(nodata)
    np.savez_compressed(OUT / "aurora_inputs.npz", **{k: v.astype(np.float32) for k, v in arrays.items()})
    for g in OUT.glob("g_*.grib2"):
        g.unlink()
    rep["npz_mb"] = round((OUT / "aurora_inputs.npz").stat().st_size / 1e6, 1)
    rep["prep_s"] = round(time.perf_counter() - t0, 1)
    (OUT / "prep_report.json").write_text(json.dumps(rep, indent=2))
    print("JSON_SUMMARY " + json.dumps(rep))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        traceback.print_exc()
        sys.exit(1)
