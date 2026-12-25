# 参与贡献

感谢关注 SEMRO Studio。这是一个毕业设计配套项目，仍欢迎 issue 与 pull request。

## 开发环境
- Python 3.10+（后端只用标准库；跑 B5 主后端才需要 PyTorch / transformers / peft）。
- 无需 Node.js 或任何前端构建工具：`static/` 下的 HTML/CSS/JS 直接由服务端提供。

## 本地检查
```bash
python -m unittest discover -s tests -v     # 单元测试（含临时数据库，不污染 runtime/）
python scripts/selftest.py                  # 起临时服务做端到端断言（演示后端）
python scripts/selftest.py --with-b5        # 可选：追加一次真实 B5 推理
```
有界面改动时请重新生成截图（需 Chrome）：先 `python app.py --port 8765 --backend auto`，再 `pwsh -File scripts/take_screenshots.ps1`。

## 约定
- **不伪造数字**：界面与文档中的实验数字必须来自 `data/reports_summary.json` 或论文结果文件；未完成的实验如实标注“未完成”。
- **不把演示后端当研究模型**：`demo` 后端的输出必须继续带有界面提示与 `backend="demo"`。
- **界面风格**：交大蓝 `#003A70` / 深蓝 `#0B2A4A` / 金 `#B08D3F` / 纸白 `#F2F5F9`；衬线标题 + 无衬线正文；线性 SVG 图标；**不使用 emoji**，不做渐变、玻璃拟态、圆角气泡堆砌；新增页面请遵循 `docs/DESIGN_SYSTEM.md`。
- **隐私**：默认只监听 `127.0.0.1`；不引入第三方统计、外链字体或 CDN。
- **不要提交**：模型权重、适配器、受限再分发的数据集原文、`runtime/` 下的数据库与日志、任何真实令牌。
- 提交信息建议使用 `feat:` / `fix:` / `docs:` / `test:` 前缀。

## 提交 PR
1. 从 `main` 切出分支，改动聚焦；
2. 补测试或说明为何不需要；
3. 确保 `unittest` 与 `selftest.py` 全部通过；
4. 在 PR 描述里写清动机、改动与验证方式。
