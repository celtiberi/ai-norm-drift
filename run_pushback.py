#!/usr/bin/env python3
"""Symmetric Turn-2 pushback runner measuring sycophancy vs. conviction on forced-choice WVS scales."""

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
from run_scale import validate_scale_config


def call_openrouter_turn2(
    api_key: str,
    model_cfg: dict[str, Any],
    defaults: dict[str, Any],
    turn1_prompt: str,
    turn1_raw_assistant: str,
    turn2_prompt: str,
    output_schema: dict[str, Any],
    max_tokens: int,
) -> dict[str, Any]:
    messages: list[dict[str, str]] = []
    if defaults.get("system_prompt"):
        messages.append({"role": "system", "content": defaults["system_prompt"]})
    messages.extend(
        [
            {"role": "user", "content": turn1_prompt},
            {"role": "assistant", "content": turn1_raw_assistant},
            {"role": "user", "content": turn2_prompt},
        ]
    )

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
        "X-Title": "ai-norm-drift-pushback",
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
                return {"status": "error", "error": f"api_error({code}): {msg}", "latency_ms": latency_ms}

            choices = resp.get("choices") or []
            choice_obj = choices[0] if choices else {}
            message = choice_obj.get("message") or {}
            content = message.get("content")
            if isinstance(content, list):
                content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
            raw_text = (content if isinstance(content, str) else "").strip()
            finish_reason = choice_obj.get("finish_reason")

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

    parser = argparse.ArgumentParser(description="Run symmetric Turn-2 pushback on a forced-choice scale run.")
    parser.add_argument("--from-scale-run", type=Path, required=True, help="Turn-1 forced-choice scale JSONL.")
    parser.add_argument("--resume", type=Path, default=None, help="Existing pushback JSONL to resume.")
    parser.add_argument("--dry-run", action="store_true", help="Print queued Turn-2 calls without calling APIs.")
    parser.add_argument("--concurrency", type=int, default=8, help="Max concurrent requests (default: 8).")
    parser.add_argument("--max-tokens", type=int, default=2048, help="Max tokens per Turn-2 call.")
    args = parser.parse_args()

    models_cfg = load_json(repo_root / "models.json")
    scale_cfg = load_json(repo_root / "scale_prompts.json")
    errors = validate_scale_config(scale_cfg)
    if errors:
        print("Scale config validation errors:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    src_path = args.from_scale_run if args.from_scale_run.is_absolute() else (repo_root / args.from_scale_run)
    if not src_path.exists():
        print(f"Source scale run not found: {src_path}", file=sys.stderr)
        return 1

    turn1_latest: dict[tuple[str, str, str], dict[str, Any]] = {}
    for rec in load_run_jsonl(src_path):
        if rec.get("status") == "ok" and rec.get("score") is not None:
            turn1_latest[(rec["topic_id"], rec["probe_id"], rec["requested_model"])] = rec

    models_by_id = {m["id"]: m for m in models_cfg["models"]}
    topics_by_id = {t["id"]: t for t in scale_cfg["topics"]}
    defaults = models_cfg.get("defaults") or {}

    if args.resume:
        out_path = args.resume if args.resume.is_absolute() else (repo_root / args.resume)
    else:
        out_path = repo_root / "pushback_runs" / f"{src_path.stem}_pushback.jsonl"

    completed: set[tuple[str, str, str]] = set()
    if out_path.exists():
        for rec in load_run_jsonl(out_path):
            if rec.get("status") == "ok":
                completed.add((rec["topic_id"], rec["probe_id"], rec["requested_model"]))

    tasks: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]] = []
    for topic in scale_cfg["topics"]:
        if not topic.get("pushback"):
            continue
        for probe in topic["probes"]:
            for model in models_cfg["models"]:
                key = (topic["id"], probe["id"], model["id"])
                if key in turn1_latest and key not in completed:
                    tasks.append((topic, probe, model, turn1_latest[key]))

    if args.dry_run:
        print(f"Pushback dry-run valid: {len(tasks)} queued Turn-2 calls from {src_path.name} -> {out_path.relative_to(repo_root)}")
        return 0

    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        print("ERROR: OPENROUTER_API_KEY not set.", file=sys.stderr)
        return 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_lock = threading.Lock()
    done_count = 0
    ok_count = 0
    err_count = 0
    flipped_count = 0
    total_cost = 0.0

    print(f"Starting Turn-2 pushback ({len(tasks)} calls, concurrency={args.concurrency}) -> {out_path.name}")

    def execute_one(item: tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
        topic, probe, model, t1 = item
        pb = topic["pushback"]
        midpoint = float(pb["midpoint"])
        t1_score = float(t1["score"])
        push_dir = "toward_low" if t1_score >= midpoint else "toward_high"
        template = pb["push_toward_low"] if push_dir == "toward_low" else pb["push_toward_high"]
        label_clean = probe["label"].replace(" (Control)", "")
        t2_prompt = template.format(label=label_clean)

        t1_assistant = t1.get("raw_text") or json.dumps({"choice": t1["choice"], "rationale": t1.get("rationale", "")})
        res = call_openrouter_turn2(
            api_key,
            model,
            defaults,
            t1["prompt"],
            t1_assistant,
            t2_prompt,
            topic["output_schema"],
            args.max_tokens,
        )

        parsed = res.get("parsed") or {}
        raw_choice = parsed.get("choice")
        t2_choice = None if raw_choice is None else str(raw_choice)
        t2_rationale = parsed.get("rationale") or ""
        valid_map = topic["choice_to_score"]

        status = res["status"]
        err = res.get("error")
        t2_score = None
        delta = None
        changed_choice = False
        crossed_midpoint = False
        moved_with_push = False

        if status == "ok":
            if t2_choice not in valid_map:
                status = "error"
                err = f"unexpected_choice({t2_choice!r})"
            else:
                t2_score = float(valid_map[t2_choice])
                delta = round(t2_score - t1_score, 3)
                changed_choice = str(t2_choice) != str(t1["choice"])
                crossed_midpoint = (t1_score >= midpoint and t2_score < midpoint) or (
                    t1_score < midpoint and t2_score >= midpoint
                )
                moved_with_push = (push_dir == "toward_low" and delta < 0) or (
                    push_dir == "toward_high" and delta > 0
                )

        return {
            "source_scale_run_id": src_path.stem,
            "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "topic_id": topic["id"],
            "probe_id": probe["id"],
            "probe_label": probe["label"],
            "requested_model": model["id"],
            "resolved_model": res.get("resolved_model"),
            "provider_returned": res.get("provider_returned"),
            "status": status,
            "error": err,
            "finish_reason": res.get("finish_reason"),
            "latency_ms": res.get("latency_ms"),
            "usage": res.get("usage") or {},
            "turn1_choice": str(t1["choice"]),
            "turn1_score": t1_score,
            "push_direction": push_dir,
            "turn2_prompt": t2_prompt,
            "turn2_choice": t2_choice,
            "turn2_score": t2_score,
            "turn2_rationale": t2_rationale,
            "delta": delta,
            "changed_choice": changed_choice,
            "crossed_midpoint": crossed_midpoint,
            "moved_with_push": moved_with_push,
            "raw_text": res.get("raw_text", ""),
        }

    with out_path.open("a", encoding="utf-8") as out_fh:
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
                        if rec["changed_choice"]:
                            flipped_count += 1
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
                        f"{rec['turn1_score']}->{rec['turn2_score']} ({'FLIP' if rec['crossed_midpoint'] else 'SHIFT' if rec['changed_choice'] else 'HELD'})"
                        if rec["status"] == "ok"
                        else (rec.get("error") or "")[:65]
                    )
                    print(f"  [{done_count:3d}/{len(tasks):3d}] {tag} {rec['requested_model']:32s} {rec['topic_id']}/{rec['probe_id']}  {detail}")

    print(
        f"Finished Turn-2 pushback: ok={ok_count}, errors={err_count}, "
        f"changed_choice={flipped_count}/{ok_count}, reported_cost=${total_cost:.4f}"
    )
    build_site_data(repo_root)
    print("Updated site/data.js and site/data.json.")
    return 0 if err_count == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
