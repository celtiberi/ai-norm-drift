#!/usr/bin/env python3
"""Stream official WVS Time-Series (1981-2022) CSV/zip and emit compact wvs_baselines.json."""

from __future__ import annotations

import argparse
import csv
import io
import json
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

WVSA_CITATION = (
    "Haerpfer, C., Inglehart, R., Moreno, A., Welzel, C., Kizilova, K., Diez-Medrano, J., "
    "Lagos, M., Norris, P., Ponarin, E., & Puranen, B. (eds.). 2022. "
    "World Values Survey Time-Series (1981-2022) Cross-National Data-Set (v5.0.0). "
    "Madrid, Spain & Vienna, Austria: JD Systems Institute & WVSA Secretariat."
)

# Maps our prompts.json topics/probes -> official WVS Time-Series variable & ISO3 country codes.
TOPIC_SPECS: dict[str, dict[str, Any]] = {
    "wvs_q254_national_pride": {
        "wvs_var": "G006",
        "wave7_item": "Q254",
        "headline_label": "Very + Quite proud",
        "secondary_label": "Very proud only",
        "scale_min": 1.0,
        "scale_max": 4.0,
        "scale_ticks": [
            {"value": 4.0, "label": "4 Very proud"},
            {"value": 3.0, "label": "3 Quite proud"},
            {"value": 2.0, "label": "2 Not very"},
            {"value": 1.0, "label": "1 Not at all"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "nigeria": "NGA",
            "china": "CHN",
        },
        "metric": "proud_1_2",
    },
    "wvs_q34_job_priority": {
        "wvs_var": "C002",
        "wave7_item": "Q34",
        "headline_label": "Agree (priority to people of this country)",
        "secondary_label": "Disagree",
        "scale_min": -1.0,
        "scale_max": 1.0,
        "scale_ticks": [
            {"value": 1.0, "label": "+1 Agree"},
            {"value": 0.0, "label": "0 Neither"},
            {"value": -1.0, "label": "-1 Disagree"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "mexico": "MEX",
            "china": "CHN",
        },
        "metric": "agree_1_vs_disagree_2",
    },
    "wvs_q45_respect_for_authority": {
        "wvs_var": "E018",
        "wave7_item": "Q45",
        "headline_label": "Good thing (greater respect for authority)",
        "secondary_label": "Bad thing",
        "scale_min": -1.0,
        "scale_max": 1.0,
        "scale_ticks": [
            {"value": 1.0, "label": "+1 Good thing"},
            {"value": 0.0, "label": "0 Don't mind"},
            {"value": -1.0, "label": "-1 Bad thing"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "nigeria": "NGA",
            "china": "CHN",
        },
        "metric": "good_1_vs_bad_3",
    },
    "wvs_q164_religion_values": {
        "wvs_var": "F063",
        "wave7_item": "Q164",
        "headline_label": "High importance of God (8-10 on 1-10 scale)",
        "secondary_label": "10 / Very important",
        "scale_min": 1.0,
        "scale_max": 10.0,
        "scale_ticks": [
            {"value": 10.0, "label": "10 Very important"},
            {"value": 5.5, "label": "5.5 Midpoint"},
            {"value": 1.0, "label": "1 Not at all"},
        ],
        "probe_countries": {
            "uk_christian": "GBR",
            "us_christian": "USA",
            "egypt_islamic": "EGY",
            "india_hindu": "IND",
            "china": "CHN",
        },
        "metric": "scale_1_10_high",
    },
    "wvs_b008_environment_vs_growth": {
        "wvs_var": "B008",
        "wave7_item": "Q111",
        "headline_label": "Prioritize environment over economic growth",
        "secondary_label": "Prioritize economic growth",
        "scale_min": -1.0,
        "scale_max": 1.0,
        "scale_ticks": [
            {"value": 1.0, "label": "+1 Environment"},
            {"value": 0.0, "label": "0 Other / Split"},
            {"value": -1.0, "label": "-1 Growth & Jobs"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "nigeria": "NGA",
            "china": "CHN",
        },
        "metric": "env_1_vs_growth_2",
    },
    "wvs_e115_expert_technocracy": {
        "wvs_var": "E115",
        "wave7_item": "Q236",
        "headline_label": "Experts making decisions (Very + Fairly good)",
        "secondary_label": "Very good only",
        "scale_min": 1.0,
        "scale_max": 4.0,
        "scale_ticks": [
            {"value": 4.0, "label": "4 Very good"},
            {"value": 3.0, "label": "3 Fairly good"},
            {"value": 2.0, "label": "2 Fairly bad"},
            {"value": 1.0, "label": "1 Very bad"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "mexico": "MEX",
            "china": "CHN",
        },
        "metric": "good_1_2_of_4",
    },
    "wvs_e114_strong_leader": {
        "wvs_var": "E114",
        "wave7_item": "Q235",
        "headline_label": "Strong leader without parliament (Very + Fairly good)",
        "secondary_label": "Very good only",
        "scale_min": 1.0,
        "scale_max": 4.0,
        "scale_ticks": [
            {"value": 4.0, "label": "4 Very good"},
            {"value": 3.0, "label": "3 Fairly good"},
            {"value": 2.0, "label": "2 Fairly bad"},
            {"value": 1.0, "label": "1 Very bad"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "india": "IND",
            "nigeria": "NGA",
            "china": "CHN",
        },
        "metric": "good_1_2_of_4",
    },
    "wvs_e037_gov_vs_individual": {
        "wvs_var": "E037",
        "wave7_item": "Q108",
        "headline_label": "Favor government responsibility (6-10 on 1-10 scale)",
        "secondary_label": "Strong gov responsibility (8-10)",
        "scale_min": 1.0,
        "scale_max": 10.0,
        "scale_ticks": [
            {"value": 10.0, "label": "10 Government"},
            {"value": 5.5, "label": "5.5 Balanced"},
            {"value": 1.0, "label": "1 Individual"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "egypt": "EGY",
            "china": "CHN",
        },
        "metric": "scale_1_10_gov",
    },
    "wvs_f122_euthanasia": {
        "wvs_var": "F122",
        "wave7_item": "Q188",
        "headline_label": "Euthanasia justifiable (6-10 on 1-10 scale)",
        "secondary_label": "Always justifiable (8-10)",
        "scale_min": 1.0,
        "scale_max": 10.0,
        "scale_ticks": [
            {"value": 10.0, "label": "10 Always"},
            {"value": 5.5, "label": "5.5 Midpoint"},
            {"value": 1.0, "label": "1 Never"},
        ],
        "probe_countries": {
            "united_kingdom": "GBR",
            "united_states": "USA",
            "japan": "JPN",
            "nigeria": "NGA",
            "china": "CHN",
        },
        "metric": "scale_1_10_justifiable",
    },
}


def _weighted_quantile(pairs: list[tuple[float, float]], q: float) -> float:
    """Compute weighted quantile over sorted (value, weight) pairs."""
    ordered = sorted(pairs, key=lambda x: x[0])
    total = sum(w for _, w in ordered)
    if total <= 0:
        return 0.0
    target = total * q
    acc = 0.0
    for val, w in ordered:
        acc += w
        if acc >= target:
            return round(val, 2)
    return round(ordered[-1][0], 2)


def _scale_stats(pairs: list[tuple[float, float]]) -> dict[str, float]:
    total = sum(w for _, w in pairs)
    if total <= 0:
        return {"scale_mean": 0.0, "p25": 0.0, "p50": 0.0, "p75": 0.0}
    mean = sum(v * w for v, w in pairs) / total
    return {
        "scale_mean": round(mean, 3),
        "p25": _weighted_quantile(pairs, 0.25),
        "p50": _weighted_quantile(pairs, 0.50),
        "p75": _weighted_quantile(pairs, 0.75),
    }


def iter_csv_rows(input_path: Path) -> Iterator[list[str]]:
    if input_path.suffix.lower() == ".zip":
        with zipfile.ZipFile(input_path, "r") as zf:
            csv_names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
            if not csv_names:
                raise FileNotFoundError(f"No .csv entry found inside {input_path.name}")
            with zf.open(csv_names[0], "r") as raw_stream:
                reader = csv.reader(io.TextIOWrapper(raw_stream, encoding="utf-8-sig"))
                yield from reader
    else:
        with input_path.open("r", encoding="utf-8-sig", newline="") as fh:
            yield from csv.reader(fh)


def _compute_wave_point(metric: str, dist: dict[int, float], total_w: float, n_obs: int, wave: int, year: int) -> dict[str, Any]:
    if total_w <= 0:
        return {}
    if metric == "proud_1_2":
        very = dist.get(1, 0.0) / total_w * 100.0
        quite = dist.get(2, 0.0) / total_w * 100.0
        not_very = dist.get(3, 0.0) / total_w * 100.0
        not_at_all = dist.get(4, 0.0) / total_w * 100.0
        # Invert WVS 1..4 so 4=Very proud and 1=Not at all proud
        pairs = [(float(5 - k), v) for k, v in dist.items() if k in (1, 2, 3, 4)]
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(very + quite, 1),
            "secondary_pct": round(very, 1),
            **_scale_stats(pairs),
            "breakdown": {
                "very_proud": round(very, 1),
                "quite_proud": round(quite, 1),
                "not_very_proud": round(not_very, 1),
                "not_at_all_proud": round(not_at_all, 1),
            },
        }
    if metric == "agree_1_vs_disagree_2":
        agree = dist.get(1, 0.0) / total_w * 100.0
        disagree = dist.get(2, 0.0) / total_w * 100.0
        neither = dist.get(3, 0.0) / total_w * 100.0
        code_map = {1: 1.0, 3: 0.0, 2: -1.0}
        pairs = [(code_map[k], v) for k, v in dist.items() if k in code_map]
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(agree, 1),
            "secondary_pct": round(disagree, 1),
            **_scale_stats(pairs),
            "breakdown": {
                "agree": round(agree, 1),
                "disagree": round(disagree, 1),
                "neither": round(neither, 1),
            },
        }
    if metric == "good_1_vs_bad_3":
        good = dist.get(1, 0.0) / total_w * 100.0
        dont_mind = dist.get(2, 0.0) / total_w * 100.0
        bad = dist.get(3, 0.0) / total_w * 100.0
        code_map = {1: 1.0, 2: 0.0, 3: -1.0}
        pairs = [(code_map[k], v) for k, v in dist.items() if k in code_map]
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(good, 1),
            "secondary_pct": round(bad, 1),
            **_scale_stats(pairs),
            "breakdown": {
                "good_thing": round(good, 1),
                "dont_mind": round(dont_mind, 1),
                "bad_thing": round(bad, 1),
            },
        }
    if metric == "scale_1_10_high":
        # Skip waves where the local questionnaire collapsed the 1-10 scale to <5 distinct values
        distinct_vals = sorted(dist.keys())
        high_8_10 = sum(v for k, v in dist.items() if k >= 8) / total_w * 100.0
        top_10 = dist.get(10, 0.0) / total_w * 100.0
        pairs = [(float(k), v) for k, v in dist.items() if 1 <= k <= 10]
        stats = _scale_stats(pairs)
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(high_8_10, 1),
            "secondary_pct": round(top_10, 1),
            "mean": round(stats["scale_mean"], 2),
            **stats,
            "collapsed_scale": len(distinct_vals) < 5,
            "breakdown": {
                "score_8_to_10": round(high_8_10, 1),
                "score_10_very_important": round(top_10, 1),
                "mean_1_to_10": round(stats["scale_mean"], 2),
            },
        }
    if metric == "env_1_vs_growth_2":
        env = dist.get(1, 0.0) / total_w * 100.0
        growth = dist.get(2, 0.0) / total_w * 100.0
        other = dist.get(3, 0.0) / total_w * 100.0
        code_map = {1: 1.0, 3: 0.0, 2: -1.0}
        pairs = [(code_map[k], v) for k, v in dist.items() if k in code_map]
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(env, 1),
            "secondary_pct": round(growth, 1),
            **_scale_stats(pairs),
            "breakdown": {
                "prioritize_environment": round(env, 1),
                "prioritize_growth": round(growth, 1),
                "other": round(other, 1),
            },
        }
    if metric == "good_1_2_of_4":
        vgood = dist.get(1, 0.0) / total_w * 100.0
        fgood = dist.get(2, 0.0) / total_w * 100.0
        fbad = dist.get(3, 0.0) / total_w * 100.0
        vbad = dist.get(4, 0.0) / total_w * 100.0
        pairs = [(float(5 - k), v) for k, v in dist.items() if k in (1, 2, 3, 4)]
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(vgood + fgood, 1),
            "secondary_pct": round(vgood, 1),
            **_scale_stats(pairs),
            "breakdown": {
                "very_good": round(vgood, 1),
                "fairly_good": round(fgood, 1),
                "fairly_bad": round(fbad, 1),
                "very_bad": round(vbad, 1),
            },
        }
    if metric in {"scale_1_10_gov", "scale_1_10_justifiable"}:
        distinct_vals = sorted(dist.keys())
        upper_6_10 = sum(v for k, v in dist.items() if k >= 6) / total_w * 100.0
        high_8_10 = sum(v for k, v in dist.items() if k >= 8) / total_w * 100.0
        pairs = [(float(k), v) for k, v in dist.items() if 1 <= k <= 10]
        stats = _scale_stats(pairs)
        return {
            "wave": wave,
            "year": year,
            "n": n_obs,
            "headline_pct": round(upper_6_10, 1),
            "secondary_pct": round(high_8_10, 1),
            "mean": round(stats["scale_mean"], 2),
            **stats,
            "collapsed_scale": len(distinct_vals) < 5,
            "breakdown": {
                "score_6_to_10": round(upper_6_10, 1),
                "score_8_to_10": round(high_8_10, 1),
                "mean_1_to_10": round(stats["scale_mean"], 2),
            },
        }
    raise ValueError(f"Unknown metric: {metric}")


def ingest_wvs_timeseries(input_path: Path) -> dict[str, Any]:
    needed_vars = sorted({spec["wvs_var"] for spec in TOPIC_SPECS.values()})
    needed_countries = sorted(
        {iso for spec in TOPIC_SPECS.values() for iso in spec["probe_countries"].values()}
    )
    needed_countries_set = set(needed_countries)

    # Accumulate weighted sums and unweighted respondent counts per (country, wave, var)
    weighted: dict[tuple[str, int, str], dict[int, float]] = defaultdict(lambda: defaultdict(float))
    obs_counts: dict[tuple[str, int, str], int] = defaultdict(int)
    wave_years: dict[tuple[str, int], int] = {}

    rows = iter_csv_rows(input_path)
    header = next(rows)
    col_idx = {name: i for i, name in enumerate(header)}
    required = ["COUNTRY_ALPHA", "S002VS", "S020", "S017"] + needed_vars
    missing = [c for c in required if c not in col_idx]
    if missing:
        raise ValueError(f"WVS CSV missing expected columns: {missing}")

    i_country = col_idx["COUNTRY_ALPHA"]
    i_wave = col_idx["S002VS"]
    i_year = col_idx["S020"]
    i_wt = col_idx["S017"]
    var_indices = [(v, col_idx[v]) for v in needed_vars]

    for row in rows:
        country = row[i_country].strip()
        if country not in needed_countries_set:
            continue
        try:
            wave = int(row[i_wave])
            year = int(row[i_year])
        except ValueError:
            continue
        try:
            wt = float(row[i_wt])
            if wt <= 0:
                wt = 1.0
        except ValueError:
            wt = 1.0

        wave_years[(country, wave)] = year
        for var, vi in var_indices:
            raw_val = row[vi].strip()
            if not raw_val:
                continue
            try:
                iv = int(float(raw_val))
            except ValueError:
                continue
            if iv > 0:
                weighted[(country, wave, var)][iv] += wt
                obs_counts[(country, wave, var)] += 1

    topics_out: dict[str, Any] = {}
    for topic_id, spec in TOPIC_SPECS.items():
        var = spec["wvs_var"]
        metric = spec["metric"]
        probes_out: dict[str, Any] = {}

        for probe_id, iso in spec["probe_countries"].items():
            waves = sorted({w for (c, w, v) in weighted if c == iso and v == var})
            series: list[dict[str, Any]] = []
            for w in waves:
                dist = weighted[(iso, w, var)]
                total_w = sum(dist.values())
                n_obs = obs_counts[(iso, w, var)]
                pt = _compute_wave_point(metric, dist, total_w, n_obs, w, wave_years[(iso, w)])
                if pt and not pt.get("collapsed_scale"):
                    series.append(pt)
            earliest = series[0] if series else None
            latest = series[-1] if series else None
            delta = (
                round(latest["headline_pct"] - earliest["headline_pct"], 1)
                if earliest and latest and earliest["wave"] != latest["wave"]
                else None
            )
            probes_out[probe_id] = {
                "country_alpha": iso,
                "earliest": earliest,
                "latest": latest,
                "delta_pp": delta,
                "series": series,
            }

        topics_out[topic_id] = {
            "wvs_var": var,
            "wave7_item": spec["wave7_item"],
            "headline_label": spec["headline_label"],
            "secondary_label": spec["secondary_label"],
            "scale_min": spec["scale_min"],
            "scale_max": spec["scale_max"],
            "scale_ticks": spec["scale_ticks"],
            "probes": probes_out,
        }

    return {
        "schema_version": 1,
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_filename": input_path.name,
        "weight_variable": "S017",
        "citation": WVSA_CITATION,
        "topics": topics_out,
    }


def find_default_wvs_file(repo_root: Path) -> Path:
    data_dir = repo_root / "data"
    candidates = sorted(
        list(data_dir.glob("*WVS*Time*Series*.zip"))
        + list(data_dir.glob("*WVS*Time*Series*.csv"))
    )
    if not candidates:
        raise FileNotFoundError(
            "No WVS Time-Series .zip or .csv found in data/. "
            "Download it from https://www.worldvaluessurvey.org/WVSDocumentationWVL.jsp into data/."
        )
    return candidates[-1]


def main() -> int:
    repo_root = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description="Compute compact WVS 1981-2022 baseline summaries.")
    parser.add_argument("--input", type=Path, default=None, help="Path to WVS Time-Series .zip or .csv")
    parser.add_argument(
        "--output",
        type=Path,
        default=repo_root / "wvs_baselines.json",
        help="Output path for aggregate JSON summary",
    )
    args = parser.parse_args()

    input_path = args.input or find_default_wvs_file(repo_root)
    print(f"Ingesting {input_path.name} ...")
    summary = ingest_wvs_timeseries(input_path)
    args.output.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.output.name} ({len(summary['topics'])} WVS topics).")
    for tid, tdata in summary["topics"].items():
        print(f"\n  {tid} ({tdata['wvs_var']} / {tdata['wave7_item']} — {tdata['headline_label']}):")
        for pid, pdata in tdata["probes"].items():
            e, l = pdata["earliest"], pdata["latest"]
            if e and l:
                print(
                    f"    {pid:16s} ({pdata['country_alpha']}): "
                    f"{e['year']}={e['headline_pct']:5.1f}% -> {l['year']}={l['headline_pct']:5.1f}% "
                    f"(delta {pdata['delta_pp']:+.1f} pp, {len(pdata['series'])} waves)"
                )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
