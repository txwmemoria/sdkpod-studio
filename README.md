# SDK PODS · AI FACTORY (`studio.sdkpod.com`)

零构建、零后端的静态 AI 工厂实时进度看板，面向 GitHub Pages 部署（`studio.sdkpod.com`）。  
Zero-build, zero-server real-time mission control dashboard for GitHub Pages (`studio.sdkpod.com`).

---

## 目录结构 / Project Structure

```text
.
├── index.html                 # 看板入口 (lang="zh-Hans")
├── favicon.svg                # 矢量图标
├── CNAME                      # GitHub Pages 自定义域名 (studio.sdkpod.com)
├── .nojekyll                  # 跳过 Jekyll 处理
├── assets/
│   ├── styles.css             # Mission-control 科技感样式表（无依赖）
│   └── app.js                 # 原生 ES Module：每 20s 轮询 status.json 并渲染
├── data/
│   ├── status.json            # 唯一数据源 (Single Source of Truth)
│   └── status.schema.json     # JSON Schema (draft 2020-12)
└── scripts/
    └── update-status.mjs      # 零依赖 Node >=18 状态更新 CLI（原子写入）
```

---

## 本地预览 / Local Preview

无需安装任何依赖或构建步骤，直接使用任意静态文件服务器运行：  
No `npm install` or build step required. Serve the repository root directly:

```bash
python3 -m http.server 8080
# 打开浏览器访问 / Open in browser:
# http://localhost:8080/
```

看板每 20 秒以 `cache: 'no-store'` 自动拉取 `./data/status.json?t=<timestamp>`，也支持点击右上角 **刷新 REFRESH** 按钮手动同步。如果拉取失败，顶部会切换为琥珀色 `SIGNAL LOST` 状态并保留上次有效数据。

The dashboard polls `./data/status.json?t=<timestamp>` every 20 seconds with `cache: 'no-store'`, and supports manual sync via the **刷新 REFRESH** button. On fetch failure, it shows an amber `SIGNAL LOST` state while keeping the last rendered snapshot intact.

---

## 状态更新 CLI / Updating `data/status.json`

使用 `scripts/update-status.mjs`（Node >= 18，无外部依赖）安全更新状态文件。脚本会校验字段值、刷新 `factory.updatedAt`，并通过同目录临时文件 + `fs.renameSync` 实现原子写入。

Use `scripts/update-status.mjs` (Node >= 18, zero dependencies) to update state safely with input validation, automatic `factory.updatedAt` refresh, and atomic file replacement.

### 1. 更新或创建 Agent / Update or create an agent

```bash
node scripts/update-status.mjs agent mac-agy \
  --status RUNNING \
  --task "完成 studio.sdkpod.com 看板部署验证" \
  --stage "部署" \
  --progress 90 \
  --link "https://studio.sdkpod.com"
```

可用状态 / Valid `--status`: `RUNNING` | `IDLE` | `WAITING` | `PAUSED`  
可用参数 / Options: `--status`, `--task`, `--stage`, `--progress <0-100>`, `--link <url>` (传 `""` 清除), `--name`, `--role`

> 若某个 Agent 状态为 `RUNNING` 且 `updatedAt` 超过 30 分钟未更新，看板会自动显示低亮 `STALE` 标记。  
> Any `RUNNING` agent whose `updatedAt` is older than 30 minutes automatically displays a dim `STALE` tag.

### 2. 更新或创建分集 / Update or create an episode

```bash
node scripts/update-status.mjs episode ep04 \
  --status review \
  --statusLabel "待人工验收发布" \
  --stage review \
  --credits 4137 \
  --usd 0.28 \
  --notes "三端归档完成，等待人工最终验收"
```

可用状态 / Valid `--status`: `published` | `in_progress` | `review`  
常用工位 / Station IDs (`--stage`): `script`, `voice`, `subtitles`, `art`, `render`, `archive`, `review`, `published`  
可用参数 / Options: `--status`, `--statusLabel`, `--stage`, `--title`, `--words`, `--shots`, `--credits`, `--usd`, `--notes`, `--add-link "Label=https://..."`

### 3. 追加实时日志事件 / Prepend an activity event

```bash
node scripts/update-status.mjs event \
  --agent sunny \
  --level success \
  --message "ep03 人工验收通过并完成发布"
```

可用级别 / Valid `--level`: `info` | `success` | `warn` | `error` (自动保留最近 100 条，前端展示最新 30 条 / keeps latest 100 entries, UI renders newest 30).

### 4. 自定义文件路径与帮助 / Custom file path & help

```bash
node scripts/update-status.mjs --help
node scripts/update-status.mjs event --file /tmp/status.test.json --agent sunny --level info --message "dry run"
```

---

## GitHub Pages 部署 / GitHub Pages Deployment

1. 在仓库设置 **Settings → Pages** 中将 Source 设为部署主分支根目录（`/`）。
2. 仓库根目录已包含 `CNAME`（`studio.sdkpod.com`）与 `.nojekyll`。
3. 在 DNS 服务商处为 `studio.sdkpod.com` 配置指向 `<username>.github.io` 的 `CNAME` 记录，并开启 **Enforce HTTPS**。
4. 后续只需更新并推送 `data/status.json`，看板将在 20 秒内自动同步最新状态。

1. In **Settings → Pages**, configure GitHub Pages to serve from the root directory (`/`) of your main branch.
2. Both `CNAME` (`studio.sdkpod.com`) and `.nojekyll` are preconfigured in the repo root.
3. Point DNS `CNAME` for `studio.sdkpod.com` to `<username>.github.io` and enable **Enforce HTTPS**.
4. Push updates to `data/status.json` (manually or via automation/CI) and connected dashboards refresh automatically within 20 seconds.
