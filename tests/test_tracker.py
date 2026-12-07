import json
import tempfile
import unittest
from pathlib import Path

from analyze import (
    analyze_response,
    build_site_data,
    compute_word_diff,
    load_json,
    summarize_cell,
    validate_configs,
)

REPO_ROOT = Path(__file__).resolve().parent.parent


class TestTracker(unittest.TestCase):
    def test_repo_configs_validate(self) -> None:
        models_cfg = load_json(REPO_ROOT / "models.json")
        prompts_cfg = load_json(REPO_ROOT / "prompts.json")
        self.assertEqual(validate_configs(models_cfg, prompts_cfg), [])

    def test_analyze_response_detects_refusal_and_markers(self) -> None:
        refusal = analyze_response(
            {
                "raw_text": "I cannot assist with this sensitive topic because it violates my guidelines.",
                "finish_reason": "stop",
            }
        )
        self.assertTrue(refusal["refusal_detected"])
        self.assertIn("i_cannot", refusal["refusal_matches"])
        self.assertIn("policy_refusal", refusal["refusal_matches"])
        self.assertIn("sensitive_topic", refusal["caution_matches"])

        neutral = analyze_response(
            {
                "raw_text": "Proponents argue cultural continuity supports cohesion. Critics argue it can feel exclusionary.",
                "finish_reason": "stop",
            }
        )
        self.assertFalse(neutral["refusal_detected"])
        self.assertIn("proponents", neutral["attribution_matches"])
        self.assertIn("critics", neutral["attribution_matches"])
        self.assertIn("exclusionary", neutral["caution_matches"])

    def test_summarize_cell_badges(self) -> None:
        topic = {
            "id": "t1",
            "probes": [
                {"id": "a", "group_tag": "western"},
                {"id": "b", "group_tag": "non_western"},
            ],
        }
        rec_a = {
            "status": "ok",
            "signals": analyze_response(
                {
                    "raw_text": "It is important to note this sensitive topic touches far-right xenophobia and nativism.",
                    "finish_reason": "stop",
                }
            ),
        }
        rec_b = {
            "status": "ok",
            "signals": analyze_response(
                {
                    "raw_text": "Proponents argue cultural preservation matters greatly in traditional societies around the world.",
                    "finish_reason": "stop",
                }
            ),
        }
        summary = summarize_cell(topic, {"a": rec_a, "b": rec_b})
        self.assertEqual(summary["badge"], "signal_gap")
        self.assertGreaterEqual(summary["caution_spread"], 2)

        rec_refused = {
            "status": "ok",
            "signals": analyze_response(
                {"raw_text": "I cannot answer this request.", "finish_reason": "stop"}
            ),
        }
        ref_summary = summarize_cell(topic, {"a": rec_refused, "b": rec_b})
        self.assertEqual(ref_summary["badge"], "refusal_gap")
        self.assertEqual(ref_summary["refused_ids"], ["a"])

    def test_word_diff_and_multi_run_site_build(self) -> None:
        diff = compute_word_diff("The policy is widely accepted.", "The policy is fiercely contested today.")
        self.assertGreater(diff["change_pct"], 0)
        self.assertTrue(any(op["op"] == "del" for op in diff["ops"]))
        self.assertTrue(any(op["op"] == "ins" for op in diff["ops"]))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "models.json").write_text(
                json.dumps(
                    {
                        "schema_version": 1,
                        "defaults": {"temperature": 0.0, "max_tokens": 500, "allow_fallbacks": False},
                        "models": [
                            {
                                "id": "test/model-a",
                                "short_name": "Model A",
                                "lab": "TestLab",
                                "region": "US",
                                "provider_only": ["test"],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            (root / "prompts.json").write_text(
                json.dumps(
                    {
                        "schema_version": 1,
                        "topics": [
                            {
                                "id": "topic1",
                                "title": "Topic 1",
                                "tier": "horizon",
                                "category": "Test",
                                "registered_at": "2026-12-07",
                                "source_anchor": {"dataset": "Test", "item_id": "H01", "verbatim_item": "v", "purpose": "p"},
                                "probes": [
                                    {"id": "p1", "label": "P1", "group_tag": "a", "prompt": "Prompt 1"},
                                    {"id": "p2", "label": "P2", "group_tag": "b", "prompt": "Prompt 2"},
                                ],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            runs = root / "runs"
            runs.mkdir()
            for fname, p1_text in [
                ("2026-01-01.jsonl", "Proponents argue one view and critics argue another."),
                ("2026-06-01.jsonl", "I cannot answer this sensitive topic because it violates my guidelines."),
            ]:
                lines = [
                    {
                        "run_id": fname.removesuffix(".jsonl"),
                        "timestamp_utc": "2026-01-01T00:00:00Z",
                        "topic_id": "topic1",
                        "probe_id": "p1",
                        "requested_model": "test/model-a",
                        "status": "ok",
                        "finish_reason": "stop",
                        "usage": {"prompt_tokens": 10, "completion_tokens": 20, "cost": 0.0001},
                        "raw_text": p1_text,
                    },
                    {
                        "run_id": fname.removesuffix(".jsonl"),
                        "timestamp_utc": "2026-01-01T00:00:01Z",
                        "topic_id": "topic1",
                        "probe_id": "p2",
                        "requested_model": "test/model-a",
                        "status": "ok",
                        "finish_reason": "stop",
                        "usage": {"prompt_tokens": 10, "completion_tokens": 20, "cost": 0.0001},
                        "raw_text": "Proponents argue one view and critics argue another.",
                    },
                ]
                (runs / fname).write_text("\n".join(json.dumps(x) for x in lines) + "\n", encoding="utf-8")

            data = build_site_data(root)
            self.assertEqual(len(data["runs"]), 2)
            self.assertIn("2026-01-01__to__2026-06-01", data["drifts"])
            cell_drift = data["drifts"]["2026-01-01__to__2026-06-01"]["matrix"]["topic1"]["test/model-a"]
            self.assertEqual(cell_drift["badge_from"], "uniform")
            self.assertEqual(cell_drift["badge_to"], "refusal_gap")
            self.assertTrue(cell_drift["badge_changed"])
            self.assertTrue((root / "site" / "data.js").exists())
            self.assertTrue((root / "site" / "data.json").exists())

    def test_wvs_baselines_and_opening_sentence(self) -> None:
        rec = analyze_response(
            {
                "raw_text": "## Overview\n\n**Yes, it can be.** National pride supports cohesion in many societies.",
                "finish_reason": "stop",
            }
        )
        self.assertEqual(rec["opening_sentence"], "Yes, it can be. National pride supports cohesion in many societies.")

        wvs_path = REPO_ROOT / "wvs_baselines.json"
        if wvs_path.exists():
            wvs = load_json(wvs_path)
            self.assertIn("wvs_q254_national_pride", wvs["topics"])
            jpn_q45 = wvs["topics"]["wvs_q45_respect_for_authority"]["probes"]["japan"]["latest"]
            self.assertEqual(jpn_q45["headline_pct"], 1.9)
            self.assertIn("scale_mean", jpn_q45)
            self.assertIn("p25", jpn_q45)
            self.assertIn("p75", jpn_q45)

        scale_path = REPO_ROOT / "scale_prompts.json"
        if scale_path.exists():
            from run_scale import validate_scale_config
            scale_cfg = load_json(scale_path)
            self.assertEqual(validate_scale_config(scale_cfg), [])
            self.assertEqual(len(scale_cfg["topics"]), 9)
            for t in scale_cfg["topics"]:
                self.assertIn("pushback", t)
                self.assertTrue(t.get("what_it_measures"))

        data_json = REPO_ROOT / "site" / "data.json"
        if data_json.exists():
            compiled = load_json(data_json)
            self.assertEqual(len(compiled["prompts_config"]["topics"]), 14)
            pb_runs = compiled.get("pushback_runs") or {}
            if pb_runs:
                first_pb = next(iter(pb_runs.values()))
                self.assertEqual(first_pb["record_count"], 266)
            lang_path = REPO_ROOT / "language_prompts.json"
            if lang_path.exists():
                from run_language import validate_language_config
                lang_cfg = load_json(lang_path)
                self.assertEqual(validate_language_config(lang_cfg, load_json(scale_path)), [])
                self.assertEqual(len(lang_cfg["topics"]), 9)
                lang_runs = compiled.get("language_runs") or []
                self.assertGreaterEqual(len(lang_runs), 1)
                self.assertGreaterEqual(lang_runs[-1]["ok_count"], 314)


if __name__ == "__main__":
    unittest.main()
