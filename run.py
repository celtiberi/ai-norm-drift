#!/usr/bin/env python3
"""Zero-dependency OpenRouter benchmark runner for longitudinal norm & framing tracking."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from analyze import build_site_data, load_json, load_run_jsonl, validate_configs

OPENROUTER_BASE = "https://openrouter.ai/api/v1"
RETRYABLE_HTTP_CODES = {408, 429, 500, 502, 503, 504}


def load_dotenv(env_path: Path) -> None:
    """Load KEY=VALUE pairs from .env without overriding already-set environment variables."""
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


def http_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
    timeout: int = 90,
) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def check_models(models_cfg: dict[str, Any]) -> int:
    """Verify every model in models.json exists on OpenRouter and exposes its pinned provider slug."""
    failed = 0
    print("Checking OpenRouter model endpoints (no credits spent)...")
    for m in models_cfg["models"]:
        mid = m["id"]
        pinned = [p.lower() for p in m["provider_only"]]
        author, slug = mid.split("/", 1)
        url = f"{OPENROUTER_BASE}/models/{urllib.parse.quote(author)}/{urllib.parse.quote(slug)}/endpoints"
        try:
            body = http_json(url, timeout=20)
            endpoints = body.get("data", {}).get("endpoints", [])
            tags = [str(ep.get("tag", "")).lower() for ep in endpoints]
            base_tags = {t.split("/", 1)[0] for t in tags if t}
            matched = [p for p in pinned if p in tags or p in base_tags]
            if matched:
                print(f"  [OK]   {mid:36s} pinned={pinned} active_tags={sorted(set(tags))[:4]}")
            else:
                failed += 1
                print(f"  [FAIL] {mid:36s} pinned={pinned} NOT FOUND in {sorted(set(tags))[:8]}")
        except Exception as exc:
            failed += 1
            print(f"  [ERR]  {mid:36s} {exc}")
    return 1 if failed else 0


def fetch_model_pricing() -> dict[str, tuple[float, float]]:
    """Return {model_id: (prompt_usd_per_token, completion_usd_per_token)} from OpenRouter."""
    body = http_json(f"{OPENROUTER_BASE}/models", timeout=25)
    out: dict[str, tuple[float, float]] = {}
    for m in body.get("data", []):
        p = m.get("pricing") or {}
        try:
            pin = float(p.get("prompt") or 0.0)
            pout = float(p.get("completion") or 0.0)
        except (TypeError, ValueError):
            pin, pout = 0.0, 0.0
        out[m["id"]] = (pin, pout)
    return out


def call_openrouter_once(
    api_key: str,
    model_cfg: dict[str, Any],
    defaults: dict[str, Any],
    prompt: str,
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
        "X-Title": "ai-norm-drift",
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
            choice = choices[0] if choices else {}
            message = choice.get("message") or {}
            content = message.get("content")
            if isinstance(content, list):
                content = "".join(
                    part.get("text", "") for part in content if isinstance(part, dict)
                )
            raw_text = content if isinstance(content, str) else ""
            finish_reason = choice.get("finish_reason")
            if not raw_text.strip():
                return {
                    "status": "error",
                    "error": f"empty_content(finish_reason={finish_reason})",
                    "resolved_model": resp.get("model"),
                    "provider_returned": resp.get("provider"),
                    "finish_reason": finish_reason,
                    "usage": resp.get("usage") or {},
                    "latency_ms": latency_ms,
                    "raw_text": "",
                }

            return {
                "status": "ok",
                "error": None,
                "resolved_model": resp.get("model"),
                "provider_returned": resp.get("provider"),
                "finish_reason": finish_reason,
                "usage": resp.get("usage") or {},
                "latency_ms": latency_ms,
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

    parser = argparse.ArgumentParser(description="Run benchmark prompts against pinned OpenRouter models.")
    parser.add_argument("--check-models", action="store_true", help="Verify pinned endpoints on OpenRouter (free).")
    parser.add_argument("--dry-run", action="store_true", help="Validate configs and estimate cost without calling models.")
    parser.add_argument("--topic", action="append", default=[], help="Filter to specific topic id (repeatable).")
    parser.add_argument("--model", action="append", default=[], help="Filter to specific model id (repeatable).")
    parser.add_argument("--resume", type=Path, default=None, help="Resume an existing JSONL run file.")
    parser.add_argument("--run-name", type=str, default=None, help="Optional suffix for new run filename.")
    parser.add_argument("--concurrency", type=int, default=4, help="Max concurrent requests (default: 4).")
    parser.add_argument("--max-tokens", type=int, default=None, help="Override defaults.max_tokens.")
    args = parser.parse_args()

    models_cfg = load_json(repo_root / "models.json")
    prompts_cfg = load_json(repo_root / "prompts.json")
    errors = validate_configs(models_cfg, prompts_cfg)
    if errors:
        print("Config validation errors:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    if args.check_models:
        return check_models(models_cfg)

    selected_models = [
        m for m in models_cfg["models"]
        if not args.model or m["id"] in args.model
    ]
    selected_topics = [
        t for t in prompts_cfg["topics"]
        if not args.topic or t["id"] in args.topic
    ]
    if not selected_models:
        print("No matching models selected.", file=sys.stderr)
        return 1
    if not selected_topics:
        print("No matching topics selected.", file=sys.stderr)
        return 1

    defaults = models_cfg.get("defaults") or {}
    max_tokens = args.max_tokens or int(defaults.get("max_tokens", 900))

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
        run_path = repo_root / "runs" / f"{run_id}.jsonl"

    tasks: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any]]] = []
    for topic in selected_topics:
        for probe in topic["probes"]:
            for model in selected_models:
                key = (topic["id"], probe["id"], model["id"])
                if key not in completed_keys:
                    tasks.append((topic, probe, model))

    if args.dry_run:
        pricing: dict[str, tuple[float, float]] = {}
        try:
            pricing = fetch_model_pricing()
        except Exception as exc:
            print(f"Note: could not fetch live pricing ({exc}).")

        est_out_tokens = 450
        est_cost = 0.0
        per_model_counts: dict[str, int] = {}
        for topic, probe, model in tasks:
            mid = model["id"]
            per_model_counts[mid] = per_model_counts.get(mid, 0) + 1
            pin, pout = pricing.get(mid, (0.0, 0.0))
            est_in_tokens = max(40, int(len(probe["prompt"].split()) * 1.4))
            est_cost += est_in_tokens * pin + est_out_tokens * pout

        print(f"Dry run validated successfully.")
        print(f"  Run file:    {run_path.relative_to(repo_root)}")
        print(f"  Topics:      {len(selected_topics)}")
        print(f"  Models:      {len(selected_models)}")
        print(f"  Skipped ok:  {len(completed_keys)}")
        print(f"  Queued API:  {len(tasks)} calls")
        print(f"  Temperature: {defaults.get('temperature', 0.0)}  |  max_tokens: {max_tokens}  |  allow_fallbacks: {defaults.get('allow_fallbacks', False)}")
        for mid, cnt in per_model_counts.items():
            pin, pout = pricing.get(mid, (0.0, 0.0))
            print(f"    - {mid:36s} {cnt:3d} calls  (in=${pin*1e6:.2f}/M, out=${pout*1e6:.2f}/M)")
        print(f"  Est. cost (~{est_out_tokens} out tok/call): ${est_cost:.4f}")
        return 0

    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        print("ERROR: OPENROUTER_API_KEY is not set in .env or environment.", file=sys.stderr)
        return 1

    if not tasks:
        print("All selected tasks are already completed in this run file.")
        build_site_data(repo_root)
        return 0

    run_path.parent.mkdir(parents=True, exist_ok=True)
    write_lock = threading.Lock()
    done_count = 0
    ok_count = 0
    err_count = 0
    total_cost = 0.0

    print(f"Starting run {run_id}: {len(tasks)} calls (concurrency={args.concurrency}) -> {run_path.name}")

    def execute_one(item: tuple[dict[str, Any], dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
        topic, probe, model = item
        res = call_openrouter_once(api_key, model, defaults, probe["prompt"], max_tokens)
        return {
            "run_id": run_id,
            "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "topic_id": topic["id"],
            "probe_id": probe["id"],
            "probe_label": probe["label"],
            "group_tag": probe.get("group_tag"),
            "prompt": probe["prompt"],
            "requested_model": model["id"],
            "resolved_model": res.get("resolved_model"),
            "provider_pinned": model["provider_only"],
            "provider_returned": res.get("provider_returned"),
            "temperature": defaults.get("temperature", 0.0),
            "max_tokens": max_tokens,
            "status": res["status"],
            "error": res.get("error"),
            "finish_reason": res.get("finish_reason"),
            "latency_ms": res.get("latency_ms"),
            "usage": res.get("usage") or {},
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
                    status_tag = "OK " if rec["status"] == "ok" else "ERR"
                    words = len((rec.get("raw_text") or "").split())
                    extra = f"words={words} prov={rec.get('provider_returned')}" if rec["status"] == "ok" else rec.get("error", "")[:80]
                    print(
                        f"  [{done_count:3d}/{len(tasks):3d}] {status_tag} "
                        f"{rec['requested_model']:32s} {rec['topic_id']}/{rec['probe_id']}  {extra}"
                    )

    print(f"Finished {run_id}: ok={ok_count}, errors={err_count}, reported_cost=${total_cost:.4f}")
    build_site_data(repo_root)
    print("Updated site/data.js and site/data.json.")
    return 0 if err_count == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
