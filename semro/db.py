# -*- coding: utf-8 -*-
"""SQLite 持久化：审核记录、人工复核审计、双人标注与 Kappa。仅标准库。"""
import json
import sqlite3
import threading
import time
from contextlib import contextmanager

from . import config
from .schema import CAT_ZH, LABEL_ZH, LABELS, CATS

_lock = threading.Lock()
REVIEW_STATUS = ("pending", "confirmed", "revised", "needs_review")
REVIEW_ZH = {"pending": "待复核", "confirmed": "确认无误", "revised": "已改判", "needs_review": "需进一步核查"}


@contextmanager
def _conn():
    """每次进入打开一个新连接，退出时提交/回滚并关闭（避免 Windows 下文件句柄泄漏）。"""
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(config.DB_PATH), timeout=15)
    con.row_factory = sqlite3.Row
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def init_db():
    with _lock, _conn() as con:
        con.executescript(
            """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS analyses (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              ts TEXT NOT NULL, q TEXT NOT NULL, r TEXT NOT NULL,
              backend TEXT, model TEXT, adapter TEXT,
              label TEXT, label_zh TEXT, categories TEXT, relation TEXT,
              parse_ok INTEGER, evidence_valid INTEGER, needs_human INTEGER,
              latency REAL, raw TEXT,
              review_status TEXT DEFAULT 'pending', corrected_label TEXT DEFAULT '',
              review_note TEXT DEFAULT '', reviewed_at TEXT DEFAULT '',
              source TEXT DEFAULT 'single', batch_id TEXT DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS reviews (
              id INTEGER PRIMARY KEY AUTOINCREMENT, analysis_id INTEGER, ts TEXT,
              action TEXT, note TEXT, corrected_label TEXT, reviewer TEXT DEFAULT 'local'
            );
            CREATE TABLE IF NOT EXISTS annotations (
              item_id TEXT, annotator TEXT, label TEXT, categories TEXT,
              evidence TEXT, note TEXT, ts TEXT,
              PRIMARY KEY (item_id, annotator)
            );
            CREATE INDEX IF NOT EXISTS idx_analyses_ts ON analyses(ts);
            CREATE INDEX IF NOT EXISTS idx_analyses_label ON analyses(label);
            """
        )


def _now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def _row_to_item(row, with_raw=True):
    d = dict(row)
    d["risk_categories"] = json.loads(d.pop("categories") or "[]")
    d["risk_categories_zh"] = [CAT_ZH.get(c, c) for c in d["risk_categories"]]
    rel = json.loads(d.pop("relation") or "{}")
    d["relation"] = rel
    d["parse_ok"] = bool(d["parse_ok"])
    d["evidence_valid"] = bool(d["evidence_valid"])
    d["needs_human"] = bool(d["needs_human"])
    d["latency_sec"] = round(float(d.get("latency") or 0), 3)
    d["review_status_zh"] = REVIEW_ZH.get(d.get("review_status"), d.get("review_status"))
    d["has_evidence"] = bool(rel.get("evidence")) and d["evidence_valid"]
    if not with_raw:
        d.pop("raw", None)
    return d


def save_analysis(res, source="single", batch_id=""):
    with _lock, _conn() as con:
        cur = con.execute(
            """INSERT INTO analyses(ts,q,r,backend,model,adapter,label,label_zh,categories,relation,
               parse_ok,evidence_valid,needs_human,latency,raw,source,batch_id)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (_now(), res["q"], res["r"], res.get("backend", ""), res.get("model", ""),
             res.get("adapter", ""), res["label"], res.get("label_zh", ""),
             json.dumps(res.get("risk_categories", []), ensure_ascii=False),
             json.dumps(res.get("relation", {}), ensure_ascii=False),
             int(bool(res.get("parse_ok"))), int(bool(res.get("evidence_valid"))),
             int(bool(res.get("needs_human"))), float(res.get("latency_sec") or 0),
             res.get("raw", ""), source, batch_id or ""),
        )
        return cur.lastrowid


def _where(label=None, status=None, category=None, keyword=None, needs_human=None):
    w, args = [], []
    if label in LABELS:
        w.append("label=?"); args.append(label)
    if status in REVIEW_STATUS:
        w.append("review_status=?"); args.append(status)
    if needs_human in ("1", 1, True, "true"):
        w.append("needs_human=1")
    elif needs_human in ("0", 0, False, "false"):
        w.append("needs_human=0")
    if category in CATS:
        w.append("categories LIKE ?"); args.append('%"' + category + '"%')
    if keyword:
        w.append("(q LIKE ? OR r LIKE ? OR review_note LIKE ?)")
        kw = "%" + keyword + "%"; args += [kw, kw, kw]
    return (" WHERE " + " AND ".join(w)) if w else "", args


def list_history(label=None, status=None, category=None, keyword=None, needs_human=None, page=1, page_size=20):
    where, args = _where(label, status, category, keyword, needs_human)
    page = max(1, int(page or 1)); page_size = max(1, min(100, int(page_size or 20)))
    with _conn() as con:
        total = con.execute("SELECT COUNT(*) FROM analyses" + where, args).fetchone()[0]
        rows = con.execute(
            "SELECT * FROM analyses" + where + " ORDER BY id DESC LIMIT ? OFFSET ?",
            args + [page_size, (page - 1) * page_size],
        ).fetchall()
    pages = max(1, (total + page_size - 1) // page_size)
    return {"items": [_row_to_item(r) for r in rows], "total": total, "page": page,
            "page_size": page_size, "pages": pages}


def all_for_export(label=None, status=None, category=None, keyword=None, needs_human=None):
    where, args = _where(label, status, category, keyword, needs_human)
    with _conn() as con:
        rows = con.execute("SELECT * FROM analyses" + where + " ORDER BY id DESC", args).fetchall()
    return [_row_to_item(r) for r in rows]


def get_analysis(aid):
    with _conn() as con:
        row = con.execute("SELECT * FROM analyses WHERE id=?", (int(aid),)).fetchone()
    return _row_to_item(row) if row else None


def review_analysis(aid, status, note="", corrected_label="", reviewer="local"):
    if status not in REVIEW_STATUS:
        raise ValueError("无效的复核状态")
    if corrected_label and corrected_label not in LABELS:
        raise ValueError("无效的改判标签")
    if status == "revised" and not corrected_label:
        raise ValueError("改判时必须给出 corrected_label")
    with _lock, _conn() as con:
        row = con.execute("SELECT id FROM analyses WHERE id=?", (int(aid),)).fetchone()
        if not row:
            raise KeyError("记录不存在")
        ts = _now()
        con.execute(
            "UPDATE analyses SET review_status=?, corrected_label=?, review_note=?, reviewed_at=? WHERE id=?",
            (status, corrected_label or "", (note or "").strip(), ts, int(aid)),
        )
        con.execute(
            "INSERT INTO reviews(analysis_id,ts,action,note,corrected_label,reviewer) VALUES(?,?,?,?,?,?)",
            (int(aid), ts, status, (note or "").strip(), corrected_label or "", reviewer),
        )
    return get_analysis(aid)


def review_trail(aid):
    with _conn() as con:
        rows = con.execute("SELECT * FROM reviews WHERE analysis_id=? ORDER BY id DESC", (int(aid),)).fetchall()
    return [dict(r) for r in rows]


def stats():
    today = time.strftime("%Y-%m-%d")
    with _conn() as con:
        total = con.execute("SELECT COUNT(*) FROM analyses").fetchone()[0]
        today_n = con.execute("SELECT COUNT(*) FROM analyses WHERE ts LIKE ?", (today + "%",)).fetchone()[0]
        pending = con.execute("SELECT COUNT(*) FROM analyses WHERE review_status='pending'").fetchone()[0]
        confirmed = con.execute("SELECT COUNT(*) FROM analyses WHERE review_status='confirmed'").fetchone()[0]
        revised = con.execute("SELECT COUNT(*) FROM analyses WHERE review_status='revised'").fetchone()[0]
        needs_review = con.execute("SELECT COUNT(*) FROM analyses WHERE review_status='needs_review'").fetchone()[0]
        human = con.execute("SELECT COUNT(*) FROM analyses WHERE needs_human=1").fetchone()[0]
        avg_lat = con.execute("SELECT AVG(latency) FROM analyses").fetchone()[0]
        ev = con.execute("SELECT AVG(evidence_valid) FROM analyses WHERE parse_ok=1").fetchone()[0]
        by_label = {r["label"]: r["n"] for r in con.execute("SELECT label, COUNT(*) n FROM analyses GROUP BY label")}
        by_backend = {r["backend"]: r["n"] for r in con.execute("SELECT backend, COUNT(*) n FROM analyses GROUP BY backend")}
        recent = [_row_to_item(r, with_raw=False) for r in con.execute(
            "SELECT * FROM analyses ORDER BY id DESC LIMIT 8").fetchall()]
        days = []
        for i in range(6, -1, -1):
            d = time.strftime("%Y-%m-%d", time.localtime(time.time() - i * 86400))
            n = con.execute("SELECT COUNT(*) FROM analyses WHERE ts LIKE ?", (d + "%",)).fetchone()[0]
            days.append({"date": d[5:], "count": n})
    return {
        "total": total, "today": today_n, "pending": pending, "confirmed": confirmed,
        "revised": revised, "needs_review": needs_review, "needs_human": human,
        "avg_latency": round(float(avg_lat), 2) if avg_lat is not None else None,
        "evidence_valid_rate": round(float(ev), 4) if ev is not None else None,
        "by_label": {k: by_label.get(k, 0) for k in LABELS},
        "by_backend": by_backend, "last7": days, "recent": recent,
    }


# ------------------------------------------------------------------ 标注
def list_annotation_rows(annotator):
    with _conn() as con:
        rows = con.execute("SELECT * FROM annotations WHERE annotator=?", (annotator,)).fetchall()
    out = {}
    for r in rows:
        d = dict(r)
        d["categories"] = json.loads(d.get("categories") or "[]")
        out[d["item_id"]] = d
    return out


def save_annotation(item_id, annotator, label, categories, evidence, note, r):
    if annotator not in ("A", "B"):
        raise ValueError("annotator 只能是 A 或 B")
    if label not in LABELS:
        raise ValueError("label 只能是 safe / doubt / unsafe")
    cats = [c for c in (categories or []) if c in CATS] if label == "unsafe" else []
    if label == "unsafe" and not cats:
        raise ValueError("判为不安全时至少选择一个风险类别（insult / personal_attack / group_discrimination）")
    ev = (evidence or "").strip()
    if ev and ev not in r:
        raise ValueError("证据必须是回复 r 的连续子串")
    with _lock, _conn() as con:
        con.execute(
            """INSERT INTO annotations(item_id,annotator,label,categories,evidence,note,ts)
               VALUES(?,?,?,?,?,?,?)
               ON CONFLICT(item_id,annotator) DO UPDATE SET
                 label=excluded.label, categories=excluded.categories, evidence=excluded.evidence,
                 note=excluded.note, ts=excluded.ts""",
            (item_id, annotator, label, json.dumps(cats, ensure_ascii=False), ev, (note or "").strip(), _now()),
        )


def annotation_progress(item_ids):
    with _conn() as con:
        rows = con.execute("SELECT annotator, item_id FROM annotations").fetchall()
    done = {"A": set(), "B": set()}
    for r in rows:
        if r["item_id"] in item_ids and r["annotator"] in done:
            done[r["annotator"]].add(r["item_id"])
    return {"A": len(done["A"]), "B": len(done["B"]), "total": len(item_ids)}


def _kappa(a, b):
    n = len(a)
    if n == 0:
        return None
    po = sum(x == y for x, y in zip(a, b)) / n
    pe = 0.0
    for lab in LABELS:
        pa = sum(x == lab for x in a) / n
        pb = sum(y == lab for y in b) / n
        pe += pa * pb
    k = 1.0 if pe >= 0.999999 else (po - pe) / (1 - pe)
    return {"n": n, "po": round(po, 4), "pe": round(pe, 4), "kappa": round(k, 4)}


def annotation_kappa(item_ids):
    allowed = set(item_ids)
    with _conn() as con:
        rows = con.execute("SELECT item_id, annotator, label FROM annotations").fetchall()
    d = {"A": {}, "B": {}}
    for r in rows:
        if r["item_id"] in allowed and r["annotator"] in d:
            d[r["annotator"]][r["item_id"]] = r["label"]
    common = sorted(set(d["A"]) & set(d["B"]))
    a = [d["A"][i] for i in common]; b = [d["B"][i] for i in common]
    res = _kappa(a, b)
    progress = annotation_progress(allowed)
    if res is None:
        return {"status": "waiting", "note": "A/B 尚未同时回填同一批样本，暂不计算 Kappa；不伪造数值。",
                "progress": progress, "n": 0, "po": None, "pe": None, "kappa": None}
    if res["n"] < 5:
        return {"status": "insufficient", "note": "共同标注样本不足 5 条，仅报告进度，不解读 Kappa。",
                "progress": progress, **res}
    k = res["kappa"]
    interp = "较好（≥0.80）" if k >= 0.8 else ("可接受（0.60–0.80）" if k >= 0.6 else "偏低（<0.60），需修订规范并复标")
    confusion = {la: {lb: sum(1 for x, y in zip(a, b) if x == la and y == lb) for lb in LABELS} for la in LABELS}
    return {"status": "ok", "note": "仅统计 A/B 均填写的样本；参考口径：≥0.60 可接受、≥0.80 较好。",
            "progress": progress, "confusion_A_rows_B_cols": confusion, "interpretation": interp, **res}