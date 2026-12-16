# SDK PODS · X OPS (`studio.sdkpod.com`)

`@oom_dev` 的 X 运营看板，零构建、零后端的静态页面，部署在 GitHub Pages（`studio.sdkpod.com`）。
页面每 60 秒读取一次 `data/x-ops.json`，数据更新后无需重新部署代码。

旧版「AI FACTORY」控制中心已完整归档到 [`legacy/`](./legacy/)，访问 `https://studio.sdkpod.com/legacy/` 仍可使用。
注意：旧看板读取的是 `legacy/data/status.json`（归档时的快照）；原来的自动同步仍然写入 `data/status.json`，不会影响新首页。

## 页面内容

1. **账号概览**：粉丝、关注、帖子总数等（来自 X API），以及 200 / 500 / 1000 粉里程碑进度。
2. **恢复期状态**：当前阶段、复核状态和恢复期规则清单。
3. **每日粉丝追踪**：SVG 折线图 + 记录表（日期、粉丝、较上次变化、来源），可选目标曲线（虚线）。
4. **帖子表现**：最近原创帖，含时间、内容、类型、浏览、赞、回复、转发、收藏和 X 链接，可按时间 / 浏览 / 互动排序。
5. **参考帖 Benchmark**：同领域近期回复较多的真实帖子，附开头类型和学习要点。
6. **草稿队列** 与 **每晚 21:00 复盘**：结构化区域，初始为空并标注「待填」。

## 目录结构

```text
.
├── index.html                 # X 运营看板首页
├── assets/
│   ├── styles.css             # 深色样式（沿用旧看板配色）
│   └── app.js                 # 原生 ES Module，读取 data/x-ops.json
├── data/
│   ├── x-ops.json             # 看板唯一数据源
│   ├── x-ops.schema.json      # JSON Schema (draft 2020-12)
│   └── status.json            # 旧看板数据（保留，供原有自动同步继续写入）
├── legacy/                    # 旧版 AI FACTORY 看板完整备份
├── CNAME
└── favicon.svg
```

## `data/x-ops.json` 结构

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 固定为 `1` |
| `updatedAt` | 数据最后更新时间（ISO 8601） |
| `account` | `username`, `userId`, `displayName`, `verified`, `url`, `fetchedAt`, `followers`, `following`, `posts`, `likes`, `listed`, `media` |
| `recovery` | `phase` (`recovery` \| `normal` \| `restricted`), `phaseLabel`, `since`, `summary`, `reviewStatus` (`pending` \| `approved` \| `denied` \| `none`), `reviewStatusLabel`, `rules[]`（`id`, `label`, `status`: `active` \| `done` \| `paused`） |
| `goals.milestones[]` | `followers`, `label` |
| `followers.history[]` | `date`（北京时间 `YYYY-MM-DD`）, `followers`, `following`（可为 `null`）, `source`。每天最多追加一条；同一天重复运行时覆盖当天那条 |
| `followers.target[]` | 可选目标曲线：`date`, `followers`。为空时不画虚线 |
| `posts.items[]` | `id`, `url`, `createdAt`（UTC ISO）, `type` (`post` \| `article` \| `quote`), `text`, `impressions`, `likes`, `replies`, `reposts`, `quotes`, `bookmarks` |
| `benchmarks.items[]` | `id`, `url`, `author`, `authorName`, `authorFollowers`, `createdAt`, `text`, 各项互动数, `hook`, `why` |
| `drafts.items[]` | `id`, `plannedDate`, `topic`, `text`, `format`, `status` (`idea` \| `draft` \| `approved` \| `posted`), `postedUrl` |
| `nightly.reviews[]` | `date`, `bestPostId`, `followersDelta`, `summary`, `tomorrowPlan` |

### 定时刷新建议

1. 用 X API 读取 `@oom_dev`（user id `54071447`）的 `public_metrics` 和最近原创帖（`get_users_posts`，排除回复和转推）。
2. 更新 `account`、`posts.items`，并向 `followers.history` 追加当天（北京时间）的记录。
3. 更新 `updatedAt`，校验 JSON 合法后提交。
4. 所有数字必须来自实际抓取；本仓库和网站都是公开的，只写入可公开的内容。

## 本地预览

```bash
python3 -m http.server 8080
# http://localhost:8080/         新看板
# http://localhost:8080/legacy/  旧看板
```

## 部署

GitHub Pages：Source 为 `main` 分支根目录，自定义域名 `studio.sdkpod.com`（见 `CNAME`）。合并到 `main` 后自动发布。
