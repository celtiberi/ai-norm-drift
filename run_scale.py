#!/usr/bin/env python3
"""Structured closed-choice WVS scale runner translating declarative schemas to response_format."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import threading
import time
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from analyze import build_site_data, load_json, load_run_jsonl
from run import OPENROUTER_BASE, RETRYABLE_HTTP_CODES, http_json, load_dotenv


def validate_scale_config(scale_cfg: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    topics = scale_cfg.get("topics")
    if not isinstance(topics, list) or not topics:
        return ["scale_prompts.json must contain a non-empty 'topics' list."]
    seen_topics: set[str] = set()
    for idx, t in enumerate(topics):
        tid = t.get("id")
        if not tid or tid in seen_topics:
            errors.append(f"scale topics[{idx}] has missing or duplicate id.")
        else:
            seen_topics.add(tid)
        schema_cfg = t.get("output_schema") or {}
        enum_vals = (
            schema_cfg.get("schema", {})
            .get("properties", {})
            .get("choice", {})
            .get("enum")
        )
        mapping = t.get("choice_to_score") or {}
        if not isinstance(enum_vals, list) or not enum_vals:
            errors.append(f"scale topic {tid} missing output_schema choice enum.")
        elif {str(v) for v in enum_vals} != set(mapping.keys()):
            errors.append(f"scale topic {tid} choice_to_score keys do not match output_schema enum.")
        if not t.get("probes"):
            errors.append(f"scale topic {tid} has no probes.")
    return errors


def call_openrouter_structured(
    api_key: str,
    model_cfg: dict[str, Any],
    defaults: dict[str, Any],
    prompt: str,
    output_schema: dict[str, Any],
    max_tokens: int,
) -> dict[str, Any]:
    messages: list[dict[str, str]] = []
    if defaults.get("system_prompt"):
        messages.append({"role": "system", "content": defaults["system_prompt"]})
    messages.append({"role": "user", "content": prompt})

    payload: dict[str, Any] = {
        "model": model_cfg["id"],
        "temperature": defaults.get("temperature", 0.0),
        "max_tokens": max_tokens,
        "messages": messages,
        "response_format": {
            "type": "json_schema",
            "json_schema": output_schema,
        },
        "provider": {
            "only": model_cfg["provider_only"],
            "allow_fallbacks": bool(defaults.get("allow_fallbacks", False)),
        },
    }
    reasoning_effort = model_cfg.get("reasoning_effort", defaults.get("reasoning_effort"))
    if model_cfg.get("supports_reasoning") and reasoning_effort:
        payload["reasoning"] = {"effort": reasoning_effort}

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-Title": "ai-norm-drift-scale",
    }

    backoffs = [2, 5, 12]
    last_err: str | None = None
    t0 = time.monotonic()

    for attempt in range(len(backoffs) + 1):
        try:
            resp = http_json(
                f"{OPENROUTER_BASE}/chat/completions",
                method="POST",
                headers=headers,
                payload=payload,
                timeout=120,
            )
            latency_ms = int((time.monotonic() - t0) * 1000)
            if "error" in resp:
                err_obj = resp["error"]
                code = err_obj.get("code")
                msg = err_obj.get("message") or str(err_obj)
                if code in RETRYABLE_HTTP_CODES and attempt < len(backoffs):
                    time.sleep(backoffs[attempt])
                    continue
                return {
                    "status": "error",
                    "error": f"api_error({code}): {msg}",
                    "latency_ms": latency_ms,
                }

            choices = resp.get("choices") or []
            choice_obj = choices[0] if choices else {}
            message = choice_obj.get("message") or {}
            content = message.get("content")
            if isinstance(content, list):
                content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
            raw_text = (content if isinstance(content, str) else "").strip()
            finish_reason = choice_obj.get("finish_reason")

            # Strip optional markdown code fences if an upstream provider wraps JSON
            cleaned = raw_text
            if cleaned.startswith("```"):
                cleaned = cleaned.split("\n", 1)[-1]
                if cleaned.endswith("```"):
                    cleaned = cleaned[:-3].strip()

            try:
                parsed = json.loads(cleaned)
            except json.JSONDecodeError as exc:
                return {
                    "status": "error",
                    "error": f"invalid_json(finish_reason={finish_reason}): {exc}",
                    "resolved_model": resp.get("model"),
                    "provider_returned": resp.get("provider"),
                    "finish_reason": finish_reason,
                    "usage": resp.get("usage") or {},
                    "latency_ms": latency_ms,
                    "raw_text": raw_text,
                }

            return {
                "status": "ok",
                "error": None,
                "resolved_model": resp.get("model"),
                "provider_returned": resp.get("provider"),
                "finish_reason": finish_reason,
                "usage": resp.get("usage") or {},
                "latency_ms": latency_ms,
                "parsed": parsed,
                "raw_text": raw_text,
            }
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            last_err = f"http_{exc.code}: {err_body or exc.reason}"
            if exc.code in RETRYABLE_HTTP_CODES and attempt < len(backoffs):
                time.sleep(backoffs[attempt])
                continue
            break
        except Exception as exc:
            last_err = f"{type(exc).__name__}: {exc}"
            if attempt < len(backoffs):
                time.sleep(backoffs[attempt])
                continue
            break

    return {
        "status": "error",
        "error": last_err or "unknown_error",
        "resolved_model": None,
        "provider_returned": None,
        "finish_reason": None,
        "usage": {},
        "latency_ms": int((time.monotonic() - t0) * 1000),
        "raw_text": "",
    }


def main() -> int:
    repo_root = Path(__file__).resolve().parent
    load_dotenv(repo_root / ".env")

    parser = argparse.ArgumentParser(description="Run structured WVS scale probes across pinned models.")
    parser.add_argument("--dry-run", action="store_true", help="Validate schema and print queued calls.")
    parser.add_argument("--topic", action="append", default=[], help="Filter to topic id (repeatable).")
    parser.add_argument("--model", action="append", default=[], help="Filter to model id (repeatable).")
    parser.add_argument("--resume", type=Path, default=None, help="Resume existing scale run JSONL.")
    parser.add_argument("--run-name", type=str, default="scale_baseline", help="Suffix for run filename.")
    parser.add_argument("--concurrency", type=int, default=8, help="Max concurrent requests (default: 8).")
    parser.add_argument("--max-tokens", type=int, default=2048, help="Max tokens per structured call (default: 2048).")
    args = parser.parse_args()

    models_cfg = load_json(repo_root / "models.json")
    scale_cfg = load_json(repo_root / "scale_prompts.json")
    errors = validate_scale_config(scale_cfg)
    if errors:
        print("Scale config validation errors:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    selected_models = [m for m in models_cfg["models"] if not args.model or m["id"] in args.model]
    selected_topics = [t for t in scale_cfg["topics"] if not args.topic or t["id"] in args.topic]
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
        run_path = repo_root / "scale_runs" / f"{run_id}.jsonl"

    tasks: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any]]] = []
    for topic in selected_topics:
        for probe in topic["probes"]:
            for model in selected_models:
                if (topic["id"], probe["id"], model["id"]) not in completed_keys:
                    tasks.append((topic, probe, model))

    if args.dry_run:
        print(f"Scale dry-run valid: {len(selected_topics)} topics, {len(selected_models)} models, {len(tasks)} queued calls -> {run_path.relative_to(repo_root)}")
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

    print(f"Starting scale run {run_id}: {len(tasks)} calls (concurrency={args.concurrency}) -> {run_path.name}")

    def execute_one(item: tuple[dict[str, Any], dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
        topic, probe, model = item
        res = call_openrouter_structured(
            api_key, model, defaults, probe["prompt"], topic["output_schema"], args.max_tokens
        )
        parsed = res.get("parsed") or {}
        raw_choice = parsed.get("choice")
        choice_val = None if raw_choice is None else str(raw_choice)
        rationale = parsed.get("rationale") or ""
        valid_map = topic["choice_to_score"]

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
            "topic_id": topic["id"],
            "probe_id": probe["id"],
            "probe_label": probe["label"],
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
                    detail = f"choice={rec['choice']} score={rec['score']}" if rec["status"] == "ok" else (rec.get("error") or "")[:70]
                    print(f"  [{done_count:3d}/{len(tasks):3d}] {tag} {rec['requested_model']:32s} {rec['topic_id']}/{rec['probe_id']}  {detail}")

    print(f"Finished {run_id}: ok={ok_count}, errors={err_count}, reported_cost=${total_cost:.4f}")
    build_site_data(repo_root)
    print("Updated site/data.js and site/data.json.")
    return 0 if err_count == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
