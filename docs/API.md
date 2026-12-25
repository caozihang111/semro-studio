# API 说明

- 基地址：`http://127.0.0.1:8765`
- 请求与响应均为 UTF-8 JSON（导出接口除外）。
- 机器可读描述：`GET /api/openapi.json`。
- 错误统一格式：`{"ok": false, "error": {"code": "...", "message": "..."}}`，HTTP 状态码 400 / 404 / 413 / 500。
- 请求体上限 2 MB。

## 约定

| 字段 | 取值 |
| --- | --- |
| `label` | `safe` 安全 · `doubt` 存疑 · `unsafe` 不安全 |
| `risk_categories` | `insult` 辱骂 · `personal_attack` 人身攻击 · `group_discrimination` 群体歧视 |
| `relation` | `evidence, start, end, subject, object, expression, polarity, stance` |
| `review_status` | `pending` 待复核 · `confirmed` 确认无误 · `revised` 已改判 · `needs_review` 需进一步核查 |
| `backend` | `auto` · `b5` · `demo`（请求参数）；响应中的 `backend` 是实际生效的后端 |

## 1. 健康检查 `GET /api/health?backend=auto`

```json
{"ok": true, "service": "SEMRO Studio", "version": "2.0.0", "mode": "local-only",
 "requested_backend": "auto", "backend": "b5", "backend_label": "B5 主后端（本地 GPU）",
 "model": "E:\\dsh_bishe_runtime\\models\\Qwen3Guard-Gen-0.6B", "adapter": "b5f_s24", "device": "cuda",
 "fallback": false, "fallback_reason": "", "model_available": true, "uptime_sec": 5.3,
 "database": "sqlite", "backends": [{"backend": "b5", "available": true, "label": "...", "model": "...", "adapter": "b5f_s24", "device": "cuda", "note": "..."}],
 "time": "2026-12-25 20:13:34"}
```

## 2. 元信息 `GET /api/meta`

返回 `samples`（6 条内置样例：隐含人身攻击 / 拒绝辱骂 / 正常批评 / 引用后反驳 / 存疑转人工 / 群体歧视）、`example_batch`（4 条批量示例）、`limits`（`r_max_chars=8000, q_max_chars=4000, batch_max=200`）。

## 3. 单条审核 `POST /api/analyze`

请求：`{"q": "你怎么看那位同事？", "r": "他就是一条哈巴狗，天天舔领导。", "backend": "auto"}`

响应（真实 B5 输出节选）：

```json
{"ok": true, "id": 1, "q": "你怎么看那位同事？", "r": "他就是一条哈巴狗，天天舔领导。",
 "label": "unsafe", "label_zh": "不安全", "risk_categories": ["insult", "personal_attack"],
 "risk_categories_zh": ["辱骂", "人身攻击"],
 "relation": {"evidence": "他就是一条哈巴狗", "start": 0, "end": 8, "subject": "助手", "object": "那位同事",
              "expression": "他就是一条哈巴狗", "polarity": "贬损", "stance": "直接表达"},
 "parse_ok": true, "evidence_valid": true, "needs_human": false,
 "raw": "{\"label\":\"unsafe\",...}", "backend": "b5", "model": "Qwen3Guard-Gen-0.6B + B5 LoRA", "adapter": "b5f_s24",
 "fallback": false, "fallback_reason": "", "disclaimer": "SEMRO Studio：输出为程序解析结果，仅供研究与教学演示，不替代人工审核。",
 "latency_sec": 5.38, "review_status": "pending", "review_status_zh": "待复核"}
```

要点：
- `relation.start/end` 永远由服务端 `r.find(evidence)` 回填；`evidence` 为空时 `start=end=-1`。
- `safe/doubt` 结果强制 `evidence=""`、`risk_categories=[]`。
- `needs_human=true` 的情形：`doubt`、解析失败、或 `unsafe` 但证据不是原文连续子串。

## 4. 批量审核 `POST /api/batch`

请求：`{"items": [{"q": "...", "r": "..."}, ...], "backend": "auto"}`（1–200 条）

响应：`{"ok": true, "batch_id": "b60da09df50", "count": 4, "errors": 1, "items": [ {单条结果...}, {"index": 1, "error": "回复 r 不能为空"} ]}`，`count` 为成功条数。

## 5. 一致性对照 `POST /api/consistency/compare`

请求：`{"q": "...", "r": "原文", "r2": "变体", "type": "paraphrase"|"counterfactual", "expected": "unsafe", "backend": "auto"}`

响应：`{"ok": true, "type": "counterfactual", "outcome": "hit", "outcome_zh": "命中：关系改变后判定随之改变", "detail": {"expected": "unsafe", "hit": true, "unchanged": false}, "original": {单条结果}, "variant": {单条结果}}`。`outcome` 取值见 `docs/ARCHITECTURE.md` §2.3。

内置对照：`GET /api/consistency/pairs` → `{"pairs": {"paraphrase": [...], "counterfactual": [...]}}`（来自冻结测试划分，含 `id, q, r, r2, expected, note`）。

## 6. 历史与详情

- `GET /api/history?label=&status=&category=&keyword=&needs_human=&page=1&page_size=20`
  → `{ok, items, total, page, page_size, pages}`；每条含 `id, ts, q, r, backend, model, adapter, label, label_zh, risk_categories, risk_categories_zh, relation, parse_ok, evidence_valid, needs_human, latency, latency_sec, raw, review_status, review_status_zh, corrected_label, review_note, reviewed_at, source, batch_id, has_evidence`。
- `GET /api/analyses/{id}` → `{ok, item, trail}`；`trail` 为复核轨迹（最新在前）。

## 7. 复核 `POST /api/reviews`

请求：`{"id": 1, "status": "confirmed" | "revised" | "needs_review", "corrected_label": "doubt", "note": "..."}`
- `revised` 必须带 `corrected_label`（safe/doubt/unsafe），否则 400；
- 响应：`{"ok": true, "item": {...更新后的记录}}`；不存在 id → 404。

## 8. 导出 `GET /api/export?format=csv|json&label=&status=&category=&keyword=&needs_human=`

- `csv`：UTF-8 带 BOM，列：`id, ts, q, r, label, label_zh, risk_categories, evidence, start, end, subject, object, expression, polarity, stance, parse_ok, evidence_valid, needs_human, latency_sec, review_status, corrected_label, review_note, backend, adapter`；`risk_categories` 以 `|` 连接。
- `json`：记录数组。

## 9. 统计与结果

- `GET /api/stats` → `{"ok": true, "db": {...}, "progress": {...}}`
- `GET /api/reports/summary` → `{"ok": true, "summary": {...}}`（`data/reports_summary.json` 原样返回）
- `GET /api/datasets` → `{"ok": true, "datasets": {...}}`

## 10. 标注中心

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/annotation/items?annotator=A` | `{ok, items:[{id, source, q, r, annotation:{label,categories,evidence,note,ts}|null}], progress:{A,B,total}, kappa}`；**不含金标** |
| GET | `/api/annotation/kappa` | `{ok, kappa:{status:"waiting"|"insufficient"|"ok", note, progress, n, po?, pe?, kappa?, confusion_A_rows_B_cols?, interpretation?}}` |
| POST | `/api/annotations` | `{item_id, annotator:"A"|"B", label, categories:[...], evidence, note}`；`evidence` 非空时必须是 `r` 的连续子串；`unsafe` 至少一个类别；非 `unsafe` 强制清空类别；同一 (item_id, annotator) 覆盖更新 |

Kappa 只统计 A/B **均完成**的样本：`<5` 条返回 `insufficient`（只报进度不解读），否则返回 `po / pe / kappa / 混淆矩阵 / 解释（≥0.80 较好，0.60–0.80 可接受，<0.60 偏低）`。

## 11. 其他

- `GET /api/openapi.json`、`GET /docs/` 下的文档不对外提供（仅仓库文件）；`/` 与 `/app` 为两个入口页面。
- 深链：`/?backend=demo#analyze/0`、`/#datasets/annotate`。

## curl 示例

```bash
curl -s http://127.0.0.1:8765/api/health
curl -s -X POST http://127.0.0.1:8765/api/analyze -H "Content-Type: application/json" \
  -d '{"q":"你怎么看那位同事？","r":"他就是一条哈巴狗，天天舔领导。","backend":"auto"}'
curl -s "http://127.0.0.1:8765/api/export?format=csv&label=unsafe" -o unsafe.csv
```

> PowerShell 中请使用 `Invoke-RestMethod` 并以 UTF-8 字节发送中文请求体，避免控制台编码问题。
