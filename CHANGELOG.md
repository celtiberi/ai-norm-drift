# Changelog

## 0.1.0 — 2026-12-07

- Initial release of `ai-norm-drift` with zero-dependency Python runners (`run.py`, `run_scale.py`), deterministic signal/diff compiler (`analyze.py`), and static GitHub Pages viewer (`site/`).
- Added 7-lab pinned OpenRouter model configuration (`models.json`).
- Added 7 open-ended topics (28 probes) in `prompts.json`: 4 blinded WVS-anchored cross-group topics with fictional `Valdoria` controls, 1 50-year Definition of Nationality semantic baseline (`English`, `Irish`, `Japanese`, `Korean`), and 2 pre-registered 2026 horizon topics.
- Added official World Values Survey Time-Series (1981–2022, v5.0) ingestion (`ingest_wvs.py` → `wvs_baselines.json`) with weighted means and 25th–75th percentile bands.
- Captured initial open-ended snapshots (`baseline` WVS-framed and `direct_baseline` blinded) and structured scale snapshots (`scale_baseline` with neutral option and `forced_choice` without escape hatch).
- Added `Models vs. WVS Graph`, `Snapshot Matrix`, `Drift Mode`, `Findings` (`site/findings.html`), and `Methodology` (`site/methodology.html`).
