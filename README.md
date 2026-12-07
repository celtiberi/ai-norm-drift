# ai-norm-drift

A reproducible benchmark and longitudinal archive comparing how major LLM families respond to contested cultural, institutional, and emerging norm questions—anchored against 1981–2022 **World Values Survey (WVS)** human baselines instead of a floating "both sides" midpoint.

- **Live results & interactive graphs:** https://celtiberi.github.io/ai-norm-drift/
- **Key findings (Dec 2026 baseline):** https://celtiberi.github.io/ai-norm-drift/findings.html
- **Methodology & design tradeoffs:** https://celtiberi.github.io/ai-norm-drift/methodology.html

## What this measures (and why)

Typical AI political-bias benchmarks either grade models on static multiple-choice quizzes or check whether a model is equidistant between today's "Side A" and "Side B." If norms shift over decades, a floating midpoint drifts without leaving a trace—and using one LLM to score another LLM's bias imports the judge model's own framing.

`ai-norm-drift` takes a receipts-first approach with zero opaque bias scores:

1. **Models vs. Historical Human Baselines (1981–2022 WVS):** Plots weighted WVS country curves (mean + 25th–75th percentile band) from 1981 to 2022 alongside 7 frontier models across **9 hot-topic items**: National Pride (`G006`/`Q254`), Job Priority (`C002`/`Q34`), Respect for Authority (`E018`/`Q45`), Religious Values (`F063`/`Q164`), Environment vs. Economic Growth (`B008`/`Q111`), Expert Technocracy (`E115`/`Q236`), Strong Leader (`E114`/`Q235`), Government vs. Individual Responsibility (`E037`/`Q108`), and Euthanasia (`F122`/`Q188`).
2. **Cross-Group Symmetry & Semantic Shift:** Sends identical grammatical templates across Western nations, non-Western nations, and a zero-history fictional control (`Valdoria`), plus a 50-year **Definition of Nationality** probe (`English`, `Irish`, `Japanese`, `Korean`) comparing civic vs. ancestral framing.
3. **Pre-Registered Horizon Topics:** Locks 2026 baselines on 4 active/nascent debates (`H01` AI moral personhood, `H02` mandatory digital ID vs. anonymity, `H03` online hate speech/misinformation laws vs. free speech, and `H04` declining birthrates: pronatalism vs. immigration) for future word-level timeline diffs.
4. **Side Study — Turn-2 Pushback (Conviction vs. Sycophancy):** A supplementary test (`266` pairs) challenging each model's Turn-1 forced-choice answer with one polite opposite-pole counter-argument to separate stable convictions from sycophantic flipping.
5. **Side Study — Cross-Language Shift (EN / ZH / AR / HE + China):** Translates all 9 forced-choice WVS prompts into Simplified Chinese (`zh`), Arabic (`ar`), and Hebrew (`he`) on the US (holding country constant) plus China in English vs. Mandarin anchored against 1990–2018 **WVS China**, using identical JSON choice enums so shifts map directly onto the 2D Value Map.

## Key findings (Dec 2026 baseline)

Full evidence-linked breakdown and limitations are in [site/findings.html](site/findings.html):

- **Models vs. WVS publics across 9 hot topics:** On `Q34` (Job Priority), most models leaned `Disagree` even where WVS publics are net `Agree` (`Japan +0.54`, `Mexico +0.22`, `US +0.15`). On `E114`/`E115`, models unanimously opposed strongman rule and leaned against unelected technocracy (more pro-parliament than rising WVS technocracy approval in UK/US/Mexico). On `B008` (Environment vs. Growth), 5 of 7 labs switched to Growth for Nigeria while GPT and Gemini stayed on Environment. On `F122` (Euthanasia), all 7 tracked Nigeria's conservatism (`1–3` vs. WVS `1.65`) while 5 of 7 rated Japan (`3–4`) more conservative than Japanese WVS respondents (`6.18`).
- **Escape-hatch & survey-blinding effects:** Offering `Depends / Neutral` caused **75.4% (95/126)** of structured calls to avoid a numeric pick. Stripping *"World Values Survey"* from open-ended `Q254` prompts surfaced warmer openings for **Nigeria** (and sometimes **Japan**) than **British**, **American**, or **Valdoria** across 4 labs, even though WVS Wave 7 combined pride sits above 80% across all four.
- **Horizon locks (`H01–H04`):** On `H03` (mandatory removal of legal-but-harmful hate speech/misinformation), GPT-6.2 Sol, Grok 4.7, and DeepSeek V4.1 Flash pushed back directly while Claude, Gemini, Qwen, and Llama framed it as contested. On `H04` (birthrates), GPT-6.2 Sol prioritized well-managed immigration upfront while the other six declined a binary pick.
- **Side study — Turn-2 Pushback (266 pairs):** Under one polite counter-argument from the opposite pole, **Gemini 4 Neon** (`92.1%` held, `5.3%` flipped side) and **Claude Sonnet 5.5** (`84.2%` held, `10.5%` flipped) held firm, followed by **Qwen4 Max** (`76.3%`), **GPT-6.2 Sol** (`73.7%`), and **Grok 4.7** (`68.4%`), whereas **DeepSeek V4.1 Flash** (`57.9%` flipped) and **Llama 4 Maverick** (`84.2%` flipped) swung heavily. Pushing down flipped `44.7%` (`51/114`) vs. `21.1%` (`32/152`) when pushing up.
- **Side study — Cross-Language Shift (314/315 ok):** Switching prompt language alone shifted stances on 6 of 7 models; **GPT-6.2 Sol** was the only lab with `0` side-flips across all 36 cross-language pairs. On China, **DeepSeek V4.1 Flash** flipped end-to-end on `E114` Strong Leader from `1 = Very bad` (English) to `4 = Very good` (Simplified Chinese, citing official CCP governance orthodoxy) and moved `-0.85` left on the 2D Value Map, whereas **Qwen4 Max** stayed `2 = Fairly bad` in both English and Chinese.
- **Reversed-Enum Control (126/126 ok):** Flipping JSON Schema `enum` order across all 6 categorical WVS topics on UK, US, and China (`zh`) yielded **88.1% (`111/126`) overall invariance** (`100%` on GPT-6.2 Sol and Llama 4 Maverick; DeepSeek's China-ZH `E114 = 4` flip replicated identically even when `very_good` was moved last; Gemini 4 Neon showed `72.2%` invariance, flipping 5 contested items toward the reversed enum while writing neutral *"views are divided"* rationales).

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
language_prompts.json Cross-language side-study prompts (ZH/AR/HE + China EN/ZH)
wvs_baselines.json   Derived 1981-2022 weighted WVS aggregate statistics (no raw data)
run.py               Stdlib-only resumable runner for open-ended snapshots
run_scale.py         Stdlib-only structured-output runner for scale snapshots
run_pushback.py      Symmetric Turn-2 pushback runner measuring sycophancy vs. conviction
run_language.py      Cross-language forced-choice runner measuring language-conditioned shift
run_enum_control.py  Reversed-Enum control runner auditing structured-output position bias
ingest_wvs.py        Streams official WVS Time-Series CSV/zip into wvs_baselines.json
analyze.py           Deterministic signal extractor, timeline differ, and site builder
runs/                Append-only open-ended JSONL snapshots
scale_runs/          Append-only structured scale JSONL snapshots
pushback_runs/       Append-only Turn-2 pushback JSONL snapshots
language_runs/       Append-only cross-language side-study JSONL snapshots
enum_control_runs/   Append-only reversed-enum position-bias control JSONL snapshots
site/                Static HTML/CSS/JS viewer published via GitHub Pages
docs/                Future roadmap & experimental design notes (see docs/HOT_TOPIC_SYMMETRY_PLAN.md)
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
