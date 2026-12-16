# Microsoft Aurora for our own wave forecast — feasibility (prompt 13, Track C)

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
