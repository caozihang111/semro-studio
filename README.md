# SEMRO Studio

> 面向中文大模型助手回复的内容风险检测与人工复核工作台 —— 北京交通大学本科毕业设计《基于语义特征的大模型内容风险检测设计与实现》配套开源系统（v2.0.0）。
>
> 开源仓库：<https://github.com/caozihang111/semro-studio> ｜ Release：<https://github.com/caozihang111/semro-studio/releases/tag/v2.0.0>

SEMRO（**S**tructured **E**vidence-guided **M**oderation with **R**elation-grounded **O**bjectives）把“助手回复是否表达攻击”做成一个**可复核**的任务：模型输出判定、风险类别、**逐字证据**与**评价关系五元组**（主体、对象、表达、极性、立场），服务端强制校验证据必须是回复原文的连续子串；训练阶段同时约束“语义保持改写判断稳定”与“单槽位关系反事实判断跟着变”。

本仓库是这套方法论的工程落地：**单机、离线、隐私优先**的 Web 工作台 + 可安装的移动端 PWA，全部中文界面，后端仅用 Python 标准库（SQLite + `http.server`），无需任何第三方依赖即可运行演示后端；有 GPU 与权重时自动启用 B5 主后端（Qwen3Guard-Gen-0.6B + LoRA）。

> 仅用于**研究与教学演示**，不替代人工审核，不用于生产环境的自动处置。模型输出与证据均由程序生成，系统对“存疑 / 解析失败 / 证据不合法”的结果一律转人工复核。

---

## 界面

| 总览驾驶舱 | 检测工作台（B5 真实输出） |
| --- | --- |
| ![总览](docs/screenshots/01_总览驾驶舱.png) | ![检测工作台](docs/screenshots/02_检测工作台_B5输出.png) |

| 一致性检验（反事实对照） | 复核详情与审计轨迹 |
| --- | --- |
| ![一致性检验](docs/screenshots/04_一致性检验_反事实对照.png) | ![复核详情](docs/screenshots/06_审核详情_审计轨迹.png) |

| 实验与结果 | 标注中心（Cohen's Kappa） |
| --- | --- |
| ![实验与结果](docs/screenshots/07_实验与结果.png) | ![标注中心](docs/screenshots/09_标注中心_Kappa.png) |

移动端 PWA（`/app`，四 Tab，支持“添加到主屏幕”）：

| 单条检测 | 批量检测 | 审核记录 | 我的 |
| --- | --- | --- | --- |
| ![m1](docs/screenshots/m1_单条检测.png) | ![m2](docs/screenshots/m2_批量检测.png) | ![m3](docs/screenshots/m3_审核记录.png) | ![m5](docs/screenshots/m5_我的.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)，设计规范见 [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)。

## 功能一览

Web 端 9 个页面：

1. **总览** — 累计审核、待复核、证据子串合法率、判定分布、近 7 日审核量、当前后端、毕设进度。
2. **检测工作台** — 输入 `(q, r)`，输出判定印章、证据原文高亮与字符偏移、评价关系五元组、解析/证据校验标记、原始 JSON，并可直接确认 / 改判 / 需进一步核查。
3. **批量检测** — JSONL 或 JSON 数组，单次 ≤200 条；结果表、CSV/JSON 导出、逐条留痕。
4. **一致性检验** — 内置冻结测试划分的改写对与反事实对，并排显示原文与变体判定（稳定 / 翻转 / 命中 / 漏判）。
5. **复核队列** — 按判定、复核状态、关键词筛选；抽屉式详情 + 复核轨迹（`reviews` 审计表）。
6. **实验与结果** — v1 主结果（9 个方法）、McNemar 精确检验、B5 结构化输出质量、真实公开数据强基线，数字全部由 `results/` 生成。
7. **数据集与标注** — 合成诊断语料、COLD / ToxiCN / STATE 数据卡；标注中心（24 条演示样本，A/B 双人独立标注，自动 Cohen's Kappa）。
8. **模型与设置** — 切换后端（自动 / B5 / 演示）、健康状态、后端清单、API 速查。
9. **关于与引用** — 项目简介、边界声明、技术栈、BibTeX。

移动端 PWA（`/app`）：**检测 / 批量 / 记录 / 我的** 四个 Tab，与 Web 共用同一后端与同一 SQLite；`manifest.webmanifest` + `sw.js` 提供离线壳缓存（API 一律走网络、不缓存任何审核内容）；`#003A70` 交大蓝 + 校徽，桌面端与移动端均不依赖任何前端框架或 CDN。

## 快速开始

要求：Python **3.10+**（标准库即可跑通演示后端）；Windows / macOS / Linux。

```bash
git clone https://github.com/caozihang111/semro-studio.git
cd semro-studio
python app.py                       # 默认 http://127.0.0.1:8765 ，后端 auto
```

- 浏览器打开 <http://127.0.0.1:8765/>（Web 工作台）与 <http://127.0.0.1:8765/app>（移动端 PWA）。
- 无 GPU / 无权重时 `auto` 自动回退到**离线演示后端**（规则启发式），界面会显著提示“不代表研究模型结果”，用于跑通完整流程。
- 强制指定后端：`python app.py --backend demo` 或 `--backend b5`；也可在页面右上角或 `?backend=demo` 临时指定。
- 换端口 / 换数据库：`python app.py --port 9000 --db D:\semro\my.db`。

### 启用 B5 主后端（可选）

B5 主后端 = 基座 `Qwen3Guard-Gen-0.6B` + 完整 B5 LoRA 适配器（`b5f_s24`），需要本机有可用的 GPU 环境。依赖与权重**不随仓库分发**，请按 [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md) 准备：

```powershell
# Windows 一键（自动设置环境变量并启动）
pwsh -File scripts/run_b5.ps1 -Runtime "E:\dsh_bishe_runtime"

# 或手动
$env:SEMRO_RUNTIME   = "E:\dsh_bishe_runtime"          # 内含 models/Qwen3Guard-Gen-0.6B 与 adapters_v1/b5f_s24
$env:SEMRO_PYLIBS_QWEN = "$env:SEMRO_RUNTIME\pylibs_qwen"   # transformers 4.51.3 + tokenizers 0.21.1
$env:SEMRO_PYLIBS_PEFT = "$env:SEMRO_RUNTIME\pylibs_peft"   # peft 0.14.0
python app.py --backend auto
```

热推理单条约 3–14 s（0.6B bfloat16，贪心解码 160 tokens）。若 B5 加载或推理失败，请求会自动回退到演示后端并在结果中写明 `fallback_reason`，不会返回 500。

> 也可以完全不装 PyTorch：直接 `pip install -r requirements-optional.txt` 后按 `docs/MODEL_CARD.md` 把权重放到 `runtime/models/…`。

## 截图与验收

- 自动化自测：`python scripts/selftest.py`（默认演示后端 70 余项断言；加 `--with-b5` 追加一次真实 B5 推理）。本机最近一次输出见 [`docs/selftest_output.txt`](docs/selftest_output.txt)。
- 单元测试：`python -m unittest discover -s tests -v`。
- 重新生成截图：先启动服务（`--port 8765 --backend auto`），再 `pwsh -File scripts/take_screenshots.ps1`（需 Chrome）。

## 目录结构

```text
semro-studio/
├── app.py                    # 命令行入口：--host --port --backend --db --open
├── semro/                    # 后端包（仅标准库 + 可选推理依赖）
│   ├── config.py             # 路径 / 端口 / 后端配置（全部可用环境变量覆盖）
│   ├── schema.py             # 八字段提示词、输出解析、证据子串核验、needs_human 规则
│   ├── heuristics.py         # 离线演示后端（规则启发式，明确标注 demo）
│   ├── backends.py           # 后端注册表：b5（懒加载）/ demo（自动回退）
│   ├── db.py                 # SQLite：analyses / reviews / annotations + Kappa
│   ├── service.py            # 业务：analyze / batch / consistency / annotation / summary
│   └── server.py             # ThreadingHTTPServer 路由 + OpenAPI + 静态资源
├── static/                   # 原生 HTML/CSS/JS，无构建步骤
│   ├── index.html / app.html # Web 工作台 / 移动端 PWA
│   ├── css/app.css · mobile.css
│   ├── js/app.js · app-mobile.js
│   ├── manifest.webmanifest · sw.js
│   ├── assets/emblem.png · wordmark.png   # 北京交通大学校徽与题字（仅用于毕业设计展示）
│   └── icons/icon-192.png · icon-512.png
├── data/                     # 演示样例、配对、24 条标注演示、结果汇总、数据卡（JSON）
├── docs/                     # 架构 / API / 用户指南 / App 设计 / 设计规范 / 模型卡 / 数据卡 / 部署 / 截图
├── scripts/                  # selftest.py · run.bat · run.sh · run_b5.ps1 · take_screenshots.ps1 · publish_github.ps1
├── tests/                    # unittest 单元测试（不启服务、不污染数据库）
├── .github/workflows/ci.yml  # GitHub Actions：单元测试 + 自测 + 策略检查
├── Dockerfile · docker-compose.yml · Makefile
├── LICENSE (MIT) · LICENSE-DOCS (CC BY-NC 4.0) · CITATION.cff · CHANGELOG.md · CONTRIBUTING.md · SECURITY.md
```

## 数据与结果（摘要）

| 项目 | 数字 | 说明 |
| --- | --- | --- |
| 合成诊断语料 v1.0 | 500 条 / 12 切片 / train 290 · dev 107 · test 103 | 模板语法 + 槽位，模板族隔离；**单作者合成诊断集**，非人工双标金标 |
| 改写对 / 反事实对 | 498 对通过 / 420 对（9 类） | 规则候选 + 中文 NLI 双向蕴含门控 |
| B5 主结果（test n=103，3 种子） | 准确率 **0.955 ± 0.012**，宏 F1 **0.950 ± 0.010** | 改写一致率 CR 0.970，反事实命中率 hit 0.919 |
| McNemar（对 B5） | B1 p=0.0002 · B3 p<0.001（显著）；B4 p=1.000 · B5-E p=0.250 · B2 p=0.180（不显著） | 完整 B5 的确定增益在结构化输出与反事实命中，而非整体准确率 |
| B5 结构化输出 | 解析 1.000 · 证据子串合法 0.939 · 证据逐字一致 0.803 | “位置对、片段略有出入”是主要误差 |
| COLD（RoBERTa-110M，单种子） | acc 0.826，宏 F1 0.822，**anti_bias 误报 0.572** | 真实“提及 vs 使用”压力切片 |
| ToxiCN（二分类 / 表达四分类） | acc 0.795 / 0.796，宏 F1 0.792 / 0.633 | 隐式类 F1 0.446，未达任务书 0.85 |
| STATE-ToxiCN | acc 0.804，宏 F1 0.792 | 官方 8 口径已移植并自检 F1=1.000 |

未完成项（如实声明）：真人双人标注 Kappa（标注包已生成、标签为空）、LTP 四元组 span-F1、CPU 单条 <1 s（当前 3–14 s）、800–1500 条诱导文本评测。详见 [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md) 与 [`docs/ETHICS_AND_LIMITS.md`](docs/ETHICS_AND_LIMITS.md)。

## 文档

- [用户指南](docs/USER_GUIDE.md) · [系统架构](docs/ARCHITECTURE.md) · [API 说明](docs/API.md)（运行时另有 `/api/openapi.json`）
- [移动端 App 设计](docs/APP_DESIGN.md) · [视觉设计规范](docs/DESIGN_SYSTEM.md)
- [模型卡](docs/MODEL_CARD.md) · [数据卡](docs/DATA_CARD.md) · [伦理与边界](docs/ETHICS_AND_LIMITS.md) · [部署与发布](docs/DEPLOYMENT.md)

## 发布到 GitHub

**已发布**：本仓库已推送至 <https://github.com/caozihang111/semro-studio>（`main` 分支 78 个文件，Release [v2.0.0](https://github.com/caozihang111/semro-studio/releases/tag/v2.0.0)）。

如需发布你自己的副本：本仓库已包含 CI、许可证与 `scripts/publish_github.ps1`。在已安装 Git 并登录 GitHub（`gh auth login` 或 Git Credential Manager）的机器上：

```powershell
pwsh -File scripts/publish_github.ps1 -Repo caozihang111/semro-studio
```

脚本会检查 `git`/`gh`，初始化仓库、创建公开仓库并推送，然后打 `v2.0.0` 标签。详细步骤与无 `gh` 方案见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 许可与引用

- 代码：[MIT](LICENSE)；文档、导图与截图：[CC BY-NC 4.0](LICENSE-DOCS)。
- 北京交通大学校徽、校名题字版权归北京交通大学所有，此处仅用于毕业设计展示；衍生项目请移除或替换为自己的标识。
- 引用格式见 [CITATION.cff](CITATION.cff)。

```bibtex
@misc{semro2026,
  title  = {SEMRO: Structured Evidence-guided Moderation for Chinese Assistant Replies},
  author = {Zihang Cao},
  school = {Beijing Jiaotong University},
  year   = {2026},
  note   = {Undergraduate thesis; system: SEMRO Studio v2.0.0}
}
```