# Microsoft Aurora for our own wave forecast — feasibility (prompt 13, Track C)

**Update 19 Dec 2026, after the user OK'd one Kaggle T4 run:** the trial workflow `research-aurora-t4.yml` is in place, and its CPU preparation runs. Two findings change the plan; see "Trial run (19 Dec 2026)" at the end.

Measured by GitHub Actions run 49787310939 (16 Dec 2026, ~11:36–11:40 UTC, `scripts/probe-research-bc.mjs`), plus what this repository's own workflows show. Feasibility only; nothing is integrated.

## Recommendation

**Not yet: one GPU run is needed before a go/no-go.** Licences and inputs are fine. The open question is whether the wave model fits and runs on a free Kaggle T4. That needs a Kaggle notebook with the `microsoft-aurora` package, which is a new dependency, and it uses your Kaggle GPU quota, so I'm asking before running it. Aurora joins the Track 0 router only if it beats the current source on the measured area.

## Licences (measured)

- Code, github.com/microsoft/aurora: **MIT License** (first line of LICENSE.txt).
- Checkpoints, huggingface.co/microsoft/aurora: model card licence **mit**.

## Checkpoints (measured sizes)

| File | Size |
|---|---|
| aurora-0.25-wave.ckpt (the wave model) | 4.70 GB |
| aurora-0.25-small-pretrained.ckpt | 0.42 GB |
| aurora-0.25-pretrained.ckpt | 4.68 GB |
| aurora-0.25-finetuned.ckpt | 4.69 GB |
| aurora-0.25-v1.5.ckpt | 4.68 GB |
| aurora-0.25-12h-pretrained.ckpt | 4.68 GB |
| aurora-0.25-v1.5-ensemble.ckpt | 4.69 GB |
| aurora-0.1-finetuned.ckpt | 4.48 GB |
| aurora-0.4-air-pollution.ckpt | 4.75 GB |

The small checkpoint (0.42 GB) is a pretrained atmosphere model, not the wave model. Only the 4.70 GB wave checkpoint forecasts waves.

## Inputs and verification data (measured)

- ECMWF open data, IFS 0.25° wave stream: the 00z index of 16 Dec 2026 answered 200 and lists swh (significant wave height), mwd and mwp. The 12z index was 404 at probe time because that run was not out yet. Licence CC BY 4.0.
- NOAA NDBC latest observations: 803 stations, 126 of them reporting wave height. These are mostly US and Pacific waters, with little in the Eastern Mediterranean.
- Eastern Mediterranean buoys: no keyless source was probed in this run. Copernicus Marine in-situ needs an account.

## Compute (not measured)

- VRAM on a Kaggle T4 (16 GB): **ölçülemedi**.
- Runtime of a 24 h forecast for two basins: **ölçülemedi**.
- Error compared with the current source (Open-Meteo / Track 0, ECMWF and GFS-Wave): **ölçülemedi**.

This repository's Kaggle stage (`ship3d-kaggle.yml`) shows the Kaggle secrets are set, so a run is technically possible once you OK the new package.

## Comparison plan once run

1. Initialise Aurora wave from the ECMWF 00z analysis.
2. Make a 24 h forecast for the Eastern Mediterranean and the North Sea.
3. Score significant wave height against the ECMWF and GFS-Wave forecasts for the same hours, and against NDBC buoys where they overlap (North Sea has none in NDBC, so use ECMWF analysis there).
4. Report VRAM, runtime and RMSE per basin, then go or no-go.

## Trial run (19 Dec 2026)

Workflow `research-aurora-t4.yml`. The CPU stage (`scripts/research/aurora/prep.py`) ran on GitHub; run 50410241205 is the first complete one. The GPU stage (`run_aurora.py` on Kaggle) has not run yet.

### What the wave model needs, read from the installed package

- 47 surface channels:
  - 4 atmospheric: 2t, 10u, 10v, msl.
  - 24 wave channels, each with a density channel: total sea, wind sea, total swell, swell 1 and swell 2 (height, direction as sin and cos, period), plus the wave model's wind.
- 5 atmospheric variables at 13 pressure levels.
- 5 static fields: lsm, z, slt, wmb, lat_mask. They come from `aurora-0.25-wave-static.pickle` in the model repository.

### What keyless ECMWF open data supplies (measured)

- All atmospheric fields at both input times.
- Of the wave fields, only swh, mwd, mwp and pp1d. Direction sin and cos are derived from mwd, and the wave model's wind from the 10 m wind over wave-model sea points.
- **16 of the 24 wave channels have no keyless source:** wind sea, total swell, swell 1 and swell 2. In a run they go in as "no data" (density 0), which the model's density channels allow. That is still far from what it was trained on, so **any skill score from such a run is not Aurora's real skill**. A fair comparison needs the HRES-WAM partitions, which come from MARS (licensed) or Copernicus Marine (account).
- Open data keeps about three days of runs. The 06/18 UTC runs are served under the oper and wave stream names.

### Kaggle sign-in (measured)

- The repository's `KAGGLE_USERNAME`/`KAGGLE_KEY` secrets can list datasets with kaggle 2.2.5.
- The same CLI refuses them for dataset uploads and for kernel pushes ("Authentication required").
- The GPU stage therefore needs a new API token, made at kaggle.com/settings/api, stored as the `KAGGLE_API_TOKEN` repository secret. No GPU quota was used by the failed attempts.
- The ship 3D Kaggle stage (`ship3d-kaggle.yml`) pushes kernels with the same secrets, so it will probably hit the same refusal the next time it has jobs.

### Still not measured

- VRAM, runtime and error on a T4: **ölçülemedi**, pending the token.
- Once the token is in place, one manual dispatch with `run_gpu=true` measures memory and time. The workflow tries the global grid in fp32 first, then autocast, then a regional grid.

### Recommendation now

**No-go for Aurora wave as a keyless forecast source.** Its wave inputs are not available without a licence or an account. The T4 run is still worth doing once, for memory and time, in case a licensed input source is added later.
