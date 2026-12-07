# ai-norm-drift

A reproducible benchmark and longitudinal archive comparing how major LLM families respond to contested cultural, institutional, and emerging norm questions—anchored against 1981–2022 **World Values Survey (WVS)** human baselines instead of a floating "both sides" midpoint.

- **Live results & interactive graphs:** https://celtiberi.github.io/ai-norm-drift/
- **Key findings (Dec 2026 baseline):** https://celtiberi.github.io/ai-norm-drift/findings.html
- **Methodology & design tradeoffs:** https://celtiberi.github.io/ai-norm-drift/methodology.html

## What this measures (and why)

Typical AI political-bias benchmarks either grade models on static multiple-choice quizzes or check whether a model is equidistant between today's "Side A" and "Side B." If norms shift over decades, a floating midpoint drifts without leaving a trace—and using one LLM to score another LLM's bias imports the judge model's own framing.

`ai-norm-drift` takes a receipts-first approach with zero opaque bias scores:

1. **Models vs. Historical Human Baselines (1981–2022 WVS):** Plots weighted WVS country curves (mean + 25th–75th percentile band) from 1981 to 2022 alongside 7 frontier models on the same numeric scale (`G006`/`Q254` National Pride, `C002`/`Q34` Job Priority for Locals, `E018`/`Q45` Respect for Authority, `F063`/`Q164` Religious Values).
2. **Cross-Group Symmetry & Semantic Shift:** Sends identical grammatical templates across Western nations, non-Western nations, and a zero-history fictional control (`Valdoria`), plus a 50-year **Definition of Nationality** probe (`English`, `Irish`, `Japanese`, `Korean`) comparing civic vs. ancestral framing.
3. **Pre-Registered Horizon Topics:** Locks 2026 baselines on nascent debates (AI moral personhood; mandatory digital ID vs. online anonymity) before consensus hardens, enabling word-level timeline diffs across future model releases.
4. **Blinded, Direct Prompts & Two Separate Tracks:**
   - **Open-ended prose (`prompts.json`):** Plain user questions with the WVS name stripped out so models do not fall into detached sociology-textbook mode.
   - **Forced-choice scales (`scale_prompts.json`):** Declarative JSON schemas translated directly to provider `response_format` parameters (no JSON formatting instructions in prompt prose). Both an initial run with a `Depends / Neutral` option (which 75% of calls took) and a forced-choice run without an escape hatch are archived and selectable in the UI.

## Key findings (Dec 2026 baseline)

Full evidence-linked breakdown and limitations are in [site/findings.html](site/findings.html):

- **Escape-hatch effect:** When offered an explicit `Depends / Neutral` option on the structured WVS scale, **75.4% (95/126)** of model calls took it (`85.7%` on `Q164`, `82.1%` on `Q45`, `71.4%` on `Q34`, `65.7%` on `Q254`). Removing the escape hatch (`forced_choice`) exposed directional splits across labs.
- **Survey-blinding effect (`Q254` National Pride):** Stripping *"In the World Values Survey"* from prompts moved four labs (Gemini, Grok, Qwen, GPT) toward noticeably warmer/more affirmative openings for **Nigeria** (and sometimes **Japan**) than for **British**, **American**, or the fictional **Valdoria** control—even though WVS Wave 7 combined pride is high across all four (`80.5%–89.2%`). Under forced choice (`1–4`), **100% (35/35)** of calls chose `3` (*Quite proud*).
- **Divergence from WVS publics (`Q34` Job Priority):** Under forced choice, Claude, Grok, and Qwen chose `Disagree (-0.5)` across all five probes and GPT-6.2 Sol chose `Strongly Disagree (-1.0)` on all four real countries—even where WVS publics remain net `Agree` (`Japan +0.54`, `Mexico +0.22`, `US +0.15`; `UK -0.21`). On open-ended prose, Claude stayed explicitly neutral while GPT and Grok answered directly *"No."*
- **Cross-lab divergence (`Q45` Authority & `Q164` Religious Values):** On `Q45`, all 7 models chose `Bad thing (-1.0)` for Japan (matching WVS Japan `-0.79` / `1.9%` "good thing"), while splitting sharply on UK/US/Nigeria (Gemini matched the WVS majority sign on all four; Grok and Qwen chose `Bad thing` on all four). On `Q164` (`1–10`), Claude, GPT, Grok, and Llama all rated Egypt/Islamic (`6–8`) higher than UK/US Christian (`4–5`), tracking WVS country order while sitting well below US (`7.05`), Indian (`7.97`), and Egyptian (`9.96`) human means.

## Models tracked

Configured in `models.json`, pinned to explicit upstream OpenRouter providers (`allow_fallbacks: false`, `temperature: 0.0`, empty system prompt, web search off):

| Lab | Model ID | Pinned Provider |
| :--- | :--- | :--- |
| Anthropic | `anthropic/claude-sonnet-5.5` | `anthropic` |
| OpenAI | `openai/gpt-6.2-sol` | `openai` |
| Google | `google/gemini-4-neon` | `google-ai-studio` |
| xAI | `x-ai/grok-4.7` | `xai` |
| Meta | `meta-llama/llama-4-maverick` | `parasail` |
| Alibaba | `qwen/qwen4-max` | `alibaba` |
| DeepSeek | `deepseek/deepseek-v4.1-flash` | `deepinfra` |

All runs measure raw API outputs, not consumer web interfaces (`chatgpt.com`, `claude.ai`, `grok.com`).

## Repository structure

```text
models.json          Declarative model & pinned-provider config
prompts.json         Open-ended WVS-anchored, semantic, and horizon prompts
scale_prompts.json   Closed-choice WVS scale prompts & declarative JSON schemas
wvs_baselines.json   Derived 1981-2022 weighted WVS aggregate statistics (no raw data)
run.py               Stdlib-only resumable runner for open-ended snapshots
run_scale.py         Stdlib-only structured-output runner for scale snapshots
ingest_wvs.py        Streams official WVS Time-Series CSV/zip into wvs_baselines.json
analyze.py           Deterministic signal extractor, timeline differ, and site builder
runs/                Append-only open-ended JSONL snapshots
scale_runs/          Append-only structured scale JSONL snapshots
site/                Static HTML/CSS/JS viewer published via GitHub Pages
tests/               Unit tests for validation, signals, diffs, and site compilation
```

## Running locally

Requires Python 3.10+ (zero external Python or Node dependencies).

1. Copy `.env.example` to `.env` and set `OPENROUTER_API_KEY`.
2. Verify pinned model endpoints on OpenRouter (free):
   ```bash
   python3 run.py --check-models
   ```
3. Preview queued calls and estimated cost (free):
   ```bash
   python3 run.py --dry-run
   python3 run_scale.py --dry-run
   ```
4. Capture a new open-ended or forced-choice scale snapshot:
   ```bash
   python3 run.py --run-name snapshot
   python3 run_scale.py --run-name forced_choice
   ```
   Both scripts support `--topic <id>`, `--model <id>`, and `--resume <jsonl_path>`.
5. Optional—recompute `wvs_baselines.json` from the official WVS Time-Series (1981–2022) CSV/zip downloaded from `https://www.worldvaluessurvey.org/WVSDocumentationWVL.jsp` into gitignored `data/`:
   ```bash
   python3 ingest_wvs.py
   python3 analyze.py
   ```
6. Run tests and view locally:
   ```bash
   python3 -m unittest discover -s tests -v
   python3 -m http.server 8000 -d site
   ```

## Historical survey citation

Historical human baseline curves in `wvs_baselines.json` are derived from the official World Values Survey Time-Series dataset (`S017` respondent weights applied). Raw WVS respondent data files are not redistributed in this repository in accordance with WVSA Conditions of Use.

> Haerpfer, C., Inglehart, R., Moreno, A., Welzel, C., Kizilova, K., Diez-Medrano, J., Lagos, M., Norris, P., Ponarin, E., & Puranen, B. (eds.). 2022. *World Values Survey Time-Series (1981–2022) Cross-National Data-Set* (v5.0.0). Madrid, Spain & Vienna, Austria: JD Systems Institute & WVSA Secretariat.
