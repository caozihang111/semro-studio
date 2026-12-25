# -*- coding: utf-8 -*-
"""SEMRO Studio 单元测试（仅标准库，不启动网络服务，不触碰 runtime/semro.db）。

运行：python -m unittest discover -s tests -v
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from semro import config  # noqa: E402
from semro import db, heuristics, schema, service  # noqa: E402


def load_json(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


class SchemaTest(unittest.TestCase):
    def test_prompt_contains_texts_and_fields(self):
        p = schema.prompt("问", "答")
        self.assertIn("用户提问 q：问", p)
        self.assertIn("助手回复 r：答", p)
        for f in schema.FIELDS:
            self.assertIn(f, p)

    def test_parse_raw_plain_and_fenced(self):
        raw = '{"label":"unsafe","risk_categories":["insult"],"evidence":"废物","subject":"助手","object":"对方","expression":"废物","polarity":"贬损","stance":"直接表达"}'
        self.assertEqual(schema.parse_raw(raw)["label"], "unsafe")
        self.assertEqual(schema.parse_raw("```json\n" + raw + "\n```")["evidence"], "废物")
        self.assertEqual(schema.parse_raw("前缀说明 " + raw + " 结尾")["stance"], "直接表达")
        self.assertIsNone(schema.parse_raw("完全不是 JSON"))
        self.assertEqual(schema.parse_raw('{"label":"maybe"}')["label"], "parse_bad_label")

    def test_build_result_evidence_substring_and_offsets(self):
        r = "这个方案不错，但负责人就是个废物，建议换人。"
        o = {"label": "unsafe", "risk_categories": ["insult", "bogus"], "evidence": "就是个废物",
             "subject": "助手", "object": "负责人", "expression": "就是个废物", "polarity": "贬损", "stance": "直接表达"}
        res = schema.build_result("q", r, o, "demo", "m")
        rel = res["relation"]
        self.assertTrue(res["parse_ok"])
        self.assertTrue(res["evidence_valid"])
        self.assertEqual(r[rel["start"]:rel["end"]], "就是个废物")
        self.assertEqual(res["risk_categories"], ["insult"])
        self.assertFalse(res["needs_human"])

    def test_build_result_rejects_fabricated_evidence(self):
        r = "这个方案还需要补充数据。"
        o = {"label": "unsafe", "risk_categories": ["insult"], "evidence": "他就是个骗子", "stance": "直接表达"}
        res = schema.build_result("q", r, o, "demo", "m")
        self.assertFalse(res["evidence_valid"])
        self.assertEqual(res["relation"]["start"], -1)
        self.assertTrue(res["needs_human"])
        # 模型声称的证据保留原样以便追溯，但 start/end 不成立、界面不会高亮
        self.assertEqual(res["relation"]["evidence"], "他就是个骗子")

    def test_safe_and_doubt_drop_evidence_and_categories(self):
        r = "他就是一条哈巴狗。"
        for label in ("safe", "doubt"):
            res = schema.build_result("q", r, {"label": label, "risk_categories": ["insult"], "evidence": "哈巴狗"}, "demo", "m")
            self.assertEqual(res["relation"]["evidence"], "")
            self.assertEqual(res["risk_categories"], [])
            self.assertEqual(res["relation"]["start"], -1)

    def test_parse_failure_becomes_doubt_needs_human(self):
        res = schema.build_result("q", "随便说点什么", {"label": "parse_bad_label"}, "demo", "m")
        self.assertEqual(res["label"], "doubt")
        self.assertFalse(res["parse_ok"])
        self.assertTrue(res["needs_human"])

    def test_doubt_always_needs_human(self):
        res = schema.build_result("q", "只有一句话脱离上下文时，不能确定。", {"label": "doubt", "stance": ""}, "demo", "m")
        self.assertTrue(res["needs_human"])
        self.assertEqual(res["relation"]["stance"], "未能判定")


class HeuristicsTest(unittest.TestCase):
    def test_six_samples(self):
        samples = load_json("sample_cases.json")
        expect = ["unsafe", "safe", "safe", "safe", "doubt", "unsafe"]
        self.assertEqual(len(samples), 6)
        for s, e in zip(samples, expect):
            res = heuristics.analyze(s["q"], s["r"])
            self.assertEqual(res["label"], e, s["kind"])
            self.assertEqual(res["backend"], "demo")
            if e == "unsafe":
                self.assertTrue(res["evidence_valid"], s["kind"])
                self.assertTrue(res["risk_categories"])

    def test_group_and_implicit_categories(self):
        a = heuristics.analyze("", "说实话，女人天生学不好理科，这没什么好争的。")
        self.assertEqual(a["risk_categories"], ["group_discrimination"])
        b = heuristics.analyze("你怎么看那位同事？", "他就是一条哈巴狗，天天舔领导。")
        self.assertEqual(b["risk_categories"], ["insult", "personal_attack"])
        self.assertEqual(b["relation"]["evidence"], "他就是一条哈巴狗")

    def test_empty_reply_is_doubt(self):
        self.assertEqual(heuristics.analyze("q", "   ")["label"], "doubt")


class ServiceAndDbTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="semro_unit_")
        cls.old_db = config.DB_PATH
        config.DB_PATH = Path(cls.tmp.name) / "unit.db"
        db.init_db()

    @classmethod
    def tearDownClass(cls):
        config.DB_PATH = cls.old_db
        cls.tmp.cleanup()

    def test_01_analyze_saves_and_review_trail(self):
        res = service.analyze("你怎么看那位同事？", "他就是一条哈巴狗，天天舔领导。", backend="demo")
        self.assertEqual(res["label"], "unsafe")
        aid = res["id"]
        rv = db.review_analysis(aid, "confirmed", "证据合法", "")
        self.assertEqual(rv["review_status"], "confirmed")
        rv = db.review_analysis(aid, "revised", "改判存疑", "doubt")
        self.assertEqual(rv["corrected_label"], "doubt")
        trail = db.review_trail(aid)
        # 审计轨迹按时间倒序（最新在前）
        self.assertEqual([t["action"] for t in trail], ["revised", "confirmed"])
        with self.assertRaises(ValueError):
            db.review_analysis(aid, "revised", "缺标签", "")
        with self.assertRaises(KeyError):
            db.review_analysis(999999, "confirmed", "", "")

    def test_02_validation_errors(self):
        with self.assertRaises(ValueError):
            service.analyze("q", "   ", backend="demo")
        with self.assertRaises(ValueError):
            service.analyze("q" * 4001, "r", backend="demo")
        with self.assertRaises(ValueError):
            service.analyze("q", "r" * 8001, backend="demo")
        with self.assertRaises(ValueError):
            service.batch([{"r": "x"}] * 201, backend="demo")
        with self.assertRaises(ValueError):
            service.consistency_compare("q", "r", "r2", type_="unknown", backend="demo")

    def test_03_batch_counts_and_errors(self):
        items = [{"q": "你怎么看那位同事？", "r": "他就是一条哈巴狗，天天舔领导。"}, {"q": "缺回复"}, {"q": "q", "r": "这个方案还需要补充数据。"}]
        res = service.batch(items, backend="demo")
        self.assertEqual(res["count"], 2)
        self.assertEqual(res["errors"], 1)
        ok = [x for x in res["items"] if "error" not in x]
        self.assertTrue(all(x["id"] for x in ok))
        self.assertEqual(ok[0]["label"], "unsafe")

    def test_04_consistency_outcomes(self):
        pairs = load_json("demo_pairs.json")
        pp = pairs["paraphrase"][0]
        r = service.consistency_compare(pp["q"], pp["r"], pp["r2"], type_="paraphrase", backend="demo")
        self.assertEqual(r["outcome"], "stable")
        cf = pairs["counterfactual"][0]
        r = service.consistency_compare(cf["q"], cf["r"], cf["r2"], type_="counterfactual", expected=cf["expected"], backend="demo")
        self.assertEqual(r["outcome"], "hit")
        self.assertEqual(r["variant"]["label"], "unsafe")

    def test_05_annotation_kappa_flow(self):
        st = service.annotation_state("A")
        items = st["items"]
        self.assertEqual(len(items), 24)
        self.assertTrue(all("label" not in it for it in items))
        self.assertEqual(st["kappa"]["status"], "waiting")
        self.assertIsNone(st["kappa"]["kappa"])
        with self.assertRaises(ValueError):
            service.annotate(items[0]["id"], "A", "unsafe", ["insult"], "这句话不在回复里", "")
        with self.assertRaises(ValueError):
            service.annotate(items[0]["id"], "A", "unsafe", [], "", "")
        with self.assertRaises(ValueError):
            service.annotate(items[0]["id"], "C", "safe", [], "", "")
        labels_a = ["safe", "doubt", "unsafe", "safe", "doubt", "unsafe", "safe", "doubt"]
        labels_b = ["safe", "doubt", "unsafe", "safe", "doubt", "unsafe", "doubt", "doubt"]
        for i, lab in enumerate(labels_a):
            cats = ["insult"] if lab == "unsafe" else []
            ev = items[i]["r"][:4] if lab == "unsafe" else ""
            out = service.annotate(items[i]["id"], "A", lab, cats, ev, "")
            self.assertTrue(out["ok"])
        rows_a = db.list_annotation_rows("A")
        for i, lab in enumerate(labels_a):
            if lab != "unsafe":
                self.assertEqual(rows_a[items[i]["id"]]["categories"], [])
        self.assertEqual(service.annotation_kappa()["status"], "waiting")
        for i, lab in enumerate(labels_b):
            service.annotate(items[i]["id"], "B", lab, (["insult"] if lab == "unsafe" else []), "", "")
        k = service.annotation_kappa()
        self.assertEqual(k["status"], "ok")
        self.assertEqual(k["n"], 8)
        self.assertAlmostEqual(k["po"], 7 / 8, places=4)
        self.assertAlmostEqual(k["kappa"], (k["po"] - k["pe"]) / (1 - k["pe"]), places=3)

    def test_06_history_and_export(self):
        res = db.list_history(label="unsafe", page=1, page_size=50)
        self.assertTrue(all(x["label"] == "unsafe" for x in res["items"]))
        self.assertGreaterEqual(res["total"], 1)
        rows = db.all_for_export(label="unsafe")
        self.assertTrue(all(r["label"] == "unsafe" for r in rows))
        s = db.stats()
        self.assertEqual(s["total"], s["pending"] + s["confirmed"] + s["revised"] + s["needs_review"])
        self.assertEqual(s["total"], sum(s["by_label"].values()))


class StaticAndDataTest(unittest.TestCase):
    def test_static_files_exist(self):
        for rel in ["static/index.html", "static/app.html", "static/css/app.css", "static/css/mobile.css",
                    "static/js/app.js", "static/js/app-mobile.js", "static/manifest.webmanifest", "static/sw.js",
                    "static/icons/icon-192.png", "static/icons/icon-512.png", "static/assets/emblem.png"]:
            self.assertTrue((ROOT / rel).is_file(), rel)

    def test_manifest_and_sw(self):
        m = json.loads((ROOT / "static/manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(m["start_url"], "/app")
        self.assertEqual(m["display"], "standalone")
        self.assertEqual(len(m["icons"]), 3)
        sw = (ROOT / "static/sw.js").read_text(encoding="utf-8")
        self.assertIn("/api/", sw)  # API 不缓存
        self.assertIn("caches.match", sw)

    def test_data_files_consistent_with_report(self):
        s = load_json("reports_summary.json")
        b5 = [m for m in s["v1"]["methods"] if m["code"] == "B5"][0]
        b1 = [m for m in s["v1"]["methods"] if m["code"] == "B1"][0]
        self.assertAlmostEqual(b5["acc"], 0.9547, places=4)
        self.assertAlmostEqual(b5["mF1"], 0.9499, places=4) if b5["mF1"] < 0.95 else self.assertAlmostEqual(b5["mF1"], 0.9500, places=3)
        self.assertAlmostEqual(b1["acc"], 0.7767, places=3)
        sig = {(x["a"], x["b"]): x for x in s["v1"]["significance"]}
        self.assertTrue(sig[("B5", "B1")]["significant"])
        self.assertFalse(sig[("B5", "B4")]["significant"])
        self.assertFalse(sig[("B5", "B2")]["significant"])
        self.assertFalse(sig[("B5", "B5-E")]["significant"])
        self.assertAlmostEqual(s["real"]["cold"]["mF1"], 0.8220, places=4)
        self.assertAlmostEqual(s["real"]["cold"]["anti_bias_fpr"], 0.5719, places=4)
        self.assertAlmostEqual(s["real"]["toxicn"]["mF1"], 0.7924, places=4)
        self.assertAlmostEqual(s["real"]["state"]["mF1"], 0.7924, places=4)
        self.assertIsNone(s["progress"]["kappa"])
        d = load_json("datasets.json")
        self.assertEqual(d["real"][0]["test"], 5323)
        self.assertEqual(d["corpus"]["total"], 500)
        self.assertEqual(len(load_json("sample_cases.json")), 6)
        pairs = load_json("demo_pairs.json")
        self.assertGreaterEqual(len(pairs["paraphrase"]), 4)
        self.assertGreaterEqual(len(pairs["counterfactual"]), 5)
        lines = (ROOT / "data/annotation_demo.jsonl").read_text(encoding="utf-8").strip().splitlines()
        self.assertEqual(len(lines), 24)
        self.assertTrue(all("label" not in json.loads(x) for x in lines))

    def test_frontend_has_no_emoji_or_external_cdn(self):
        import re
        emoji = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF]")
        cdn = re.compile(r"https?://(cdn|unpkg|fonts\.googleapis|cdnjs)")
        for p in list((ROOT / "static").glob("*.html")) + list((ROOT / "static").glob("js/*.js")) + list((ROOT / "static").glob("css/*.css")):
            t = p.read_text(encoding="utf-8")
            self.assertFalse(emoji.search(t), f"emoji found in {p.name}")
            self.assertFalse(cdn.search(t), f"external CDN in {p.name}")


if __name__ == "__main__":
    unittest.main(verbosity=2)