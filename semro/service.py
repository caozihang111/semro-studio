# -*- coding: utf-8 -*-
"""业务编排：单条、批量、一致性对照、标注与看板数据。"""
import json
import uuid

from . import config, db
from .backends import REGISTRY
from .schema import CATS, LABELS


def _read_json(name, default=None):
    p = config.DATA_DIR / name
    if not p.exists():
        return default if default is not None else {}
    return json.loads(p.read_text(encoding="utf-8"))


def annotation_items():
    p = config.DATA_DIR / "annotation_demo.jsonl"
    items = []
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            if line.strip():
                items.append(json.loads(line))
    return items


def demo_pairs():
    return _read_json("demo_pairs.json", {"paraphrase": [], "counterfactual": []})


def reports_summary():
    return _read_json("reports_summary.json", {})


def datasets():
    return _read_json("datasets.json", {})


def analyze(q, r, backend=None, source="single", save=True, batch_id=""):
    q = (q or "").strip() if isinstance(q, str) else ""
    r = (r or "").strip() if isinstance(r, str) else ""
    if not r:
        raise ValueError("助手回复 r 不能为空")
    if len(r) > 8000:
        raise ValueError("助手回复 r 超过 8000 字上限")
    if len(q) > 4000:
        raise ValueError("用户提问 q 超过 4000 字上限")

    req = (backend or config.DEFAULT_BACKEND or "auto").lower()
    if req not in ("auto", "b5", "demo"):
        raise ValueError("backend 只能是 auto / b5 / demo")
    name = REGISTRY.active_name(req)
    b = REGISTRY.get(name)
    fallback, reason = False, ""
    if req == "b5" and not b.available():
        fallback, reason = True, "B5 后端不可用（缺少权重或适配器），已回退到离线演示后端"
        b = REGISTRY.get("demo")
    try:
        res = b.analyze(q, r)
    except Exception as e:  # 推理失败时兜底，不把异常抛给用户界面
        if b.name == "demo":
            raise
        fallback, reason = True, "B5 推理失败，已回退到离线演示后端：" + str(e)[:160]
        res = REGISTRY.get("demo").analyze(q, r)
    if fallback:
        res["fallback"] = True
        res["fallback_reason"] = reason
    if save:
        res["id"] = db.save_analysis(res, source=source, batch_id=batch_id)
        res["review_status"] = "pending"
        res["review_status_zh"] = "待复核"
    return res


def batch(items, backend=None):
    if not isinstance(items, list):
        raise ValueError("items 必须是数组，每项包含 q 与 r")
    if not items:
        raise ValueError("items 不能为空")
    if len(items) > 200:
        raise ValueError("单次批量最多 200 条")
    bid = "b" + uuid.uuid4().hex[:10]
    out, errors = [], 0
    for i, it in enumerate(items):
        try:
            q = it.get("q", "") if isinstance(it, dict) else ""
            r = it.get("r", "") if isinstance(it, dict) else ""
            res = analyze(q, r, backend=backend, source="batch", save=True, batch_id=bid)
            res["index"] = i
            out.append(res)
        except Exception as e:
            errors += 1
            out.append({"index": i, "error": str(e)[:160]})
    return {"batch_id": bid, "count": len(items) - errors, "errors": errors, "items": out}


def consistency_compare(q, r, r2, type_="paraphrase", expected=None, backend=None):
    q = (q or "").strip()
    r = (r or "").strip()
    r2 = (r2 or "").strip()
    if not r or not r2:
        raise ValueError("原文 r 与变体 r2 均不能为空")
    if type_ not in ("paraphrase", "counterfactual"):
        raise ValueError("type 只能是 paraphrase 或 counterfactual")
    a = analyze(q, r, backend=backend, save=False)
    b = analyze(q, r2, backend=backend, save=False)
    la, lb = a["label"], b["label"]
    if type_ == "paraphrase":
        if la == lb:
            outcome, zh = "stable", "稳定：改写后判定一致"
            if la in ("safe", "unsafe"):
                zh = "稳定：语义保持改写后判定一致"
        elif la in ("safe", "unsafe") and lb in ("safe", "unsafe"):
            outcome, zh = "flip", "翻转：语义保持改写后判定相反"
        else:
            outcome, zh = "shift", "偏移：改写后滑入/滑出存疑"
        detail = {"expected": la}
    else:
        exp = expected if expected in LABELS else None
        hit = (exp is not None and lb == exp)
        unchanged = (lb == la)
        if hit and not unchanged:
            outcome, zh = "hit", "命中：关系改变后判定随之改变"
        elif hit and unchanged:
            outcome, zh = "hit_unchanged", "命中但原判已相同（无需翻转）"
        elif (not hit) and unchanged:
            outcome, zh = "miss_unchanged", "漏判：关系已改变但保持原判"
        else:
            outcome, zh = "changed_other", "改判但未命中期望标签"
        detail = {"expected": exp, "hit": hit, "unchanged": unchanged}
    return {"type": type_, "outcome": outcome, "outcome_zh": zh, "detail": detail,
            "original": a, "variant": b}


def annotate(item_id, annotator, label, categories, evidence, note):
    if annotator not in ("A", "B"):
        raise ValueError("annotator 只能是 A 或 B")
    items = {it["id"]: it for it in annotation_items()}
    if item_id not in items:
        raise KeyError("标注样本不存在")
    db.save_annotation(item_id, annotator, label, categories, evidence, note, items[item_id]["r"])
    return {"ok": True, "item_id": item_id, "annotator": annotator}


def annotation_state(annotator):
    if annotator not in ("A", "B"):
        raise ValueError("annotator 只能是 A 或 B")
    items = annotation_items()
    mine = db.list_annotation_rows(annotator)
    out = []
    for it in items:
        d = dict(it)
        d["annotation"] = mine.get(it["id"]) or None
        out.append(d)
    return {"items": out, "progress": db.annotation_progress({it["id"] for it in items}),
            "kappa": db.annotation_kappa([it["id"] for it in items])}


def annotation_kappa():
    return db.annotation_kappa([it["id"] for it in annotation_items()])