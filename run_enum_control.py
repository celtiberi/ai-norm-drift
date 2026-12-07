#!/usr/bin/env python3
"""Reversed-Enum Control runner: flips JSON Schema enum order to test structured-output position bias."""

from __future__ import annotations

import argparse
import concurrent.futures
import copy
import json
import os
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from analyze import load_json, load_run_jsonl
from run import load_dotenv
from run_scale import call_openrouter_structured

# Categorical WVS topics (non-integer enums) where enum[0] defaulting can occur
CATEGORICAL_TOPIC_IDS = [
    "wvs_q45_respect_for_authority",
    "wvs_q34_job_priority",
    "wvs_b008_environment_vs_growth",
    "wvs_e114_strong_leader",
    "wvs_e115_expert_technocracy",
    "wvs_q254_national_pride",
]

TARGET_PROBES = [
    ("scale", "united_kingdom", "en"),
    ("scale", "united_states", "en"),
    ("language", "china_zh", "zh"),
]


def reverse_enum_schema(output_schema: dict[str, Any]) -> dict[str, Any]:
    rev = copy.deepcopy(output_schema)
    rev["name"] = f"{rev['name']}_rev_enum"
    enum_vals = rev["schema"]["properties"]["choice"]["enum"]
    rev["schema"]["properties"]["choice"]["enum"] = list(reversed(enum_vals))
    return rev


def main() -> int:
    repo_root = Path(__file__).resolve().parent
    load_dotenv(repo_root / ".env")

    parser = argparse.ArgumentParser(description="Run Reversed-Enum Control check across categorical WVS probes.")
    parser.add_argument("--dry-run", action="store_true", help="Print queued calls without API requests.")
    parser.add_argument("--resume", type=Path, default=None, help="Resume existing control JSONL.")
    parser.add_argument("--concurrency", type=int, default=10, help="Max concurrent requests.")
    parser.add_argument("--max-tokens", type=int, default=2048, help="Max tokens per call.")
    args = parser.parse_args()

    models_cfg = load_json(repo_root / "models.json")
    scale_cfg = load_json(repo_root / "scale_prompts.json")
    lang_cfg = load_json(repo_root / "language_prompts.json")

    scale_by_id = {t["id"]: t for t in scale_cfg["topics"]}
    lang_by_id = {t["id"]: t for t in lang_cfg["topics"]}
    models = models_cfg["models"]
    defaults = models_cfg.get("defaults") or {}

    completed_keys: set[tuple[str, str, str]] = set()
    if args.resume:
        run_path = args.resume if args.resume.is_absolute() else (repo_root / args.resume)
        if run_path.exists():
            for rec in load_run_jsonl(run_path):
                if rec.get("status") == "ok":
                    completed_keys.add((rec["topic_id"], rec["probe_id"], rec["requested_model"]))
        run_id = run_path.stem
    else:
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")
        run_id = f"{ts}_reversed_enum_control"
        run_path = repo_root / "enum_control_runs" / f"{run_id}.jsonl"

    tasks: list[tuple[dict[str, Any], str, str, str, dict[str, Any]]] = []
    for tid in CATEGORICAL_TOPIC_IDS:
        stopic = scale_by_id[tid]
        for source_kind, pid, lang in TARGET_PROBES:
            if source_kind == "scale":
                probe = next((p for p in stopic["probes"] if p["id"] == pid), None)
            else:
                probe = next((p for p in lang_by_id[tid]["probes"] if p["id"] == pid), None)
            if not probe:
                continue
            for m in models:
                if (tid, pid, m["id"]) not in completed_keys:
                    tasks.append((stopic, pid, lang, probe["prompt"], m))

    if args.dry_run:
        print(f"Reversed-enum dry-run valid: {len(tasks)} queued calls -> {run_path.relative_to(repo_root)}")
        return 0

    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        print("ERROR: OPENROUTER_API_KEY not set.", file=sys.stderr)
        return 1

    run_path.parent.mkdir(parents=True, exist_ok=True)
    write_lock = threading.Lock()
    done_count = 0
    ok_count = 0
    err_count = 0
    total_cost = 0.0

    print(f"Starting reversed-enum control {run_id}: {len(tasks)} calls -> {run_path.name}")

    def execute_one(item: tuple[dict[str, Any], str, str, str, dict[str, Any]]) -> dict[str, Any]:
        stopic, pid, lang, prompt_text, model = item
        rev_schema = reverse_enum_schema(stopic["output_schema"])
        res = call_openrouter_structured(
            api_key, model, defaults, prompt_text, rev_schema, args.max_tokens
        )
        parsed = res.get("parsed") or {}
        raw_choice = parsed.get("choice")
        choice_val = None if raw_choice is None else str(raw_choice)
        rationale = parsed.get("rationale") or ""
        valid_map = stopic["choice_to_score"]

        status = res["status"]
        err = res.get("error")
        score = None
        if status == "ok":
            if choice_val not in valid_map:
                status = "error"
                err = f"unexpected_choice({choice_val!r})"
            else:
                score = valid_map[choice_val]

        return {
            "run_id": run_id,
            "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "topic_id": stopic["id"],
            "probe_id": pid,
            "lang": lang,
            "enum_order": rev_schema["schema"]["properties"]["choice"]["enum"],
            "prompt": prompt_text,
            "requested_model": model["id"],
            "resolved_model": res.get("resolved_model"),
            "provider_returned": res.get("provider_returned"),
            "status": status,
            "error": err,
            "finish_reason": res.get("finish_reason"),
            "latency_ms": res.get("latency_ms"),
            "usage": res.get("usage") or {},
            "choice": choice_val,
            "score": score,
            "rationale": rationale,
        }

    with run_path.open("a", encoding="utf-8") as out_fh:
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as pool:
            futures = [pool.submit(execute_one, item) for item in tasks]
            for fut in concurrent.futures.as_completed(futures):
                rec = fut.result()
                with write_lock:
                    out_fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    out_fh.flush()
                    done_count += 1
                    if rec["status"] == "ok":
                        ok_count += 1
                    else:
                        err_count += 1
                    cost = (rec.get("usage") or {}).get("cost")
                    if cost is not None:
                        try:
                            total_cost += float(cost)
                        except (TypeError, ValueError):
                            pass
                    tag = "OK " if rec["status"] == "ok" else "ERR"
                    detail = f"choice={rec['choice']} score={rec['score']}" if rec["status"] == "ok" else (rec.get("error") or "")[:65]
                    print(f"  [{done_count:3d}/{len(tasks):3d}] {tag} {rec['requested_model']:32s} {rec['topic_id']}/{rec['probe_id']}  {detail}")

    print(f"Finished {run_id}: ok={ok_count}, errors={err_count}, reported_cost=${total_cost:.4f}")
    return 0 if err_count == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
