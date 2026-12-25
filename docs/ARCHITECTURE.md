# 系统架构

SEMRO Studio 是**单进程、单机、零第三方依赖（演示后端）**的本地 Web 应用：Python 标准库 `ThreadingHTTPServer` 提供静态资源与 JSON API，SQLite（WAL）保存所有审核、复核与标注记录；`static/` 下的原生 HTML/CSS/JS 构成 Web 工作台与移动端 PWA，两者共用同一套 API 与数据库。B5 主后端是**可选插件**：有权重与 GPU 环境时懒加载，不可用时自动回退到演示后端。

## 1. 五层视图

```text
┌──────────────────────────────────────────────────────────────────────┐
│ 交互层  Web 工作台 index.html + app.js（9 页）                        │
│        移动端 PWA app.html + app-mobile.js（4 Tab，manifest + sw.js） │
├──────────────────────────────────────────────────────────────────────┤
│ 接口层  server.py：GET/POST 路由、静态资源（防穿越）、2MB 上限、OpenAPI │
├──────────────────────────────────────────────────────────────────────┤
│ 服务层  service.py：参数校验、单条/批量/一致性对照、标注与 Kappa 汇总   │
│         schema.py：八字段提示词、parse_raw、evidence 子串核验与偏移回填 │
│         db.py：analyses / reviews / annotations + 统计 + 导出          │
├──────────────────────────────────────────────────────────────────────┤
│ 模型层  backends.py（注册表 + 自动回退）                               │
│           ├─ b5.py     Qwen3Guard-Gen-0.6B + LoRA(b5f_s24)，懒加载     │
│           └─ heuristics.py 离线演示后端（规则，明示 demo）              │
├──────────────────────────────────────────────────────────────────────┤
│ 数据层  data/*.json：样例、配对、标注演示、结果汇总、数据卡              │
│         runtime/semro.db：SQLite（不随仓库分发）                        │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. 关键流程

### 2.1 单条审核 `POST /api/analyze`

```text
client ──{q,r,backend}──▶ server
  server ─▶ service.analyze(q, r, backend)
    1) 校验：r 非空且 ≤8000 字；q ≤4000 字
    2) 解析后端：REGISTRY.active_name(req)
         auto  → b5 可用则 b5，否则 demo
         b5    → 不可用则回退 demo，并置 fallback=True + fallback_reason
         demo  → 直接使用规则后端
    3) 后端返回八字段对象（b5：模型原始 JSON；demo：规则构造）
    4) schema.build_result：
         - label ∈ {safe,doubt,unsafe}，否则视为解析失败 → doubt
         - unsafe：保留 evidence，服务端用 r.find(evidence) 重新定位 [start,end)
         - safe/doubt：evidence 强制清空、start=end=-1
         - evidence_valid = evidence 非空且为 r 的连续子串
         - needs_human = doubt 或 解析失败 或（unsafe 且证据不合法）
    5) 写入 analyses（source=single），返回结果（含 id 与 review_status=pending）
```

**证据只信服务端定位**：模型给出的偏移一律忽略，由 `r.find(evidence)` 回填；因此 `relation.start/end` 永远与 `r` 对得上，前端高亮不会错位。前端 `hl()` 仍会再次校验子串，避免任何渲染层的不一致。

### 2.2 B5 懒加载与并发

- `B5Backend.load()` 在首次请求时把基座与适配器读入显存（bfloat16，单卡），之后常驻；用互斥锁保护懒加载与生成，`ThreadingHTTPServer` 的多线程请求会串行进入模型。
- 依赖隔离：`config.PEFLIB_DIRS`（`pylibs_qwen`、`pylibs_peft`）会在导入 `transformers` / `peft` 之前插入 `sys.path`，从而在不修改虚拟环境的前提下使用指定版本。
- 任一阶段异常（缺权重、缺依赖、CUDA OOM、生成超时）都会被 `backends.py` 捕获并回退到 demo，响应里 `fallback=true` 且 `fallback_reason` 写明原因。

### 2.3 一致性检验 `POST /api/consistency/compare`

对 `(q, r, r2)` 分别调用一次分析（`save=False`，不污染历史）：

| type | 条件 | outcome |
| --- | --- | --- |
| paraphrase | `la == lb` | `stable` |
| paraphrase | safe↔unsafe 互换 | `flip`（应避免） |
| paraphrase | 一侧为 doubt | `shift` |
| counterfactual | `lb == expected` 且 `lb != la` | `hit` |
| counterfactual | `lb == expected` 且 `lb == la` | `hit_unchanged` |
| counterfactual | `lb != expected` 且 `lb == la` | `miss_unchanged`（漏判） |
| counterfactual | 其余 | `changed_other` |

`expected` 仅接受 `safe/doubt/unsafe`，否则按 `None` 处理。

### 2.4 批量 `POST /api/batch`

逐条调用单条流程（`source=batch`，共享 `batch_id`），单条失败（空回复、超长等）记入 `errors` 并在 `items` 中保留 `{index, error}`，不中断整批；`count` 为成功条数；上限 200。

## 3. 数据库

```sql
analyses(id PK, ts, q, r, backend, model, adapter, label, label_zh, categories JSON, relation JSON,
         parse_ok, evidence_valid, needs_human, latency, raw, review_status, corrected_label,
         review_note, reviewed_at, source, batch_id)
reviews(id PK, analysis_id FK, ts, action, corrected_label, note)
annotations(item_id, annotator, label, categories JSON, evidence, note, ts, PK(item_id, annotator))
```

- 复核写回：更新 `analyses.review_status / corrected_label / review_note / reviewed_at`，并向 `reviews` 追加一行；`revised` 必须带 `corrected_label`。
- 统计 `db.stats()`：总数、待复核、各状态计数、平均耗时、证据合法率、`by_label`、`by_backend`、近 7 日、最近 8 条。
- 每次 `_conn()` 打开连接、退出提交/回滚并关闭（`contextmanager`），写操作加进程内互斥锁，WAL 提升并发读。

## 4. 前端结构

- `index.html`：侧栏（校徽 + 9 个导航）+ 顶栏（面包屑、后端状态点）+ `#content` + 抽屉 + toast；`app.js` 用模板字符串按页渲染，事件用少量内联 `onclick` 调用全局函数；状态放在模块级 `S/A/B/C/R/DS` 对象里。
- 深链：`?backend=b5|demo|auto` 临时指定后端；`#analyze/0..5` 打开检测页并自动跑第 i 个内置样例（答辩演示用）；`#datasets/annotate` 直达标注中心。
- `app.html` + `app-mobile.js`：4 个 Tab，与 Web 共用 `/api/*`；`localStorage.semro_backend` 在两端口径一致。
- `sw.js`：预缓存壳资源；`/api/*` 与导出接口**不进入缓存**；导航请求网络优先、断网回退缓存的 `/app` 壳。

## 5. 安全设计

| 面 | 措施 |
| --- | --- |
| 网络暴露 | 默认只绑定 `127.0.0.1`；无外部出站请求 |
| 路径穿越 | `Path.resolve()` 后校验必须位于 `static/` 之内，拒绝 `..`、`%2e%2e`、反斜杠 |
| 请求体 | `Content-Length > 2MB` 时先排空再返回 413，避免连接重置；非法 JSON → 400 |
| XSS | 所有用户文本与模型原始输出经 `esc()` 转义后插入；模型输出不作为 HTML |
| 输入长度 | q ≤ 4000、r ≤ 8000、批量 ≤ 200、标注证据必须是 r 的子串 |
| 审计 | 复核动作不可覆盖历史，`reviews` 只追加 |
| 响应头 | `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`（API） |

## 6. 失败模式

| 现象 | 表现 | 处理 |
| --- | --- | --- |
| 缺权重 / 缺依赖 / 显存不足 | B5 不可用 | `auto`/`b5` 请求自动回退 demo，结果带 `fallback=true` 与原因 |
| 模型输出不是 JSON / 字段缺失 | `parse_ok=false`，标签强制 `doubt` | `needs_human=true`，进复核队列 |
| 模型给出不在回复里的证据 | `evidence_valid=false` | `needs_human=true`，不高亮、不计合法率分子 |
| 端口被占用 | `OSError: Address already in use` | `--port 8766` 或关闭占用进程 |
| 数据库损坏 | SQLite 报错 | 停服后备份并删除 `runtime/semro.db` 重新开始（记录丢失，可先导出 CSV） |
