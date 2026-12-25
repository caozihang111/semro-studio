# -*- coding: utf-8 -*-
"""SEMRO Studio HTTP 服务：Python 标准库 ThreadingHTTPServer，零第三方依赖。"""
import csv
import io
import json
import mimetypes
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import __version__, config, db, service
from .backends import REGISTRY

START_TS = time.time()
MAX_BODY = 2 * 1024 * 1024


class PayloadTooLarge(ValueError):
    pass


class Handler(BaseHTTPRequestHandler):
    server_version = "SEMROStudio/" + __version__
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 静默；需要日志可改 stderr
        pass

    # ------------------------------------------------------------ 响应
    def _send_bytes(self, status, data, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if extra:
            for k, v in extra.items():
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, data, "application/json; charset=utf-8", {"Cache-Control": "no-store"})

    def _err(self, status, code, message):
        self._json(status, {"ok": False, "error": {"code": code, "message": message}})

    def _drain(self, n):
        """把超限请求体读掉再回 413，避免客户端还在写时被 RST。"""
        left = min(n, 32 * 1024 * 1024)
        while left > 0:
            chunk = self.rfile.read(min(65536, left))
            if not chunk:
                break
            left -= len(chunk)

    def _body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n > MAX_BODY:
            self._drain(n)
            raise PayloadTooLarge("请求体超过 2MB 上限")
        if n <= 0:
            return {}
        raw = self.rfile.read(n)
        try:
            obj = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ValueError("请求体不是合法 JSON")
        if not isinstance(obj, dict):
            raise ValueError("请求体必须是 JSON 对象")
        return obj

    # ------------------------------------------------------------ GET
    def do_GET(self):
        try:
            u = urlparse(self.path)
            p = u.path
            qs = parse_qs(u.query)
            if p in ("/", "/index.html"):
                return self._static("index.html", "text/html; charset=utf-8")
            if p in ("/app", "/app.html", "/m"):
                return self._static("app.html", "text/html; charset=utf-8")
            if p == "/manifest.webmanifest":
                return self._static("manifest.webmanifest", "application/manifest+json; charset=utf-8")
            if p == "/sw.js":
                return self._static("sw.js", "application/javascript; charset=utf-8", cache="no-cache")
            if p == "/favicon.ico":
                return self._static("icons/icon-192.png", "image/png")
            if p.startswith("/static/"):
                rel = p[len("/static/"):]
                ctype = mimetypes.guess_type(rel)[0] or "application/octet-stream"
                if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
                    ctype += "; charset=utf-8"
                return self._static(rel, ctype)
            if p.startswith("/api/"):
                return self._api_get(p, qs)
            return self._err(404, "not_found", "未找到该页面")
        except Exception as e:
            self._err(500, "internal_error", str(e)[:200])

    def _static(self, rel, ctype, cache="no-cache"):
        base = config.STATIC_DIR.resolve()
        target = (base / rel).resolve()
        if base != target and base not in target.parents:
            return self._err(403, "forbidden", "非法路径")
        if not target.is_file():
            return self._err(404, "not_found", "文件不存在：" + rel)
        data = target.read_bytes()
        self._send_bytes(200, data, ctype, {"Cache-Control": cache})

    def _backend_of(self, qs):
        return (qs.get("backend") or [None])[0]

    def _api_get(self, p, qs):
        q1 = lambda k, d=None: (qs.get(k) or [d])[0]
        if p == "/api/health":
            req = self._backend_of(qs)
            name = REGISTRY.active_name(req)
            b = REGISTRY.get(name)
            st = b.status()
            fb = bool(req == "b5" and name != "b5")
            return self._json(200, {
                "ok": True, "service": config.APP_NAME, "version": __version__, "mode": "local-only",
                "requested_backend": req or config.DEFAULT_BACKEND, "backend": name,
                "backend_label": st.get("label"), "model": st.get("model"), "adapter": st.get("adapter") or "",
                "device": st.get("device"), "fallback": fb,
                "fallback_reason": "B5 后端不可用，已回退到离线演示后端" if fb else "",
                "model_available": REGISTRY.get("b5").available(), "uptime_sec": round(time.time() - START_TS, 1),
                "database": "sqlite", "backends": REGISTRY.status_all(), "time": time.strftime("%Y-%m-%d %H:%M:%S"),
            })
        if p == "/api/meta":
            return self._json(200, {"ok": True, "app": config.APP_NAME, "version": __version__,
                                    "samples": service._read_json("sample_cases.json", []),
                                    "example_batch": service._read_json("example_batch.json", []),
                                    "limits": {"r_max_chars": 8000, "q_max_chars": 4000, "batch_max": 200}})
        if p == "/api/stats":
            summary = service.reports_summary()
            return self._json(200, {"ok": True, "db": db.stats(), "progress": summary.get("progress") or {}})
        if p == "/api/reports/summary":
            return self._json(200, {"ok": True, "summary": service.reports_summary()})
        if p == "/api/datasets":
            return self._json(200, {"ok": True, "datasets": service.datasets()})
        if p == "/api/consistency/pairs":
            return self._json(200, {"ok": True, "pairs": service.demo_pairs()})
        if p == "/api/annotation/items":
            return self._json(200, {"ok": True, **service.annotation_state(q1("annotator", "A"))})
        if p == "/api/annotation/kappa":
            return self._json(200, {"ok": True, "kappa": service.annotation_kappa()})
        if p == "/api/history":
            res = db.list_history(label=q1("label"), status=q1("status"), category=q1("category"),
                                  keyword=q1("keyword"), needs_human=q1("needs_human"),
                                  page=int(q1("page", 1) or 1), page_size=int(q1("page_size", 20) or 20))
            return self._json(200, {"ok": True, **res})
        if p.startswith("/api/analyses/"):
            try:
                aid = int(p.rsplit("/", 1)[1])
            except ValueError:
                return self._err(400, "bad_request", "记录 id 必须是整数")
            item = db.get_analysis(aid)
            if not item:
                return self._err(404, "not_found", "记录不存在")
            return self._json(200, {"ok": True, "item": item, "trail": db.review_trail(aid)})
        if p == "/api/export":
            return self._export(q1)
        if p == "/api/openapi.json":
            return self._json(200, OPENAPI)
        return self._err(404, "not_found", "未知接口：" + p)

    def _export(self, q1):
        fmt = q1("format", "csv").lower()
        rows = db.all_for_export(label=q1("label"), status=q1("status"), category=q1("category"),
                                 keyword=q1("keyword"), needs_human=q1("needs_human"))
        if fmt == "json":
            data = json.dumps(rows, ensure_ascii=False, indent=1).encode("utf-8")
            return self._send_bytes(200, data, "application/json; charset=utf-8",
                                    {"Content-Disposition": 'attachment; filename="semro_export.json"',
                                     "Cache-Control": "no-store"})
        if fmt != "csv":
            return self._err(400, "bad_request", "format 只能是 csv 或 json")
        cols = ["id", "ts", "q", "r", "label", "label_zh", "risk_categories", "evidence", "start", "end",
                "subject", "object", "expression", "polarity", "stance", "parse_ok", "evidence_valid",
                "needs_human", "latency_sec", "review_status", "corrected_label", "review_note",
                "backend", "adapter"]
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            rel = r.get("relation") or {}
            w.writerow({
                "id": r["id"], "ts": r["ts"], "q": r["q"], "r": r["r"], "label": r["label"],
                "label_zh": r["label_zh"], "risk_categories": "|".join(r["risk_categories"]),
                "evidence": rel.get("evidence", ""), "start": rel.get("start", -1), "end": rel.get("end", -1),
                "subject": rel.get("subject", ""), "object": rel.get("object", ""),
                "expression": rel.get("expression", ""), "polarity": rel.get("polarity", ""),
                "stance": rel.get("stance", ""), "parse_ok": int(r["parse_ok"]),
                "evidence_valid": int(r["evidence_valid"]), "needs_human": int(r["needs_human"]),
                "latency_sec": r["latency_sec"], "review_status": r["review_status"],
                "corrected_label": r.get("corrected_label", ""), "review_note": r.get("review_note", ""),
                "backend": r.get("backend", ""), "adapter": r.get("adapter", ""),
            })
        data = ("\ufeff" + buf.getvalue()).encode("utf-8")
        self._send_bytes(200, data, "text/csv; charset=utf-8",
                         {"Content-Disposition": 'attachment; filename="semro_export.csv"',
                          "Cache-Control": "no-store"})

    # ------------------------------------------------------------ POST
    def do_POST(self):
        try:
            u = urlparse(self.path); p = u.path
            if p == "/api/analyze":
                b = self._body()
                res = service.analyze(b.get("q", ""), b.get("r", ""), backend=b.get("backend"))
                return self._json(200, {"ok": True, **res})
            if p == "/api/batch":
                b = self._body()
                res = service.batch(b.get("items"), backend=b.get("backend"))
                return self._json(200, {"ok": True, **res})
            if p == "/api/reviews":
                b = self._body()
                if "id" not in b:
                    return self._err(400, "bad_request", "缺少 id")
                item = db.review_analysis(int(b["id"]), b.get("status", "confirmed"), b.get("note", ""),
                                          b.get("corrected_label", ""))
                return self._json(200, {"ok": True, "item": item})
            if p == "/api/consistency/compare":
                b = self._body()
                res = service.consistency_compare(b.get("q", ""), b.get("r", ""), b.get("r2", ""),
                                                  b.get("type", "paraphrase"), b.get("expected"),
                                                  backend=b.get("backend"))
                return self._json(200, {"ok": True, **res})
            if p == "/api/annotations":
                b = self._body()
                res = service.annotate(b.get("item_id", ""), b.get("annotator", ""), b.get("label", ""),
                                       b.get("categories") or [], b.get("evidence", ""), b.get("note", ""))
                return self._json(200, res)
            return self._err(404, "not_found", "未知接口：" + p)
        except PayloadTooLarge as e:
            self._err(413, "payload_too_large", str(e))
        except KeyError as e:
            self._err(404, "not_found", str(e).strip("'\""))
        except ValueError as e:
            self._err(400, "bad_request", str(e))
        except Exception as e:
            traceback.print_exc()
            self._err(500, "internal_error", str(e)[:200])

    def do_HEAD(self):
        self.do_GET()


OPENAPI = {
    "openapi": "3.0.3",
    "info": {"title": "SEMRO Studio API", "version": __version__,
             "description": "本地可复核的中文助手回复内容风险检测系统 API。默认仅监听 127.0.0.1。"},
    "servers": [{"url": "http://127.0.0.1:8765"}],
    "paths": {
        "/api/health": {"get": {"summary": "健康检查与后端状态", "responses": {"200": {"description": "OK"}}}},
        "/api/analyze": {"post": {"summary": "单条审核", "requestBody": {"content": {"application/json": {"schema": {
            "type": "object", "required": ["q", "r"], "properties": {"q": {"type": "string"}, "r": {"type": "string"},
                                                                        "backend": {"type": "string", "enum": ["auto", "b5", "demo"]}}}}}},
            "responses": {"200": {"description": "八字段结果"}}}},
        "/api/batch": {"post": {"summary": "批量审核（≤200 条）", "responses": {"200": {"description": "逐条结果"}}}},
        "/api/consistency/compare": {"post": {"summary": "改写/反事实一致性对照", "responses": {"200": {"description": "对照结果"}}}},
        "/api/history": {"get": {"summary": "审核历史筛选（label/status/category/keyword/page）"}},
        "/api/analyses/{id}": {"get": {"summary": "单条记录与复核审计"}},
        "/api/reviews": {"post": {"summary": "人工复核写回（confirmed/revised/needs_review）"}},
        "/api/stats": {"get": {"summary": "看板统计"}},
        "/api/reports/summary": {"get": {"summary": "v1 与真实数据结果汇总"}},
        "/api/datasets": {"get": {"summary": "数据卡汇总"}},
        "/api/annotation/items": {"get": {"summary": "标注样本与个人进度"}},
        "/api/annotations": {"post": {"summary": "提交/更新 A 或 B 的标注"}},
        "/api/annotation/kappa": {"get": {"summary": "Cohen's Kappa（A/B 均填写才计算）"}},
        "/api/consistency/pairs": {"get": {"summary": "内置演示配对"}},
        "/api/export": {"get": {"summary": "导出 CSV/JSON", "parameters": [{"name": "format", "in": "query", "schema": {"type": "string", "enum": ["csv", "json"]}}]}},
    },
}


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def run(host=None, port=None):
    host = host or config.HOST
    port = int(port or config.PORT)
    db.init_db()
    httpd = Server((host, port), Handler)
    print(f"[SEMRO Studio] v{__version__}  http://{host}:{port}  (Ctrl+C 退出)", flush=True)
    print(f"[SEMRO Studio] DB: {config.DB_PATH}  backend: {REGISTRY.active_name()}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[SEMRO Studio] 已停止")
    finally:
        httpd.server_close()