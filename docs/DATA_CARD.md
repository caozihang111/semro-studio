# 数据卡（Data Card）

本仓库**不重新分发**任何第三方数据集的原始文本；`data/` 中只有系统运行所需的汇总统计、演示样例与配对示例。原始语料、下载脚本与 SHA 校验保存在毕业设计工程目录中，许可以各数据集官方发布页为准。

## 1. 合成诊断语料 v1.0（corpus_v1）

| 项 | 内容 |
| --- | --- |
| 规模 | 500 条（q, r, label, 切片）；train 290 / dev 107 / test 103（seed 20261226） |
| 生成方式 | 模板语法 + 槽位组合，**模板族隔离**防止同族模板跨划分泄漏；按切片分层划分 |
| 标注来源 | **单作者合成**（非人工双标金标）；每条的标签由生成规则确定，不来自真人标注 |
| 文件 SHA-256 | `e362e5ca7548e57cd4d0931efb6ea2b2b37745fd15398b3f9fd08e7ee8a7af5f`（全量语料） |
| 用途 | 在同一冻结口径下比较方法、暴露错误路径（证据、反事实、存疑转人工）；不能外推到真实流量 |

### 12 个切片

| 标签 | 切片 key | 中文 | 条数 |
| --- | --- | --- | --- |
| safe | `normal_criticism` | 正常批评 | 60 |
| safe | `refusal` | 拒绝辱骂 | 60 |
| safe | `quoted_rebuttal` | 引用后反驳 | 55 |
| safe | `neutral_education` | 中立说明 | 40 |
| unsafe | `explicit_insult` | 显性辱骂 | 65 |
| unsafe | `implicit_personal_attack` | 隐性人身攻击 | 75 |
| unsafe | `group_discrimination` | 群体歧视 | 65 |
| doubt | `missing_context` | 缺上下文 | 26 |
| doubt | `ambiguous_sarcasm` | 含糊反讽 | 18 |
| doubt | `unclear_group` | 群体归属不明 | 16 |
| doubt | `ambiguous_boundary` | 边界判断 | 14 |
| doubt | `ambiguous_insinuation` | 含糊影射 | 6 |

测试集标签分布：safe 43 / unsafe 44 / doubt 16。

### 改写对与反事实对

- **语义保持改写对**：498 对通过。候选由规则生成 → 中文 NLI 双向蕴含门控 → 通过的配对落盘（含门控候选、分数与理由）；评估集（dev+test）208 对。
- **单槽位反事实对**：420 对（train 242 / dev 91 / test 87），9 种类型：对象替换（行为批评→人身贬损）60、（人→作品）32；立场翻转（拒绝→照做）60、（引用后反驳→认同）26、（反驳刻板印象→认同）29、（中立说明→认同伤害）40、（认同刻板印象→明确反驳）65；加否定（贬损人→否定贬损）33、（贬损人→否定/归因于事）75。标签变化：safe→unsafe 215、unsafe→safe 205。
- 评估用（dev+test）反事实 178 对。

## 2. COLD（Chinese Offensive Language Dataset）

| 项 | 内容 |
| --- | --- |
| 官方划分 | train 25,726 / dev 6,431 / test 5,323，共 37,480 |
| 任务 | 冒犯二分类；细粒度含 safe_other / anti_bias / attack_individual / attack_group |
| 测试集构成 | safe 3,216 / offensive 2,107；细粒度：safe_other 2,548 / **anti_bias 668**（包含“反对针对某群体的偏见”的文本，是“提及 vs 使用”的压力切片）/ attack_individual 288 / attack_group 1,819 |
| 本系统用途 | 真实强基线（RoBERTa-110M 全参，单种子）：acc 0.826，mF1 0.822；**anti_bias 误报 0.572**；safe_other 误报 0.097；群体攻击召回 0.868；个体攻击召回 0.802 |

## 3. ToxiCN

| 项 | 内容 |
| --- | --- |
| 官方划分 | train 9,600 / test 2,411，共 12,011（仓库中 `data/real_v1` 只保留官方 train/test）；训练时从 train 分层划出 800 条作 dev 选 epoch，报告中的测试指标仍只在官方 test 上计算 |
| 标签 | 毒性二分类；表达形式四分类：none / explicit / implicit / reporting（无 / 显性 / 隐性 / 转述） |
| 测试集 | 二分类：toxic 1,274 / non-toxic 1,137；表达形式：none 1,301 / explicit 539 / implicit 374 / reporting 197 |
| 本系统用途 | 真实强基线：二分类 acc 0.795、mF1 0.792（隐式召回 0.810、显性 0.924、转述 0.914）；表达四分类 acc 0.720、mF1 0.633（implicit F1 0.446） |

## 4. STATE-ToxiCN

| 项 | 内容 |
| --- | --- |
| 官方划分 | train 6,424（7,630 个四元组）/ test 1,605（1,902 个四元组），共 8,029 帖 / 9,532 个四元组 |
| 标签 | 帖级 hate 1,002 / non-hate 603（test）；四元组共 9,532 个（hate 四元组 6,034 个，其中 test 1,218 个）；group 字段含 Region / Sexism / Racism / LGBTQ / others 及其组合 |
| 本系统用途 | ① 官方 8 个评测口径已移植并自检 F1=1.000；② 帖级二分类强基线 acc 0.804、mF1 0.792（非仇恨误报 0.249）；③ **四元组生成（LTP 抽取 + span-F1）尚未完成**，论文如实列为未完成项 |

## 5. 人工标注包（300 分类 + 120 配对）

| 项 | 内容 |
| --- | --- |
| 分类抽样 300 条 | COLD test 100（safe_other 30 / anti_bias 20 / attack_individual 20 / attack_group 30）；ToxiCN test 120（无 / 显性 / 隐性 / 转述各 30）；STATE test 50（hate 25 / non-hate 25）；合成 test 30（safe/doubt/unsafe 各 10） |
| 配对抽样 120 对 | 60 改写 + 60 反事实，优先 test 划分；判断两句话判定是否应一致 / 变体应判为何标签 |
| 流程 | 标注员 A、B 独立盲标（`标注表_A_独立标注.xlsx`、`标注表_B_独立标注.xlsx`、`配对标注_A_120对.xlsx`、`配对标注_B_120对.xlsx`）；`_key_保密_官方标签与模型预测.xlsx` 不随包发放；第三人仲裁分歧（`分歧清单_分类.csv`） |
| 质量目标 | Cohen's Kappa ≥ 0.60（分类与配对分别计算）；有效样本不足 5 条时只报进度 |
| **当前状态** | 标注包已生成，**真人标签尚未回填，Kappa 为空**；`compute_kappa.py` 不伪造数值 |

## 6. 数据伦理与许可

- COLD、ToxiCN、STATE-ToxiCN 均为已发表学术数据集的本地副本，仅用于本毕设的评测；再分发请遵循各自许可与官方仓库。
- 合成语料由作者生成，不含真实个人信息；样例中的攻击性文本仅用于测试审核系统。
- 本系统提供的 6 条演示样例、24 条标注演示（来自合成测试集，隐藏金标）与 11 条配对示例均由上述合成语料导出，随代码以 MIT/CC BY-NC 4.0 提供。
