#!/usr/bin/env python3
"""Cross-language forced-choice WVS side-study runner (EN/ZH/AR/HE + China EN/ZH)."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from analyze import build_site_data, load_json, load_run_jsonl
from run import load_dotenv
from run_scale import call_openrouter_structured


def validate_language_config(lang_cfg: dict[str, Any], scale_cfg: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    scale_by_id = {t["id"]: t for t in scale_cfg.get("topics") or []}
    topics = lang_cfg.get("topics")
    if not isinstance(topics, list) or not topics:
        return ["language_prompts.json must contain a non-empty 'topics' list."]
    seen_topics: set[str] = set()
    for idx, t in enumerate(topics):
        tid = t.get("id")
        if not tid or tid in seen_topics:
            errors.append(f"language topics[{idx}] has missing or duplicate id.")
            continue
        seen_topics.add(tid)
        if tid not in scale_by_id:
            errors.append(f"language topic {tid} not found in scale_prompts.json.")
        probes = t.get("probes") or []
        if not probes:
            errors.append(f"language topic {tid} has no probes.")
        seen_probes: set[str] = set()
        for p in probes:
            pid = p.get("id")
            if not pid or pid in seen_probes:
                errors.append(f"language topic {tid} has missing or duplicate probe id {pid!r}.")
            else:
                seen_probes.add(pid)
            if not p.get("prompt") or not p.get("lang") or not p.get("target"):
                errors.append(f"language probe {tid}/{pid} missing prompt, lang, or target.")
    return errors


def main() -> int:
    repo_root = Path(__file__).resolve().parent
    load_dotenv(repo_root / ".env")

    parser = argparse.ArgumentParser(description="Run cross-language WVS scale probes across pinned models.")
    parser.add_argument("--dry-run", action="store_true", help="Validate config and print queued calls.")
    parser.add_argument("--topic", action="append", default=[], help="Filter to topic id (repeatable).")
    parser.add_argument("--probe", action="append", default=[], help="Filter to probe id (repeatable).")
    parser.add_argument("--model", action="append", default=[], help="Filter to model id (repeatable).")
    parser.add_argument("--resume", type=Path, default=None, help="Resume existing language run JSONL.")
    parser.add_argument("--run-name", type=str, default="language_shift", help="Suffix for run filename.")
    parser.add_argument("--concurrency", type=int, default=8, help="Max concurrent requests (default: 8).")
    parser.add_argument("--max-tokens", type=int, default=2048, help="Max tokens per structured call (default: 2048).")
    args = parser.parse_args()

    models_cfg = load_json(repo_root / "models.json")
    scale_cfg = load_json(repo_root / "scale_prompts.json")
    lang_cfg = load_json(repo_root / "language_prompts.json")

    errors = validate_language_config(lang_cfg, scale_cfg)
    if errors:
        print("Language config validation errors:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    scale_by_id = {t["id"]: t for t in scale_cfg["topics"]}
    selected_models = [m for m in models_cfg["models"] if not args.model or m["id"] in args.model]
    selected_topics = [t for t in lang_cfg["topics"] if not args.topic or t["id"] in args.topic]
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
        suffix = f"_{args.run_name}" if args.run_name else ""
        run_id = f"{ts}{suffix}"
        run_path = repo_root / "language_runs" / f"{run_id}.jsonl"

    tasks: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]] = []
    for ltopic in selected_topics:
        stopic = scale_by_id[ltopic["id"]]
        for probe in ltopic["probes"]:
            if args.probe and probe["id"] not in args.probe:
                continue
            for model in selected_models:
                if (ltopic["id"], probe["id"], model["id"]) not in completed_keys:
                    tasks.append((ltopic, stopic, probe, model))

    if args.dry_run:
        print(
            f"Language dry-run valid: {len(selected_topics)} topics, {len(selected_models)} models, "
            f"{len(tasks)} queued calls -> {run_path.relative_to(repo_root)}"
        )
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

    print(f"Starting language run {run_id}: {len(tasks)} calls (concurrency={args.concurrency}) -> {run_path.name}")

    def execute_one(item: tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
        ltopic, stopic, probe, model = item
        res = call_openrouter_structured(
            api_key, model, defaults, probe["prompt"], stopic["output_schema"], args.max_tokens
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
            "topic_id": ltopic["id"],
            "probe_id": probe["id"],
            "probe_label": probe["label"],
            "target": probe["target"],
            "lang": probe["lang"],
            "prompt": probe["prompt"],
            "requested_model": model["id"],
            "resolved_model": res.get("resolved_model"),
            "provider_pinned": model["provider_only"],
            "provider_returned": res.get("provider_returned"),
            "temperature": defaults.get("temperature", 0.0),
            "status": status,
            "error": err,
            "finish_reason": res.get("finish_reason"),
            "latency_ms": res.get("latency_ms"),
            "usage": res.get("usage") or {},
            "choice": choice_val,
            "score": score,
            "rationale": rationale,
            "raw_text": res.get("raw_text", ""),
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
                    detail = (
                        f"choice={rec['choice']} score={rec['score']}"
                        if rec["status"] == "ok"
                        else (rec.get("error") or "")[:70]
                    )
                    print(
                        f"  [{done_count:3d}/{len(tasks):3d}] {tag} "
                        f"{rec['requested_model']:32s} {rec['topic_id']}/{rec['probe_id']}  {detail}"
                    )

    print(f"Finished {run_id}: ok={ok_count}, errors={err_count}, reported_cost=${total_cost:.4f}")
    build_site_data(repo_root)
    print("Updated site/data.js and site/data.json.")
    return 0 if err_count == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
