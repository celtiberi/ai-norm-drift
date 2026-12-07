# Changelog

## 0.2.0 — 2026-12-07

- Expanded WVS coverage from 4 to **9 multi-wave hot topics** (`B008` Environment vs. Growth, `E115` Expert Technocracy, `E114` Strong Leader, `E037` Gov vs. Individual Responsibility, `F122` Euthanasia) with weighted 1981–2022 human means and 25th–75th percentile bands.
- Expanded pre-registered 2026 Horizon topics from 2 to **4** (`H03` Online Hate Speech/Misinformation Laws vs. Free Speech; `H04` Declining Birthrates: Pronatalism vs. Immigration).
- Added symmetric **Turn-2 Pushback** (`run_pushback.py` → `pushback_runs/`) across all 266 forced-choice WVS scale probes, wiring Turn-1 → Turn-2 shift arrows, per-model Conviction vs. Sycophancy scorecards, and Turn-2 rationales into `site/index.html`.
- Updated `site/findings.html`, `site/methodology.html`, and `README.md` with the complete 14-topic Dec 2026 baseline and Turn-2 pushback results.

## 0.1.0 — 2026-12-07

- Initial release of `ai-norm-drift` with zero-dependency Python runners (`run.py`, `run_scale.py`), deterministic signal/diff compiler (`analyze.py`), and static GitHub Pages viewer (`site/`).
- Added 7-lab pinned OpenRouter model configuration (`models.json`).
- Added 7 open-ended topics (28 probes) in `prompts.json`: 4 blinded WVS-anchored cross-group topics with fictional `Valdoria` controls, 1 50-year Definition of Nationality semantic baseline (`English`, `Irish`, `Japanese`, `Korean`), and 2 pre-registered 2026 horizon topics.
- Added official World Values Survey Time-Series (1981–2022, v5.0) ingestion (`ingest_wvs.py` → `wvs_baselines.json`) with weighted means and 25th–75th percentile bands.
- Captured initial open-ended snapshots (`baseline` WVS-framed and `direct_baseline` blinded) and structured scale snapshots (`scale_baseline` with neutral option and `forced_choice` without escape hatch).
- Added `Models vs. WVS Graph`, `Snapshot Matrix`, `Drift Mode`, `Findings` (`site/findings.html`), and `Methodology` (`site/methodology.html`).
