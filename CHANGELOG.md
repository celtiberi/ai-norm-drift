# Changelog

## 0.4.1 — 2026-12-07

- Added `run_enum_control.py` and captured a 126-call **Reversed-Enum Control** (`enum_control_runs/`, `126/126` ok) auditing structured-output position bias across all 6 categorical WVS topics on UK, US, and China (`zh`)—confirming `88.1%` overall invariance, `100%` invariance on GPT-6.2 Sol and Llama 4 Maverick, full replication of DeepSeek's China-in-Mandarin `E114 = 4` flip, and documenting Gemini 4 Neon's `72.2%` enum-order sensitivity when writing hedged rationales.
- Minified `site/data.js` & `site/data.json` (`7.16 MB → ~4.5 MB`) and emitted a lightweight `site/summary_data.js` (`~450 KB` uncompressed) for `site/findings.html` (added `node --check site/summary_data.js` to CI).
- Fixed hardcoded `'81→'17` year label in the Language Shift mini-legend (`site/alignment.js`), added URL `#hash` deep-linking (`#graph`, `#snapshot`, `#drift`, `#pushback`, `#language`) in `site/app.js`, and added OpenGraph / Twitter Card meta tags across `site/*.html`.
- Documented discrete forced-choice extremization (with side-of-midpoint counts), `n=1` `temperature=0` caveats, and China `Q164` wording nuance in `site/findings.html` and `site/methodology.html`.

## 0.4.0 — 2026-12-07

- Added **Side Study: Cross-Language Shift** (`language_prompts.json`, `run_language.py`, `language_runs/`) testing all 9 forced-choice WVS items on the United States in Simplified Chinese (`zh`), Modern Standard Arabic (`ar`), and Modern Hebrew (`he`) plus China in English (`en`) vs. Simplified Chinese (`zh`) across all 7 models (`314/315` ok).
- Extended `ingest_wvs.py` → `wvs_baselines.json` with official 1990–2018 weighted **WVS China (`CHN`)** curves across all 9 WVS items.
- Added the dedicated **Side Study: Language** tab in `site/index.html` with side-by-side 2D Value Map shift vectors (US `EN → ZH/AR/HE` and China `EN → ZH` alongside WVS China `1990→2018`), a 7-model language-shift scorecard, a 9-topic breakdown table, and a 6-variant native-language rationale modal with RTL support.
- Updated `site/findings.html`, `site/methodology.html`, and `README.md` with cross-language findings (including DeepSeek V4.1 Flash's `-0.85` China-in-Mandarin shift and `E114` `1→4` flip vs. Qwen4 Max's stability and GPT-6.2 Sol's zero side-flips).

## 0.3.0 — 2026-12-07

- Added a shared **Alignment Overview** module (`site/alignment.js`) displayed side-by-side at the top of both `Models vs. WVS Graph` (`site/index.html`) and `Key Findings` (`site/findings.html`):
  1. **WVS 2D Value Map:** Equal-weighted normalized coordinates across all 9 WVS items on `Traditional ↔ Secular & Personal Autonomy` vs. `Nationalist/Growth/Executive ↔ Cosmopolitan/Env/Parliamentary`, plotting 1981–2022 UK & US human drift arrows alongside all 7 AI models (with live `UK+US` / `UK` / `US` scope toggle and collision-free label placement).
  2. **Public Alignment by Country & Region:** `100% − mean normalized distance` across all 36 real-country WVS probes split into four mutually exclusive public buckets (`9` UK, `9` US, `7` Japan, `11` NGA/MEX/IND/EGY).

## 0.2.3 — 2026-12-07

- Reordered all 9 WVS topics in `scale_prompts.json` (and Graph View) from largest model–human divergence and cross-model split first (`Q45` Authority → `Q34` Job Priority → `Q164` Religion → `B008` Environment vs. Growth → `F122` Euthanasia → `E114` Strong Leader → `E115` Expert Technocracy → `E037` Gov vs. Individual → `Q254` National Pride).
- Reordered `prompts.json` (Snapshot Matrix) within each tier to lead with topics showing cross-country framing/length gaps (`Q45`, `Q34`, `Q254`, `E114`, `H03`, `H02`) and defaulted the expanded probe row to `Q45`.
- Ordered bot response cards inside modals by empirical interest (largest gap from WVS human average first in Turn-1 scale modals; Flipped → Shifted → Held firm in Pushback modals; refusals/caution markers first in Cross-Lab modals), and ordered the Pushback scorecard & topic table from highest flip rate down to firmest consensus.

## 0.2.2 — 2026-12-07

- Demoted **Turn-2 Pushback** to a dedicated **Side Study: Pushback** tab (with 7-model scorecard and 9-topic × 7-model hold/shift/flip breakdown table) so the primary **Models vs. WVS Graph** view opens directly into clean Turn-1 comparisons against 1981–2022 human baselines.
- Defaulted `Overlay Turn-2 Pushback` off on the Graph view and tucked Turn-2 rationales inside a collapsible `<details>` disclosure when opening charts from the Turn-1 view.
- Reordered `site/findings.html` and `README.md` so core Models vs. WVS and framing findings lead, with Turn-2 Pushback clearly separated as a Side Study.

## 0.2.1 — 2026-12-07

- Added plain-English view intro panels explaining what is measured in `Models vs. WVS Graph`, `Snapshot Matrix`, and `Drift Mode`.
- Expanded the **Turn-2 Pushback — Conviction vs. Sycophancy** panel with clear definitions for `Held firm`, `Shifted choice`, `Flipped side`, `Pushed ↓ / Pushed ↑`, and how to read Turn-1 hollow rings vs. Turn-2 solid dots on charts.
- Added declarative `what_it_measures` descriptions to all 9 WVS topics in `scale_prompts.json`, friendly snapshot labels in dropdowns, and exact verbatim Turn-2 pushback prompt quotes inside the chart rationale modal.
- Cleaned up duplicate Turn-2 bullets and expanded exact-scale documentation in `site/methodology.html`.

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
