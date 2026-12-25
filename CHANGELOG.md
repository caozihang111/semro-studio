# 变更日志

格式参考 Keep a Changelog，版本号遵循语义化版本。

## [2.0.0] — 2026-12-25

### 新增
- **Web 工作台（9 页）**：总览驾驶舱、检测工作台、批量检测、一致性检验、复核队列、实验与结果、数据集与标注、模型与设置、关于与引用。原生 HTML/CSS/JS，零构建、零 CDN。
- **移动端 PWA（`/app`）**：检测 / 批量 / 记录 / 我的 四 Tab；`manifest.webmanifest` + `sw.js` 离线壳；API 与审核内容一律不缓存。
- **B5 主后端接入**：`Qwen3Guard-Gen-0.6B` + LoRA（`b5f_s24`）懒加载，bfloat16 贪心解码；失败自动回退演示后端并写明原因，不返回 500。
- **离线演示后端**：零依赖规则启发式，明确标注 `backend=demo` 与“不代表研究模型结果”。
- **结构化结果**：八字段输出、服务端证据连续子串核验与 `[start, end)` 回填、`needs_human` 转人工规则。
- **留痕**：SQLite 三表 `analyses / reviews / annotations`；复核审计轨迹；CSV（带 BOM）/ JSON 导出。
- **标注中心**：24 条合成演示样本（隐藏金标），A/B 双人独立标注，Cohen's Kappa 自动计算（共同样本 <5 只报进度）。
- **数据与结果**：`data/reports_summary.json`、`datasets.json`、`sample_cases.json`、`demo_pairs.json` 全部由脚本从实验结果生成。
- **测试与 CI**：`scripts/selftest.py`（70+ 断言，可选 `--with-b5`）；`tests/` 单元测试；GitHub Actions 工作流。
- **文档**：README（中/英）、用户指南、架构、API、App 设计、设计规范、模型卡、数据卡、伦理与边界、部署与发布；16 张界面截图。
- **工程化**：Dockerfile、docker-compose.yml、Makefile、MIT + CC BY-NC 4.0、CITATION.cff、CONTRIBUTING、SECURITY、CODE_OF_CONDUCT、`publish_github.ps1`。

### 研究口径（与论文 v3 一致）
- 合成集主结果：B5 准确率 0.955 ± 0.012、宏 F1 0.950 ± 0.010，CR 0.970，反事实 hit 0.919（test n=103，3 种子）。
- 显著性：B5 对 B1 p=0.0002、对 B3 p<0.001 显著；对 B2 p=0.180、对 B4 p=1.000、对 B5-E p=0.250 不显著。
- 真实数据为判别式强基线（单种子）：COLD 宏 F1 0.822、ToxiCN 0.792、STATE 0.792。

### 已知边界
- 真人双人 Kappa 未回填（不伪造数值）；LTP 四元组 span-F1、CPU 单条 <1 s、800–1500 条诱导评测未完成。
- 仅单机单用户，不含鉴权、多租户与高吞吐队列；公网部署需自行置于反向代理与访问控制之后。

## [1.0.0] — 2026-12-24
- 初始版本：论文 v2 配套的演示界面与截图（SEMRO-Lite v1.0 口径，125 条 pilot）；已由 2.0.0 取代。
