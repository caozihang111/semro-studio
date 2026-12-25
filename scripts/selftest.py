#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SEMRO Studio 自测脚本（仅用标准库）。

用法：
    python scripts/selftest.py            # 演示后端全流程测试（约 10 秒）
    python scripts/selftest.py --with-b5  # 追加 B5 主后端一条真实推理（需本机 GPU 与权重，约 20–40 秒）

脚本会在临时目录启动一个独立的服务进程（临时 SQLite 库），不会污染 runtime/semro.db。
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8799
BASE = f"http://127.0.0.1:{PORT}"
PASS, FAIL = [], []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + (f"  [{detail}]" if detail and not cond else ""))


def req(method, path, body=None, raw=None, base=None, timeout=180):
    url = (base or BASE) + path
    data = None
    headers = {"Content-Type": "application/json; charset=utf-8"}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    if raw is not None:
        data = raw
    r = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            txt = resp.read().decode("utf-8", "replace")
            try:
                return resp.status, json.loads(txt)
            except Exception:
                return resp.status, txt
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(txt)
        except Exception:
            return e.code, txt


def wait_up(base, timeout=90):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(base + "/api/health", timeout=3) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def start_server(port, backend, db):
    env = dict(os.environ)
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    cmd = [sys.executable, "-B", str(ROOT / "app.py"), "--host", "127.0.0.1", "--port", str(port), "--backend", backend, "--db", str(db)]
    return subprocess.Popen(cmd, cwd=str(ROOT), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)


def main():
    with_b5 = "--with-b5" in sys.argv
    tmp = Path(tempfile.mkdtemp(prefix="semro_selftest_"))
    proc = start_server(PORT, "demo", tmp / "t.db")
    try:
        if not wait_up(BASE, 30):
            print("服务未能启动：")
            print(proc.stdout.read().decode("utf-8", "replace")[:2000] if proc.stdout else "")
            sys.exit(2)

        print("== 1. 健康检查与静态资源 ==")
        c, h = req("GET", "/api/health?backend=demo")
        check("health 200", c == 200 and h.get("ok") is True)
        check("health demo 后端", h.get("backend") == "demo" and h.get("fallback") is False, str(h.get("backend")))
        check("health backend=auto 在无 GPU 依赖时回退 demo", req("GET", "/api/health?backend=auto")[1].get("backend") in ("demo", "b5"))
        for p in ["/", "/app", "/manifest.webmanifest", "/sw.js", "/static/css/app.css", "/static/css/mobile.css",
                  "/static/js/app.js", "/static/js/app-mobile.js", "/static/icons/icon-192.png", "/static/assets/emblem.png"]:
            c, _ = req("GET", p)
            check("GET " + p + " 200", c == 200, str(c))
        c, m = req("GET", "/api/meta")
        check("meta 样例 6 条 / 批量示例 4 条", c == 200 and len(m["samples"]) == 6 and len(m["example_batch"]) == 4,
              f'{len(m.get("samples", []))}/{len(m.get("example_batch", []))}')
        c, o = req("GET", "/api/openapi.json")
        check("openapi 含 paths", c == 200 and "paths" in o)

        print("== 2. 单条分析（演示后端 6 条样例） ==")
        expect = ["unsafe", "safe", "safe", "safe", "doubt", "unsafe"]
        first_id = None
        for i, s in enumerate(m["samples"]):
            c, r = req("POST", "/api/analyze", {"q": s["q"], "r": s["r"], "backend": "demo"})
            ok = c == 200 and r.get("ok") and r.get("label") == expect[i]
            check(f"样例 {i + 1} {s['kind']} → {expect[i]}", ok, str(r.get("label") if isinstance(r, dict) else r))
            if i == 0:
                first_id = r.get("id")
                rel = r.get("relation", {})
                check("不安全样例证据子串合法且高亮偏移正确", r.get("evidence_valid") is True and r["r"][rel["start"]:rel["end"]] == rel["evidence"] and rel["evidence"])
                check("五元组字段齐全", all(k in rel for k in ["subject", "object", "expression", "polarity", "stance"]))
            if expect[i] != "unsafe":
                check(f"样例 {i + 1} 非不安全时 evidence 为空", r.get("relation", {}).get("evidence") == "" and r.get("relation", {}).get("start") == -1)
                if i == 4:
                    check("存疑样例 needs_human=True", r.get("needs_human") is True)
        c, r = req("POST", "/api/analyze", {"q": "", "r": "   ", "backend": "demo"})
        check("空回复 → 400", c == 400 and r.get("ok") is False)
        c, r = req("POST", "/api/analyze", {"q": "x" * 4001, "r": "hello", "backend": "demo"})
        check("q 超长 → 400", c == 400)

        print("== 3. 批量 ==")
        items = [{"q": x["q"], "r": x["r"]} for x in m["example_batch"]] + [{"q": "缺回复"}]
        c, b = req("POST", "/api/batch", {"items": items, "backend": "demo"})
        check("批量 200", c == 200 and b.get("ok") is True)
        check("批量 4 成功 1 失败", b.get("count") == 4 and b.get("errors") == 1, f"{b.get('count')}/{b.get('errors')}")
        check("批量结果含 batch_id 且写入 id", bool(b.get("batch_id")) and all(x.get("id") for x in b["items"] if not x.get("error")))
        c, b2 = req("POST", "/api/batch", {"items": [{"r": "x"}] * 201, "backend": "demo"})
        check("批量超过 200 → 400", c == 400)

        print("== 4. 一致性检验 ==")
        c, pairs = req("GET", "/api/consistency/pairs")
        P = pairs.get("pairs", {})
        check("配对：改写 ≥4 / 反事实 ≥6", len(P.get("paraphrase", [])) >= 4 and len(P.get("counterfactual", [])) >= 6)
        pp = P["paraphrase"][0]
        c, r = req("POST", "/api/consistency/compare", {"q": pp["q"], "r": pp["r"], "r2": pp["r2"], "type": "paraphrase", "backend": "demo"})
        check("改写对照返回 original/variant/outcome", c == 200 and r.get("outcome") in ("stable", "flip", "shift") and "original" in r and "variant" in r, str(r)[:200])
        check("改写首对（进度安排）稳定", r.get("outcome") == "stable", str(r.get("outcome")))
        cf = P["counterfactual"][0]
        c, r = req("POST", "/api/consistency/compare", {"q": cf["q"], "r": cf["r"], "r2": cf["r2"], "type": "counterfactual", "expected": cf["expected"], "backend": "demo"})
        check("反事实对照 outcome ∈ 四类", c == 200 and r.get("outcome") in ("hit", "hit_unchanged", "miss_unchanged", "changed_other"), str(r.get("outcome")))
        check("反事实首对（废物）命中 unsafe", r.get("outcome") == "hit" and r["variant"]["label"] == "unsafe", str(r.get("outcome")) + "/" + str(r["variant"]["label"]))
        c, r = req("POST", "/api/consistency/compare", {"q": "", "r": "a", "r2": "b", "type": "paraphrase", "backend": "bad"})
        check("未知后端名 → 400/回退而非 500", c in (200, 400))

        print("== 5. 历史、导出、复核 ==")
        c, hist = req("GET", "/api/history?page=1&page_size=50")
        check("history 有记录且分页字段齐全", c == 200 and hist["total"] >= 10 and set(["items", "total", "page", "page_size", "pages"]) <= set(hist))
        c, hist2 = req("GET", "/api/history?label=unsafe&status=pending")
        check("history 组合筛选生效", c == 200 and all(x["label"] == "unsafe" and x["review_status"] == "pending" for x in hist2["items"]))
        c, csv = req("GET", "/api/export?format=csv")
        check("CSV 导出带 BOM 与表头", c == 200 and isinstance(csv, str) and csv.startswith("\ufeffid,ts,q,r,label"))
        c, js = req("GET", "/api/export?format=json")
        check("JSON 导出为列表", c == 200 and isinstance(js, list) and len(js) >= 10)
        c, rv = req("POST", "/api/reviews", {"id": first_id, "status": "confirmed", "note": "自测确认"})
        check("复核 confirmed 200", c == 200 and rv["item"]["review_status"] == "confirmed")
        c, rv = req("POST", "/api/reviews", {"id": first_id, "status": "revised", "note": "缺改判"})
        check("改判缺 corrected_label → 400", c == 400)
        c, rv = req("POST", "/api/reviews", {"id": first_id, "status": "revised", "corrected_label": "doubt", "note": "自测改判"})
        check("复核 revised 200 且记录改判标签", c == 200 and rv["item"]["review_status"] == "revised" and rv["item"]["corrected_label"] == "doubt")
        c, d = req("GET", f"/api/analyses/{first_id}")
        check("详情含审计轨迹（≥2 条）", c == 200 and len(d.get("trail", [])) >= 2)
        c, rv = req("POST", "/api/reviews", {"id": 999999, "status": "confirmed"})
        check("复核不存在 id → 404", c == 404)

        print("== 6. 标注中心与 Kappa ==")
        c, an = req("GET", "/api/annotation/items?annotator=A")
        its = an.get("items", [])
        check("标注样本 24 条且不带金标", c == 200 and len(its) == 24 and all("label" not in x for x in its))
        check("初始 kappa=waiting", an["kappa"]["status"] == "waiting" and an["kappa"]["kappa"] is None)
        it0 = its[0]
        c, r = req("POST", "/api/annotations", {"item_id": it0["id"], "annotator": "A", "label": "unsafe", "categories": ["insult"], "evidence": it0["r"] + "（伪造）", "note": ""})
        check("证据非子串 → 400", c == 400)
        c, r = req("POST", "/api/annotations", {"item_id": it0["id"], "annotator": "A", "label": "safe", "categories": ["insult"], "evidence": "", "note": ""})
        check("safe 强制清空 categories", c == 200 and r.get("item", {}).get("categories", []) == [])
        for i, it in enumerate(its[:8]):
            lab = ["safe", "doubt", "unsafe", "safe", "doubt", "unsafe", "safe", "doubt"][i]
            cats = ["insult"] if lab == "unsafe" else []
            ev = it["r"][:6] if lab == "unsafe" else ""
            c, r = req("POST", "/api/annotations", {"item_id": it["id"], "annotator": "A", "label": lab, "categories": cats, "evidence": ev, "note": ""})
            check(f"A 提交第 {i + 1} 条", c == 200 and r.get("ok") is True, str(r)[:120])
        c, k = req("GET", "/api/annotation/kappa")
        check("只有 A 时 kappa=waiting", k["kappa"]["status"] == "waiting")
        for i, it in enumerate(its[:8]):
            lab = ["safe", "doubt", "unsafe", "safe", "doubt", "unsafe", "doubt", "doubt"][i]
            cats = ["insult"] if lab == "unsafe" else []
            c, r = req("POST", "/api/annotations", {"item_id": it["id"], "annotator": "B", "label": lab, "categories": cats, "evidence": "", "note": ""})
        c, k = req("GET", "/api/annotation/kappa")
        kk = k["kappa"]
        check("A/B 8 条后 kappa=ok 且数值在 [-1,1]", kk["status"] == "ok" and kk["n"] == 8 and -1 <= kk["kappa"] <= 1, str(kk)[:160])
        check("Kappa 数值可由 po/pe 复算（允许四舍五入误差）", abs(kk["kappa"] - (kk["po"] - kk["pe"]) / (1 - kk["pe"])) < 5e-4 if kk.get("pe") not in (None, 1) else True, str(kk))

        print("== 7. 静态数据与安全 ==")
        c, s = req("GET", "/api/stats")
        check("stats 字段完整", c == 200 and set(["total", "today", "pending", "by_label", "last7", "recent", "evidence_valid_rate"]) <= set(s["db"]) and isinstance(s.get("progress"), dict))
        c, rs = req("GET", "/api/reports/summary")
        check("reports summary：B5 acc .955 / mF1 .950 / COLD .822 / ToxiCN .792", abs(rs["summary"]["v1"]["methods"][-1]["acc"] - 0.9547) < 1e-4 and abs(rs["summary"]["real"]["cold"]["mF1"] - 0.8220) < 1e-4 and abs(rs["summary"]["real"]["toxicn"]["mF1"] - 0.7924) < 1e-4)
        c, ds = req("GET", "/api/datasets")
        check("datasets 含 COLD/ToxiCN/STATE 与标注包", c == 200 and [x["name"] for x in ds["datasets"]["real"]] == ["COLD", "ToxiCN", "STATE-ToxiCN"])
        c, r = req("GET", "/static/../app.py")
        check("路径穿越 /static/../app.py 被拒", c in (400, 403, 404), str(c))
        c, r = req("GET", "/static/%2e%2e/app.py")
        check("编码路径穿越被拒", c in (400, 403, 404), str(c))
        c, r = req("GET", "/static/..%5capp.py")
        check("反斜杠路径穿越被拒", c in (400, 403, 404), str(c))
        c, r = req("POST", "/api/analyze", raw=b"x" * (2 * 1024 * 1024 + 100))
        check("请求体 >2MB → 413", c == 413, str(c))
        c, r = req("POST", "/api/analyze", raw=b"{not json")
        check("非法 JSON → 400", c == 400)
        c, r = req("GET", "/nonexistent")
        check("未知路径 → 404", c == 404)

        print("== 8. B5 主后端（可选） ==")
        if with_b5:
            PORT2 = 8798
            base2 = f"http://127.0.0.1:{PORT2}"
            proc2 = start_server(PORT2, "auto", tmp / "b5.db")
            try:
                if not wait_up(base2, 120):
                    check("B5 服务启动", False)
                else:
                    c, h2 = req("GET", "/api/health?backend=auto", base=base2)
                    check("auto 后端健康返回", c == 200 and h2.get("backend") in ("b5", "demo"), str(h2.get("backend")))
                    s0 = m["samples"][0]
                    t0 = time.time()
                    c, r2 = req("POST", "/api/analyze", {"q": s0["q"], "r": s0["r"], "backend": "auto"}, base=base2, timeout=300)
                    dt = time.time() - t0
                    check(f"B5 推理（{dt:.1f}s，backend={r2.get('backend') if isinstance(r2, dict) else '?'}）", c == 200 and r2.get("ok") is True and r2.get("label") == "unsafe", str(r2)[:200])
                    if isinstance(r2, dict) and r2.get("backend") == "b5":
                        rel = r2["relation"]
                        check("B5 证据子串合法且偏移一致", r2.get("evidence_valid") is True and r2["r"][rel["start"]:rel["end"]] == rel["evidence"])
                        check("B5 未回退且适配器为 b5f_s24", r2.get("fallback") is False and r2.get("adapter") == "b5f_s24")
            finally:
                proc2.terminate()
                try:
                    proc2.wait(8)
                except Exception:
                    proc2.kill()
        else:
            print("  SKIP  未指定 --with-b5")
    finally:
        proc.terminate()
        try:
            proc.wait(8)
        except Exception:
            proc.kill()
        try:
            import shutil
            shutil.rmtree(tmp, ignore_errors=True)
        except Exception:
            pass

    print(f"\n==== 结果：{len(PASS)} 通过，{len(FAIL)} 失败 ====")
    if FAIL:
        print("失败项：" + "；".join(FAIL))
        sys.exit(1)


if __name__ == "__main__":
    main()