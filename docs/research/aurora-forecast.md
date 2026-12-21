# Microsoft Aurora for our own wave forecast — feasibility (prompt 13, Track C)

**Update 20 Dec 2026:** the user OK'd one Kaggle T4 run, and it has now been measured. The global wave model does not fit on a T4. A regional run fits and is fast, but with keyless inputs it is far less accurate than ECMWF's own wave forecast. Verdict: **no-go**. Details are in "Trial run" at the end.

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

## Trial run (19 to 20 Dec 2026)

Workflow `research-aurora-t4.yml`: CPU preparation on GitHub, then the forecast on Kaggle. The measured run is GitHub run 50696247620 on 20 Dec 2026, about 23:50 UTC. Its Kaggle kernel took 289 s in total, of which input preparation was 179 s and loading the checkpoint 47 s.

Two earlier kernel runs that day stopped on my own input-format mistakes before any forecast step, and they cost about 4 minutes of GPU time each. The first fed direction as sin and cos instead of raw degrees; the second loaded the 0.1° static file. The three Kaggle runs used about 15 minutes of GPU time together.

### What the wave model needs, read from the installed package

- 23 raw surface fields:
  - 4 atmospheric: 2t, 10u, 10v, msl.
  - The wave fields: total sea, wind sea, total swell, swell 1 and swell 2 (height, direction, period), plus the wave model's wind.
  - The model makes its own sin/cos and density channels from these, 47 channels in all.
- 5 atmospheric variables at 13 pressure levels.
- 5 static fields from `aurora-0.25-wave-static.pickle`.

### What keyless ECMWF open data supplies (measured)

- All atmospheric fields.
- Of the wave fields, only swh, mwd, mwp and pp1d. The wave model's wind is taken from the 10 m wind over wave-model sea points.
- **Wind sea, total swell, swell 1 and swell 2 (16 of the 24 wave channels) have no keyless source.** They go in as "no data". They come only from MARS (licensed) or Copernicus Marine (account).

### Measured on a Tesla T4 (15.6 GB, torch 2.11)

| Attempt | Grid | Result | Peak GPU memory | 24 h forecast |
|---|---|---|---|---|
| Global, fp32 | 721 x 1440 | out of memory | 14.26 GB | — |
| Global, autocast | 721 x 1440 | out of memory | 14.25 GB | — |
| Regional, fp32 (25–62 N, 0–44 E) | 148 x 176 | ran | 5.59 GB | 3.8 s (4 steps of 0.9–1.2 s) |

Significant wave height, 24 h after the 19 Dec 12 UTC start, against the ECMWF analysis at 20 Dec 12 UTC (RMSE / bias, in metres):

| | Whole regional window | East Mediterranean | North Sea |
|---|---|---|---|
| Aurora (regional, partial inputs) | 0.66 / −0.24 | 0.32 / +0.08 | 0.43 / +0.25 |
| Persistence (field at start) | 0.58 / −0.02 | 0.23 / −0.03 | 1.06 / +0.88 |
| ECMWF's own +24 h wave forecast | 0.12 / −0.01 | 0.08 / −0.03 | 0.07 / −0.03 |

Caveats:
- This is one forecast, on a regional window the model was not trained on, with 16 wave channels missing. It says nothing about Aurora's real skill with full inputs.
- The ECMWF forecast is scored against ECMWF's own analysis, which favours it.

### Recommendation

**No-go.** On a free T4 the global wave model does not fit. The regional run that fits is 4 to 6 times worse than the ECMWF forecast we can already use keylessly, and in the East Mediterranean it is worse than doing nothing (persistence). Keep ECMWF and GFS-Wave as the wave source. Look at Aurora again only if licensed wave partitions and a GPU with more than 16 GB become available.

### Kaggle sign-in

- The old `KAGGLE_USERNAME`/`KAGGLE_KEY` pair is refused by kaggle 2.2.5 for uploads and kernel pushes.
- The user added a `KAGGLE_API_TOKEN` secret on 20 Dec 2026, and the push worked with it.
- `ship3d-kaggle.yml` still uses the old pair, so it will probably be refused the same way when it next has jobs.
