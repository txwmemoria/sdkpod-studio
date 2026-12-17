/**
 * SDK PODS · X OPS — @oom_dev X operations dashboard (studio.sdkpod.com)
 * Zero-build vanilla ES module. Reads ./data/x-ops.json (cache: 'no-store') every 60s.
 * Renders with textContent only, so data can never inject markup.
 */

const DATA_URL = './data/x-ops.json';
const POLL_INTERVAL_SEC = 60;
const BEIJING_TZ = 'Asia/Shanghai';

const state = { data: null, lastSync: null, countdown: POLL_INTERVAL_SEC, fetching: false, sort: 'date', postsExpanded: false };
const POSTS_PREVIEW = 8;

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function safeUrl(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function link(url, text, className) {
  const href = safeUrl(url);
  if (!href) return el('span', className, text);
  const a = el('a', className, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

const numFmt = new Intl.NumberFormat('en-US');
const fmtNum = (n) => (typeof n === 'number' && Number.isFinite(n) ? numFmt.format(n) : '--');

const localTimeFmt = new Intl.DateTimeFormat(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
const localDateTimeFmt = new Intl.DateTimeFormat(undefined, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const beijingDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: BEIJING_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

function fmtDateTime(iso) {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '--' : localDateTimeFmt.format(new Date(ms));
}

function beijingDate(iso) {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : beijingDateFmt.format(new Date(ms));
}

/* ---------- Header ---------- */

function updateClock() {
  const tz = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
  $('live-clock').textContent = `${localTimeFmt.format(new Date())} ${tz}`.trim();
}

function setSignal(lost, detail) {
  $('live-status').className = `live-pill ${lost ? 'is-lost' : 'is-live'}`;
  $('live-status-text').textContent = lost ? '同步失败' : '已同步';
  $('signal-banner').classList.toggle('hidden', !lost);
  if (detail) $('signal-detail').textContent = detail;
}

/* ---------- Sections ---------- */

function renderHeader(d) {
  const a = d.account || {};
  $('kpi-followers').textContent = fmtNum(a.followers);
  $('kpi-following').textContent = fmtNum(a.following);
  $('kpi-posts').textContent = fmtNum(a.posts);
  $('kpi-phase').textContent = d.recovery?.phaseLabel || d.recovery?.phase || '--';
  $('kpi-likes').textContent = fmtNum(a.likes);
}

function renderOverview(d) {
  const a = d.account || {};
  $('overview-meta').textContent = `抓取于 ${fmtDateTime(a.fetchedAt)}`;
  const grid = $('overview-stats');
  grid.replaceChildren();
  // 粉丝 / 关注 / 帖子 / 喜欢 already appear in the KPI strip above; only show the extras here.
  const stats = [['被列入列表', a.listed], ['媒体', a.media]];
  for (const [label, value] of stats) {
    const box = el('div', 'mini-stat');
    box.append(el('dt', 'mini-stat-label', label), el('dd', 'mini-stat-value', fmtNum(value)));
    grid.append(box);
  }

  const milestones = [...(d.goals?.milestones || [])].sort((x, y) => x.followers - y.followers);
  const current = typeof a.followers === 'number' ? a.followers : 0;
  const next = milestones.find((m) => m.followers > current);
  const list = $('milestone-list');
  list.replaceChildren();
  let markedNext = false;
  for (const m of milestones) {
    const done = current >= m.followers;
    const isNext = !done && !markedNext && m === next;
    if (isNext) markedNext = true;
    const li = el('li', `milestone${done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`);
    li.append(el('span', '', m.label || `${m.followers} 粉`));
    li.append(el('span', 'mono', done ? '已达成' : `还差 ${fmtNum(m.followers - current)}`));
    list.append(li);
  }
  if (next) {
    const prev = [...milestones].reverse().find((m) => m.followers <= current)?.followers || 0;
    const pct = Math.max(0, Math.min(100, ((current - prev) / (next.followers - prev)) * 100));
    $('milestone-bar').style.width = `${pct.toFixed(1)}%`;
    $('milestone-progress').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('milestone-next').textContent = `下一目标 ${next.label || next.followers} · ${pct.toFixed(1)}%`;
  } else {
    $('milestone-bar').style.width = '100%';
    $('milestone-next').textContent = milestones.length ? '所有里程碑已达成' : '--';
  }
}

function renderRecovery(d) {
  const r = d.recovery || {};
  const badge = $('recovery-badge');
  badge.textContent = r.phaseLabel || r.phase || '--';
  badge.className = `x-badge ${r.phase === 'normal' ? 'is-emerald' : 'is-amber'}`;
  $('recovery-summary').textContent = r.summary || '';
  const review = $('recovery-review');
  review.replaceChildren();
  if (r.reviewStatusLabel) {
    review.append(el('span', '', '复核状态'));
    review.append(el('span', `x-badge ${r.reviewStatus === 'approved' ? 'is-emerald' : 'is-amber'}`, r.reviewStatusLabel));
  }
  if (r.since) review.append(el('span', 'mono', `自 ${r.since}`));
  const ul = $('recovery-rules');
  ul.replaceChildren();
  const stateLabel = { active: '执行中', done: '已完成', paused: '暂停' };
  for (const rule of r.rules || []) {
    const li = el('li', `rule-item${rule.status === 'done' ? ' is-done' : ''}`);
    li.append(el('span', 'rule-mark', rule.status === 'done' ? '✓' : '•'));
    li.append(el('span', 'rule-label', rule.label));
    li.append(el('span', 'rule-state', stateLabel[rule.status] || rule.status || ''));
    ul.append(li);
  }
}

function renderFollowers(d) {
  const hist = [...(d.followers?.history || [])].filter((h) => h && h.date).sort((a, b) => a.date.localeCompare(b.date));
  const target = [...(d.followers?.target || [])].filter((h) => h && h.date).sort((a, b) => a.date.localeCompare(b.date));
  const milestones = [...(d.goals?.milestones || [])].sort((a, b) => a.followers - b.followers);
  $('followers-meta').textContent = `${hist.length} 个记录点`;
  $('legend-target').classList.toggle('hidden', target.length === 0);
  $('target-note').textContent = target.length ? '' : d.followers?.targetNote || '';

  const tbody = $('followers-table').querySelector('tbody');
  tbody.replaceChildren();
  hist.forEach((h, i) => {
    const tr = el('tr');
    tr.append(el('td', 'nowrap', h.date));
    tr.append(el('td', 'num', fmtNum(h.followers)));
    const prev = i > 0 ? hist[i - 1].followers : null;
    const delta = prev === null ? null : h.followers - prev;
    const td = el('td', `num${delta > 0 ? ' delta-up' : delta < 0 ? ' delta-down' : ''}`, delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}`);
    tr.append(td);
    tr.append(el('td', 'num', fmtNum(h.following)));
    tr.append(el('td', '', h.source || ''));
    tbody.append(tr);
  });

  drawChart(hist, target, milestones);
}

function drawChart(hist, target, milestones) {
  const wrap = $('followers-chart');
  wrap.replaceChildren();
  if (!hist.length) {
    wrap.append(el('div', 'chart-empty', '暂无粉丝记录'));
    return;
  }
  const W = 900, H = 260, L = 48, R = 20, T = 16, B = 34;
  const dayMs = 86400000;
  const toDay = (s) => Date.parse(`${s}T00:00:00Z`) / dayMs;
  const xs = [...hist, ...target].map((p) => toDay(p.date));
  let xMin = Math.min(...xs), xMax = Math.max(...xs);
  if (xMax - xMin < 6) xMax = xMin + 6;
  const ys = [...hist, ...target].map((p) => p.followers);
  const cur = hist[hist.length - 1].followers;
  const nextGoal = milestones.find((m) => m.followers > cur);
  let yMin = Math.min(...ys), yMax = Math.max(...ys);
  // Only pull a milestone line into view when it is close to the recorded range,
  // otherwise the daily change would be flattened against the bottom.
  const dataMax = yMax;
  const showGoalLine = nextGoal && nextGoal.followers <= dataMax + Math.max(10, (dataMax - yMin) * 3);
  if (showGoalLine) yMax = Math.max(yMax, nextGoal.followers);
  const pad = Math.max(4, Math.round((yMax - yMin) * 0.15));
  yMin = Math.max(0, yMin - pad);
  yMax += pad;
  const X = (day) => L + ((day - xMin) / (xMax - xMin)) * (W - L - R);
  const Y = (v) => T + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - T - B);

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '每日粉丝数折线图' });

  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = Math.round(yMin + ((yMax - yMin) * i) / ticks);
    const y = Y(v);
    svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, stroke: '#E4E7EC' }));
    const t = svgEl('text', { x: L - 8, y: y + 4, 'text-anchor': 'end', fill: '#52606D', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace' });
    t.textContent = String(v);
    svg.append(t);
  }

  for (const m of milestones) {
    if (!showGoalLine && nextGoal && m.followers >= nextGoal.followers) continue;
    if (m.followers < yMin || m.followers > yMax) continue;
    const y = Y(m.followers);
    svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, stroke: '#9AA5B1', 'stroke-dasharray': '2 5' }));
    const t = svgEl('text', { x: W - R, y: y - 5, 'text-anchor': 'end', fill: '#52606D', 'font-size': 11 });
    t.textContent = m.label || String(m.followers);
    svg.append(t);
  }

  const span = Math.round(xMax - xMin);
  const step = Math.max(1, Math.ceil(span / 7));
  for (let day = Math.ceil(xMin); day <= xMax; day += step) {
    const dt = new Date(day * dayMs);
    const label = `${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    const t = svgEl('text', { x: X(day), y: H - 10, 'text-anchor': 'middle', fill: '#52606D', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace' });
    t.textContent = label;
    svg.append(t);
  }

  if (target.length) {
    const pts = target.map((p) => `${X(toDay(p.date))},${Y(p.followers)}`).join(' ');
    svg.append(svgEl('polyline', { points: pts, fill: 'none', stroke: '#0E7490', 'stroke-width': 2, 'stroke-dasharray': '6 5' }));
  }

  const pts = hist.map((p) => `${X(toDay(p.date))},${Y(p.followers)}`).join(' ');
  svg.append(svgEl('polyline', { points: pts, fill: 'none', stroke: '#059669', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  for (const p of hist) {
    const c = svgEl('circle', { cx: X(toDay(p.date)), cy: Y(p.followers), r: 4.5, fill: '#FFFFFF', stroke: '#059669', 'stroke-width': 2.5 });
    const title = svgEl('title');
    title.textContent = `${p.date}：${p.followers} 粉`;
    c.append(title);
    svg.append(c);
    const t = svgEl('text', { x: X(toDay(p.date)), y: Y(p.followers) - 10, 'text-anchor': 'middle', fill: '#1F2937', 'font-size': 12, 'font-family': 'JetBrains Mono, monospace' });
    t.textContent = String(p.followers);
    svg.append(t);
  }
  wrap.append(svg);
}

const TYPE_LABEL = { post: '原创', article: '文章', quote: '引用' };

function engagement(p) {
  return (p.likes || 0) + (p.replies || 0) + (p.reposts || 0) + (p.quotes || 0) + (p.bookmarks || 0);
}

function renderPosts(d) {
  const items = [...(d.posts?.items || [])];
  if (state.sort === 'impressions') items.sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
  else if (state.sort === 'engagement') items.sort((a, b) => engagement(b) - engagement(a) || (b.impressions || 0) - (a.impressions || 0));
  else items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  $('posts-meta').textContent = `${items.length} 条 · ${d.posts?.scope || ''} · 抓取于 ${fmtDateTime(d.posts?.fetchedAt)} · 时间为浏览器本地时区`;
  const tbody = $('posts-table').querySelector('tbody');
  tbody.replaceChildren();
  for (const p of items) {
    const tr = el('tr');
    tr.append(el('td', 'nowrap', fmtDateTime(p.createdAt)));
    tr.append(el('td', 'post-text', p.text || ''));
    const typeTd = el('td');
    typeTd.append(el('span', `x-badge${p.type === 'article' ? ' is-cyan' : ''}`, TYPE_LABEL[p.type] || p.type || '原创'));
    tr.append(typeTd);
    for (const k of ['impressions', 'likes', 'replies', 'reposts', 'bookmarks']) tr.append(el('td', 'num', fmtNum(p[k])));
    const linkTd = el('td');
    linkTd.append(link(p.url || `https://x.com/oom_dev/status/${p.id}`, '打开 ↗'));
    tr.append(linkTd);
    tbody.append(tr);
  }
  updatePostsMore(items.length);
}

function updatePostsMore(total) {
  const btn = $('posts-more');
  if (!btn) return;
  const rows = [...$('posts-table').querySelectorAll('tbody tr')];
  const collapsible = total > POSTS_PREVIEW;
  btn.classList.toggle('hidden', !collapsible);
  rows.forEach((tr, i) => tr.classList.toggle('is-collapsed', collapsible && !state.postsExpanded && i >= POSTS_PREVIEW));
  btn.textContent = state.postsExpanded ? '收起，只看前 ' + POSTS_PREVIEW + ' 条' : `展开全部 ${total} 条`;
  btn.setAttribute('aria-expanded', String(state.postsExpanded));
}

function renderBenchmarks(d) {
  const items = d.benchmarks?.items || [];
  $('benchmarks-meta').textContent = `${items.length} 条 · 抓取于 ${fmtDateTime(d.benchmarks?.fetchedAt)}`;
  const grid = $('benchmarks-grid');
  grid.replaceChildren();
  for (const b of items) {
    const card = el('article', 'bench-card');
    const top = el('div', 'bench-top');
    top.append(link(b.url, b.author || '', 'bench-author'));
    top.append(el('span', 'bench-author-meta', `${fmtNum(b.authorFollowers)} 粉 · ${beijingDate(b.createdAt)}`));
    card.append(top);
    if (b.hook) {
      const hookRow = el('div');
      hookRow.append(el('span', 'x-badge is-cyan', b.hook));
      card.append(hookRow);
    }
    card.append(el('p', 'bench-text', b.text || ''));
    const m = el('div', 'bench-metrics');
    for (const [label, v] of [['回复', b.replies], ['赞', b.likes], ['收藏', b.bookmarks], ['浏览', b.impressions]]) {
      const s = el('span');
      s.append(document.createTextNode(`${label} `), el('b', '', fmtNum(v)));
      m.append(s);
    }
    card.append(m);
    if (b.why) card.append(el('p', 'bench-why', b.why));
    card.append(link(b.url, '在 X 上查看 ↗'));
    grid.append(card);
  }
}

function emptyState(title, sub) {
  const box = el('div', 'empty-state');
  box.append(el('div', 'empty-title', title), el('div', '', sub));
  return box;
}

const DRAFT_STATUS = { idea: '选题', draft: '草稿', approved: '已确认', posted: '已发布' };

function renderDrafts(d) {
  const items = d.drafts?.items || [];
  $('drafts-count').textContent = `${items.length} 条`;
  const box = $('drafts-list');
  box.replaceChildren();
  if (!items.length) {
    box.append(emptyState('待填 · 暂无草稿', '草稿写入 data/x-ops.json 的 drafts.items 后会显示在这里。发布由本人手动完成。'));
    return;
  }
  const ul = el('ul', 'draft-list');
  for (const it of items) {
    const li = el('li', 'draft-item');
    const top = el('div', 'draft-top');
    top.append(el('span', 'mono', it.plannedDate || '未排期'), el('span', 'x-badge', DRAFT_STATUS[it.status] || it.status || ''));
    li.append(top);
    if (it.topic) li.append(el('div', 'sub-title', it.topic));
    li.append(el('p', 'draft-text', it.text || ''));
    if (it.postedUrl) li.append(link(it.postedUrl, '查看已发布 ↗'));
    ul.append(li);
  }
  box.append(ul);
}

function renderNightly(d) {
  const items = [...(d.nightly?.reviews || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('nightly-count').textContent = `${items.length} 条`;
  const box = $('nightly-list');
  box.replaceChildren();
  if (!items.length) {
    box.append(emptyState('待填 · 暂无复盘', '每晚 21:00 复盘写入 data/x-ops.json 的 nightly.reviews 后会显示在这里。'));
    return;
  }
  const ul = el('ul', 'draft-list');
  for (const r of items.slice(0, 14)) {
    const li = el('li', 'draft-item');
    const top = el('div', 'draft-top');
    top.append(el('span', 'mono', r.date || ''));
    if (typeof r.followersDelta === 'number') top.append(el('span', 'mono', `粉丝 ${r.followersDelta > 0 ? '+' : ''}${r.followersDelta}`));
    li.append(top);
    if (r.summary) li.append(el('p', 'draft-text', r.summary));
    if (r.tomorrowPlan) li.append(el('p', 'draft-text x-note', `明日计划：${r.tomorrowPlan}`));
    ul.append(li);
  }
  box.append(ul);
}

function renderAll() {
  const d = state.data;
  if (!d) return;
  renderHeader(d);
  renderOverview(d);
  renderRecovery(d);
  renderFollowers(d);
  renderPosts(d);
  renderBenchmarks(d);
  renderDrafts(d);
  renderNightly(d);
  const sync = state.lastSync ? localTimeFmt.format(state.lastSync) : '--:--:--';
  $('footer-line').textContent = `data/x-ops.json（数据更新于 ${fmtDateTime(d.updatedAt)}）· 上次同步 ${sync}`;
}

async function fetchData() {
  if (state.fetching) return;
  state.fetching = true;
  try {
    const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json || typeof json !== 'object' || !json.account) throw new Error('数据格式不正确');
    state.data = json;
    state.lastSync = new Date();
    setSignal(false);
    renderAll();
  } catch (err) {
    setSignal(true, `无法获取 data/x-ops.json（${err?.message || err}）${state.data ? '，当前保留上次同步数据。' : '。'}`);
  } finally {
    state.fetching = false;
    state.countdown = POLL_INTERVAL_SEC;
    $('poll-countdown').textContent = `${state.countdown}s`;
  }
}

function init() {
  $('refresh-btn').addEventListener('click', () => { fetchData(); fetchTrends(); });
  $('posts-more')?.addEventListener('click', () => {
    state.postsExpanded = !state.postsExpanded;
    updatePostsMore($('posts-table').querySelectorAll('tbody tr').length);
  });
  initSectionNav();
  for (const btn of document.querySelectorAll('.seg-btn[data-sort]')) {
    btn.addEventListener('click', () => {
      state.sort = btn.dataset.sort;
      for (const b of document.querySelectorAll('.seg-btn[data-sort]')) {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      }
      if (state.data) renderPosts(state.data);
    });
  }
  updateClock();
  fetchData();
  fetchTrends();
  window.setInterval(() => {
    updateClock();
    if (state.fetching) return;
    state.countdown -= 1;
    if (state.countdown <= 0) {
      fetchData();
      fetchTrends();
    } else $('poll-countdown').textContent = `${state.countdown}s`;
  }, 1000);
}

/* ---------- 近 30 天热点选题雷达 ---------- */

const TRENDS_URL = './data/trends.json';
const TREND_PLATFORMS = ['iOS', 'X', '小红书', 'YouTube'];
const trendsState = { data: null, topic: 'all', platform: 'all', error: null, expanded: new Set() };
const TREND_PREVIEW = 4;

const beijingDateTimeFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: BEIJING_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

function fmtBeijing(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '--';
  const parts = Object.fromEntries(beijingDateTimeFmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`;
}

function platformTag(p) {
  const tag = el('span', 'platform-tag', p);
  tag.dataset.platform = p;
  return tag;
}

function trendItemCard(item) {
  const card = el('article', 'trend-item');
  const top = el('div', 'trend-item-top');
  const badge = el('span', 'src-badge', item.source || '来源');
  badge.dataset.source = item.source || '';
  top.append(badge);
  if (item.date) top.append(el('span', 'mono', item.date));
  if (item.metric) top.append(el('span', 'trend-item-metric', item.metric));
  card.append(top);
  card.append(link(item.url, item.title || item.url || '未命名', 'trend-item-title'));
  if (item.summaryZh) card.append(el('p', 'trend-item-takeaway', item.summaryZh));
  const tags = el('div', 'trend-tags');
  for (const p of item.platforms || []) tags.append(platformTag(p));
  card.append(tags);
  return card;
}

function renderTrendFilters(topics) {
  const tabs = $('trends-topic-tabs');
  tabs.replaceChildren();
  const mk = (id, label) => {
    const b = el('button', `seg-btn${trendsState.topic === id ? ' is-active' : ''}`, label);
    b.type = 'button';
    b.dataset.topic = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(trendsState.topic === id));
    b.addEventListener('click', () => { trendsState.topic = id; renderTrends(); });
    return b;
  };
  tabs.append(mk('all', '全部'));
  for (const t of topics) tabs.append(mk(t.id, t.title));

  const pills = $('trends-platform-pills');
  pills.replaceChildren();
  const allItems = topics.flatMap((t) => t.items || []);
  const mkPill = (id, label, count) => {
    const b = el('button', `pill-btn${trendsState.platform === id ? ' is-active' : ''}`, label);
    b.type = 'button';
    b.dataset.platform = id;
    b.setAttribute('aria-pressed', String(trendsState.platform === id));
    b.append(el('span', 'pill-count mono', count));
    b.addEventListener('click', () => { trendsState.platform = id; renderTrends(); });
    return b;
  };
  pills.append(mkPill('all', '全部', allItems.length));
  for (const p of TREND_PLATFORMS) {
    pills.append(mkPill(p, p, allItems.filter((it) => (it.platforms || []).includes(p)).length));
  }
}

function renderTrends() {
  const body = $('trends-body');
  if (!body) return;
  const d = trendsState.data;
  if (!d) {
    body.replaceChildren();
    const box = el('div', 'empty-state');
    box.append(el('div', 'empty-title', trendsState.error ? '热点雷达数据暂时无法加载' : '正在加载热点雷达…'));
    if (trendsState.error) box.append(el('div', null, trendsState.error));
    body.append(box);
    return;
  }
  const topics = Array.isArray(d.topics) ? d.topics : [];
  $('trends-updated').textContent = `更新于 ${fmtBeijing(d.updatedAt)}（北京时间）`;
  $('trends-schedule').textContent = [d.scheduleLabel, `回溯窗口 ${d.windowDays || 30} 天`, '数据来自 last30days 多源检索与 X 公开帖子'].filter(Boolean).join(' · ');
  renderTrendFilters(topics);

  body.replaceChildren();
  const visibleTopics = topics.filter((t) => trendsState.topic === 'all' || t.id === trendsState.topic);
  let shown = 0;
  for (const t of visibleTopics) {
    const items = (t.items || []).filter((it) => trendsState.platform === 'all' || (it.platforms || []).includes(trendsState.platform));
    if (trendsState.platform !== 'all' && items.length === 0) continue;
    shown += items.length;
    const box = el('article', 'trend-topic');
    box.dataset.topicId = t.id;

    const head = el('div', 'trend-topic-head');
    const titleWrap = el('div');
    titleWrap.append(el('h3', 'trend-topic-title', t.title));
    if (t.subtitle) titleWrap.append(el('div', 'trend-topic-sub', t.subtitle));
    head.append(titleWrap);
    const tp = el('div', 'trend-tags');
    for (const p of t.platforms || []) tp.append(platformTag(p));
    head.append(tp);
    box.append(head);

    if (t.summary) box.append(el('p', 'trend-summary', t.summary));

    const cols = el('div', 'trend-cols');
    const angles = el('div', 'trend-block');
    angles.append(el('span', 'trend-block-title', '可执行选题角度'));
    const ol = el('ol', 'trend-angles');
    for (const a of t.angles || []) ol.append(el('li', null, a));
    angles.append(ol);
    const src = el('details', 'trend-block trend-sources-fold');
    src.append(el('summary', 'trend-block-title', '数据来源与检索说明'));
    const srcBody = el('div', 'trend-sources');
    srcBody.append(el('div', 'src-used', `已覆盖：${(t.sourcesUsed || []).join('、') || '--'}`));
    if ((t.sourcesLimited || []).length) {
      const ul = el('ul', 'trend-limited');
      for (const l of t.sourcesLimited) ul.append(el('li', null, l));
      srcBody.append(ul);
    }
    if (t.query) srcBody.append(el('div', 'mono', `检索词：${t.query}`));
    src.append(srcBody);
    cols.append(angles, src);
    box.append(cols);

    const grid = el('div', 'trend-items');
    const key = `${t.id}|${trendsState.platform}`;
    const expanded = trendsState.expanded.has(key);
    const visible = expanded ? items : items.slice(0, TREND_PREVIEW);
    for (const it of visible) grid.append(trendItemCard(it));
    if (!items.length) grid.append(el('div', 'trend-empty', '该主题暂无条目'));
    box.append(grid);
    if (items.length > TREND_PREVIEW) {
      const more = el('button', 'more-btn trend-more', expanded ? '收起' : `展开其余 ${items.length - TREND_PREVIEW} 条热点`);
      more.type = 'button';
      more.setAttribute('aria-expanded', String(expanded));
      more.addEventListener('click', () => {
        if (expanded) trendsState.expanded.delete(key); else trendsState.expanded.add(key);
        renderTrends();
        if (expanded) box.scrollIntoView({ block: 'nearest' });
      });
      box.append(more);
    }
    body.append(box);
  }
  if (!shown && !body.children.length) {
    body.append(el('div', 'trend-empty', '当前筛选条件下没有匹配的热点，换个主题或平台试试。'));
  }
}

async function fetchTrends() {
  try {
    const res = await fetch(`${TRENDS_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json || typeof json !== 'object' || !Array.isArray(json.topics)) throw new Error('数据格式不正确');
    trendsState.data = json;
    trendsState.error = null;
  } catch (err) {
    trendsState.error = `无法获取 data/trends.json（${err?.message || err}）${trendsState.data ? '，当前保留上次数据。' : '。'}`;
  }
  renderTrends();
}


init();

/* ---------- Section nav highlight ---------- */

function initSectionNav() {
  const links = [...document.querySelectorAll('.section-nav a')];
  if (!links.length) return;
  const targets = links
    .map((a) => ({ a, sec: document.getElementById(a.getAttribute('href').slice(1)) }))
    .filter((x) => x.sec);
  const update = () => {
    const topbarH = document.querySelector('.topbar')?.offsetHeight || 0;
    const line = topbarH + window.innerHeight * 0.25;
    let current = targets[0];
    for (const t of targets) if (t.sec.getBoundingClientRect().top <= line) current = t;
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) current = targets[targets.length - 1];
    for (const t of targets) {
      const on = t === current;
      t.a.classList.toggle('is-active', on);
      if (on) t.a.setAttribute('aria-current', 'location'); else t.a.removeAttribute('aria-current');
    }
  };
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { update(); ticking = false; });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  window.addEventListener('load', update);
  update();
}
