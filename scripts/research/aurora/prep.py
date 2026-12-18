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


def streams(hour: int) -> tuple[str, str]:
    return ("oper", "wave") if hour in (0, 12) else ("scda", "scwv")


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
    init = (now - timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    prev = init - timedelta(hours=6)
    valid = init + timedelta(hours=24)
    rep.update(init_utc=init.isoformat(), prev_utc=prev.isoformat(), valid_utc=valid.isoformat())

    arrays: dict[str, np.ndarray] = {}
    avail: dict[str, dict] = {}

    # Atmosphere, surface and pressure levels, at prev and init.
    for name in rep["surf_vars"]:
        src = ATMOS_SURF.get(name, name)
        is_wave = name not in ATMOS_SURF
        got = []
        for i, when in enumerate((prev, init)):
            st = streams(when.hour)[1 if is_wave else 0]
            msgs = fetch(client, when, 0, st, src)
            ok = [m for m in msgs or [] if "values" in m]
            if ok:
                arrays[f"surf/{name}/{i}"] = to_aurora_grid(ok[0])
                got.append(when.isoformat())
            else:
                avail.setdefault(name, {})["error"] = (msgs or [{}])[0].get("error", "no message")
        avail.setdefault(name, {}).update(kind="wave" if is_wave else "atmos_surf", source=src, times=got)

    for name in rep["atmos_vars"]:
        src = ATMOS_PL.get(name, name)
        got = []
        for i, when in enumerate((prev, init)):
            msgs = fetch(client, when, 0, streams(when.hour)[0], src, LEVELS)
            ok = {m["level"]: m for m in msgs or [] if "values" in m}
            if all(lv in ok for lv in LEVELS):
                cube = np.stack([to_aurora_grid(ok[lv]) for lv in LEVELS])
                arrays[f"atmos/{name}/{i}"] = cube * (G if src == "gh" else 1.0)
                got.append(when.isoformat())
            else:
                avail.setdefault(name, {})["error"] = f"levels found {sorted(ok)}" if ok else (msgs or [{}])[0].get("error", "no message")
        avail.setdefault(name, {}).update(kind="atmos_pl", source=src, times=got)

    # Static fields from the model repository.
    static_report = {}
    for fname in rep["hf_static_files"]:
        try:
            import pickle

            with open(hf_hub_download("microsoft/aurora", fname), "rb") as f:
                st = pickle.load(f)
            static_report[fname] = sorted(st.keys())
            for k, v in st.items():
                if k in rep["static_vars"] and f"static/{k}" not in arrays:
                    arrays[f"static/{k}"] = np.asarray(v, np.float32)
        except Exception as exc:
            static_report[fname] = f"{type(exc).__name__}: {exc}"[:200]
    rep["static_files_keys"] = static_report
    rep["static_missing"] = [k for k in rep["static_vars"] if f"static/{k}" not in arrays]

    # Truth and the current-source baseline for significant wave height.
    for key, when, step in (("truth_swh", valid, 0), ("ecmwf_fc24_swh", init, 24)):
        msgs = fetch(client, when, step, streams(when.hour)[1], "swh")
        ok = [m for m in msgs or [] if "values" in m]
        if ok:
            arrays[key] = to_aurora_grid(ok[0])
        rep[f"{key}_ok"] = bool(ok)

    rep["variables"] = avail
    rep["missing_vars"] = sorted(n for n, a in avail.items() if len(a.get("times", [])) < 2)
    rep["ready_for_gpu"] = not rep["missing_vars"] and not rep["static_missing"] and rep.get("truth_swh_ok", False)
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
