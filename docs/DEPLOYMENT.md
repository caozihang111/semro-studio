# 部署与发布

## 1. 本地运行（推荐）

```bash
python app.py                          # http://127.0.0.1:8765 ，后端 auto
python app.py --backend demo           # 强制离线演示后端
pwsh -File scripts/run_b5.ps1          # Windows：以 B5 主后端启动（设置环境变量）
```

- 只需要 Python 3.10+；演示后端与全部界面零第三方依赖。
- B5 主后端需要 GPU 以及按 `docs/MODEL_CARD.md` 准备的权重、适配器与可选依赖；不可用时自动回退。
- 数据默认在 `runtime/semro.db`；通过 `SEMRO_DB` 或 `--db` 指定其他路径。

## 2. 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `SEMRO_HOST` | `127.0.0.1` | 监听地址；不要对公网直接设为 `0.0.0.0` |
| `SEMRO_PORT` | `8765` | 端口 |
| `SEMRO_DB` | `<repo>/runtime/semro.db` | SQLite 路径 |
| `SEMRO_BACKEND` | `auto` | `auto` / `b5` / `demo` |
| `SEMRO_RUNTIME` | `E:\dsh_bishe_runtime` | B5 权重与适配器根目录 |
| `SEMRO_QWEN_DIR` / `SEMRO_ADAPTERS_DIR` / `SEMRO_ADAPTER` | 见模型卡 | 基座、适配器目录与适配器名（默认 `b5f_s24`） |
| `SEMRO_PYLIBS_QWEN` / `SEMRO_PYLIBS_PEFT` | 见模型卡 | 隔离依赖目录（可为空或不存在） |

## 3. Docker（演示后端）

```bash
docker compose up -d --build      # http://127.0.0.1:8765
```

- 容器内 `SEMRO_BACKEND=demo`、`SEMRO_DB=/data/semro.db`，数据卷 `semro_data`。
- 端口只映射到宿主机 `127.0.0.1`。如需局域网访问，请自行改为内网地址并评估无鉴权风险。
- GPU/B5 后端未打入镜像（镜像保持零第三方依赖、可复现）；需要 B5 时请在本机 Python 环境运行。

## 4. 局域网或团队访问（需自行加防护）

本服务没有登录、权限与限流，**默认只能在可信单机使用**。若确实需要多人访问：

1. 启动：`SEMRO_HOST=0.0.0.0`（或用 `--host 0.0.0.0`），并由防火墙限制来源网段；
2. 前置 Nginx/Caddy 反向代理，启用 HTTPS 与身份认证（Basic、OAuth2 Proxy、内网 SSO 等）；
3. 关闭或限制 `/api/export` 与 `/api/annotation/*` 的外部访问；
4. 定期备份 `runtime/semro.db`，并注意其包含审核原文。

## 5. 发布到 GitHub

### 5.1 一键脚本（需已安装 Git，推荐同时安装 GitHub CLI）

```powershell
# 首次使用
winget install --id Git.Git -e --source winget
winget install --id GitHub.cli -e --source winget
gh auth login

# 进入仓库目录后
pwsh -File scripts/publish_github.ps1 -Repo caozihang111/semro-studio
```

脚本依次执行：检查 `git`（缺失时可加 `-InstallGit` 尝试 winget 安装）→ 若无 `.git` 则 `git init -b main` → 校验提交身份 → `git add -A && git commit` → 打 `v2.0.0` 标签 → 有已登录 `gh` 时 `gh repo create --public --source . --push`，否则推送已配置的 `origin` → 推送标签 → 有 `gh` 时创建 Release。

常用参数：`-SkipPush`（只做本地提交）、`-Name`/`-Email`（未配置 git 身份时临时指定）、`-Tag`。

### 5.2 手动发布（没有 gh）

1. 在 <https://github.com/new> 新建公开仓库 `semro-studio`，**不要**勾选 Add README / .gitignore / license；
2. 在本仓库目录：

```bash
git init -b main
git config user.name "曹梓航"
git config user.email "你的邮箱"
git add -A
git commit -m "release: SEMRO Studio v2.0.0"
git tag -a v2.0.0 -m "SEMRO Studio v2.0.0"
git remote add origin https://github.com/caozihang111/semro-studio.git
git push -u origin main
git push origin v2.0.0
```

3. 首次 `push` 会弹出 Git Credential Manager 登录（或使用 Personal Access Token 作为密码）；若网络无法访问 `github.com`，可先用镜像/代理，或推送到 Gitee 等平台后导入。
4. 推送完成后到仓库 **Actions** 页确认 `ci` 工作流三个 Python 版本全部通过。

### 5.3 发布会后检查

- [ ] README 首页截图正常显示（`docs/screenshots/` 已提交）；
- [ ] CI 的 `design policy` 步骤通过（无 emoji、无外链 CDN）；
- [ ] 仓库 About 简介与 Topics（`content-safety`, `chinese-llm`, `beijing-jiaotong-university`）已填；
- [ ] Release `v2.0.0` 说明来自 CHANGELOG；
- [ ] 确认没有误提交 `runtime/`、模型权重或受限语料。

## 6. 备份、恢复与升级

- **备份**：停服后复制 `runtime/semro.db`（及 `-wal`、`-shm`）；或在线调用 `/api/export?format=json` 导出记录。
- **恢复**：将备份文件放回 `SEMRO_DB` 指向路径后启动。
- **升级**：覆盖代码后重启服务；数据库表结构向后兼容（`CREATE TABLE IF NOT EXISTS`）。升级前先备份。
- **重置**：停服删除 `runtime/semro.db*`，启动后自动建空库。

## 7. 故障排查

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| `Address already in use` | 端口被其他进程占用 | `--port 8766` 或结束占用进程 |
| 健康检查显示回退 demo | 权重/适配器目录不对、缺少 transformers/peft、CUDA 不可用、显存不足 | 看“模型与设置 → 服务健康”的 `fallback_reason`；按 `docs/MODEL_CARD.md` 准备环境 |
| 导入 `torch` 报 DLL load failed (WinError 126) | 不同 Python 版本编译的 torch 混用 | 使用与 torch 匹配的 Python；把隔离依赖目录放在 `sys.path` 最前（本仓库已自动处理 `SEMRO_PYLIBS_*`） |
| 首次 B5 请求很慢或超时 | 权重加载 10–25 s | 先发一条预热请求；批量场景改用演示后端演示流程 |
| 截图只有很小一张 | Chrome 无头窗口被已有配置目录的最小宽度影响 | 使用 `scripts/take_screenshots.ps1`（每次新建临时配置目录）并确保窗口参数是字符串 `"--window-size=1440,900"` |
| 中文 CSV 在 Excel 乱码 | 未使用带 BOM 的导出 | 使用系统“导出 CSV”（已带 UTF-8 BOM） |
