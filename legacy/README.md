# SDK PODS · AI FACTORY (`studio.sdkpod.com`)

零构建、零后端的静态 AI 工厂实时控制中心，面向 GitHub Pages 部署（`studio.sdkpod.com`）。  
Zero-build, zero-server precision AI Factory command center for GitHub Pages (`studio.sdkpod.com`).

---

## 页面结构 / Layout Architecture

1. **精简顶栏 Header**：品牌标识、`LIVE` 状态与 20 秒轮询倒计时、手动刷新、浏览器本地时区时钟，以及 3 枚核心 KPI 胶囊（`运行中 Agents` / `待你确认` / `已发布`）。
2. **第一层 · 此刻谁在干什么 + 待你确认**：桌面端 65% / 35% 双列布局，移动端自动将 **待你确认 · ACTION REQUIRED** 置顶；活跃（`RUNNING` / `WAITING`）Agent 卡片优先展示，`IDLE` / `PAUSED` 自动折叠进“待命”分组。
3. **第二层 · 剧集进度**：响应式剧集卡片网格（4 / 2 / 1 列），支持 `全部` / `进行中` / `已发布` 筛选，内置 6 步阶段进度条（脚本 → 配音 → 插画 → 渲染 → 归档 → 发布）、配音额度合计与直达链接。
4. **第三层 · 次要信息（默认折叠）**：底部单区双标签 `实时日志 Activity`（最新 30 条）与 `常用入口 Links`，按需展开。

---

## 目录结构 / Project Structure

```text
.
├── index.html                 # 看板入口 (lang="zh-Hans")
├── favicon.svg                # 矢量图标
├── CNAME                      # GitHub Pages 自定义域名 (studio.sdkpod.com)
├── .nojekyll                  # 跳过 Jekyll 处理
├── assets/
│   ├── styles.css             # 深色高对比样式表（无依赖）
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

看板每 20 秒以 `cache: 'no-store'` 自动拉取 `./data/status.json?t=<timestamp>`，也支持点击顶部 **刷新** 按钮手动同步。如果拉取失败，顶部会切换为琥珀色 `SIGNAL LOST` 状态并保留上次有效数据。

---

## 状态更新 CLI / Updating `data/status.json`

使用 `scripts/update-status.mjs`（Node >= 18，无外部依赖）安全更新状态文件。脚本会校验字段值、刷新 `factory.updatedAt`，并通过同目录临时文件 + `fs.renameSync` 实现原子写入。

### 1. 更新或创建 Agent / Update or create an agent

```bash
node scripts/update-status.mjs agent mac-agy \
  --status RUNNING \
  --task "重构看板 UI (sdkpod-studio)" \
  --stage "编码" \
  --progress 90 \
  --link "https://studio.sdkpod.com"
```

可用状态 / Valid `--status`: `RUNNING` | `IDLE` | `WAITING` | `PAUSED`  
可用参数 / Options: `--status`, `--task`, `--stage`, `--progress <0-100>`, `--link <url>` (传 `""` 清除), `--name`, `--role`

> 若某个 Agent 状态为 `RUNNING` 且 `updatedAt` 超过 30 分钟未更新，看板会自动显示低亮 `STALE` 标记。

### 2. 管理待确认事项 / Manage action items (`data.actions`)

```bash
# 添加或更新待确认事项
node scripts/update-status.mjs action add ep03-confirm \
  --title "ep03 关键帧确认 + 上传 YouTube" \
  --detail "5 位计数器已修复并重渲染 (31cc37d)，确认后发布" \
  --link "https://drive.google.com/drive/folders/1Ha43mh6QN5Q9BugXGcWiC8968vyn-apy" \
  --linkLabel "打开 Drive 验收" \
  --agent stick-ledger \
  --priority high

# 标记已完成（从 actions 移除并自动追加一条 success 日志）
node scripts/update-status.mjs action done ep03-confirm
```

可用参数 / Options (`action add`): `--title`, `--detail`, `--link`, `--linkLabel`, `--agent`, `--priority <high|normal>`, `--due`

### 3. 更新或创建分集 / Update or create an episode

```bash
node scripts/update-status.mjs episode ep05 \
  --title "ep05 · 选题与脚本分镜包（Bot 2）" \
  --status in_progress \
  --statusLabel "Bot 2 脚本包进行中" \
  --stage script \
  --add-link "Issue=https://github.com/txwmemoria/stick-ledger/issues/12"
```

可用状态 / Valid `--status`: `published` | `in_progress` | `review`  
可用工位 / Station IDs (`--stage`): `script`, `voice`, `subtitles`, `art`, `render`, `archive`, `review`, `published`  
可用参数 / Options: `--status`, `--statusLabel`, `--stage`, `--title`, `--words`, `--shots`, `--credits`, `--usd`, `--notes`, `--add-link "Label=https://..."`

### 4. 追加实时日志事件 / Prepend an activity event

```bash
node scripts/update-status.mjs event \
  --agent sunny \
  --level success \
  --message "ep03 人工验收通过并完成发布"
```

可用级别 / Valid `--level`: `info` | `success` | `warn` | `error`（自动保留最近 100 条，前端展示最新 30 条）。

### 5. 自定义文件路径与帮助 / Custom file path & help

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
