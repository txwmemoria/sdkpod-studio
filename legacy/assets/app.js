/**
 * SDK PODS · AI FACTORY — studio.sdkpod.com
 * Zero-build vanilla ES module command center controller.
 * Polls ./data/status.json every 20s with cache: 'no-store'.
 */

const POLL_INTERVAL_SEC = 20;
const STALE_THRESHOLD_MS = 30 * 60 * 1000;
const MAX_FEED_ITEMS = 30;

const STEPPER_STEPS = ['脚本', '配音', '插画', '渲染', '归档', '发布'];

const state = {
  data: null,
  lastSyncDate: null,
  signalLost: false,
  lastError: '',
  isFetching: false,
  countdown: POLL_INTERVAL_SEC,
  filter: 'all',
  secondaryOpen: false,
  secondaryTab: 'activity',
};

const dom = {
  factoryTitle: document.getElementById('factory-title'),
  liveStatus: document.getElementById('live-status'),
  liveStatusText: document.getElementById('live-status-text'),
  pollCountdown: document.getElementById('poll-countdown'),
  refreshBtn: document.getElementById('refresh-btn'),
  liveClock: document.getElementById('live-clock'),
  kpiRunning: document.getElementById('kpi-running'),
  kpiActionsPill: document.getElementById('kpi-actions-pill'),
  kpiActions: document.getElementById('kpi-actions'),
  kpiPublished: document.getElementById('kpi-published'),
  signalBanner: document.getElementById('signal-banner'),
  signalDetail: document.getElementById('signal-detail'),
  signalRetry: document.getElementById('signal-retry'),
  agentsMeta: document.getElementById('agents-meta'),
  activeAgentsGrid: document.getElementById('active-agents-grid'),
  standbyGroup: document.getElementById('standby-group'),
  standbyLabel: document.getElementById('standby-label'),
  standbyPreview: document.getElementById('standby-preview'),
  standbyList: document.getElementById('standby-list'),
  actionsPanel: document.getElementById('actions-panel'),
  actionsCountBadge: document.getElementById('actions-count-badge'),
  actionsList: document.getElementById('actions-list'),
  filterButtons: Array.from(document.querySelectorAll('.seg-btn')),
  totalsText: document.getElementById('totals-text'),
  episodesGrid: document.getElementById('episodes-grid'),
  secondaryPanel: document.getElementById('secondary-panel'),
  secondaryTabs: Array.from(document.querySelectorAll('.sec-tab')),
  secondaryToggle: document.getElementById('secondary-toggle'),
  secondaryToggleText: document.getElementById('secondary-toggle-text'),
  secondaryBody: document.getElementById('secondary-body'),
  panelActivity: document.getElementById('panel-activity'),
  panelLinks: document.getElementById('panel-links'),
  activityCount: document.getElementById('activity-count'),
  linksCount: document.getElementById('links-count'),
  activityList: document.getElementById('activity-list'),
  linksGrid: document.getElementById('links-grid'),
  footerLine: document.getElementById('footer-line'),
};

/* ---------- Local Timezone Formatters (browser local tz, no hardcoded zone) ---------- */

const localTimeSecFmt = new Intl.DateTimeFormat(undefined, {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const localTimeMinFmt = new Intl.DateTimeFormat(undefined, {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
});

const localDateTimeFmt = new Intl.DateTimeFormat(undefined, {
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
});

const localTzPartFmt = new Intl.DateTimeFormat(undefined, {
  timeZoneName: 'short',
});

const numberFmt = new Intl.NumberFormat('en-US');

function getLocalShortTz(date = new Date()) {
  try {
    const parts = localTzPartFmt.formatToParts(date);
    const tz = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tz || '';
  } catch {
    return '';
  }
}

function formatLocalTimeSec(dateOrMs) {
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return localTimeSecFmt.format(d);
}

function formatLocalTimeMin(dateOrMs) {
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  if (Number.isNaN(d.getTime())) return '--:--';
  return localTimeMinFmt.format(d);
}

function formatLocalDateTime(iso) {
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return '--';
  return localDateTimeFmt.format(new Date(ms));
}

/* ---------- Safe DOM & Value Helpers ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function safeHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

function createExternalLink(url, className, text) {
  const href = safeHttpUrl(url);
  if (!href) return null;
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (className) a.className = className;
  if (text !== undefined) a.textContent = String(text);
  return a;
}

function parseTimestamp(iso) {
  if (typeof iso !== 'string' || !iso) return NaN;
  return Date.parse(iso);
}

function formatRelativeTime(iso) {
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return '未知时间';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 10) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} 天前`;
}

function isAgentStale(agent) {
  if (!agent || String(agent.status).toUpperCase() !== 'RUNNING') return false;
  const ms = parseTimestamp(agent.updatedAt);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > STALE_THRESHOLD_MS;
}

function clampProgress(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function formatUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return `$${n.toFixed(2)}`;
}

/* ---------- Header, Clock, Polling & Footer ---------- */

function updateLiveClock() {
  const now = new Date();
  const tz = getLocalShortTz(now);
  const timeStr = formatLocalTimeSec(now);
  dom.liveClock.textContent = tz ? `${timeStr} ${tz}` : timeStr;
}

function updatePollDisplay() {
  dom.pollCountdown.textContent = `${state.countdown}s`;
  if (state.signalLost) {
    dom.signalRetry.textContent = `${state.countdown}s 后重试`;
  }
}

function renderFooter() {
  const syncStr = state.lastSyncDate ? formatLocalTimeSec(state.lastSyncDate) : '--:--:--';
  dom.footerLine.textContent = `Zero-server · polling data/status.json every ${POLL_INTERVAL_SEC}s · last sync ${syncStr}`;
}

function renderHeader() {
  const data = state.data;
  const factory = data?.factory ?? {};
  const agents = Array.isArray(data?.agents) ? data.agents : [];
  const actions = Array.isArray(data?.actions) ? data.actions : [];
  const episodes = Array.isArray(data?.episodes) ? data.episodes : [];

  if (factory.name) {
    dom.factoryTitle.textContent = factory.name;
  }

  const runningCount = agents.filter((a) => String(a?.status).toUpperCase() === 'RUNNING').length;
  const actionsCount = actions.length;
  const publishedCount = episodes.filter((e) => e?.status === 'published').length;

  dom.kpiRunning.textContent = data ? String(runningCount) : '--';
  dom.kpiActions.textContent = data ? String(actionsCount) : '--';
  dom.kpiPublished.textContent = data ? String(publishedCount) : '--';
  dom.kpiActionsPill.classList.toggle('has-urgent', Boolean(data && actionsCount > 0));

  if (state.signalLost) {
    dom.liveStatus.className = 'live-pill is-lost';
    dom.liveStatusText.textContent = 'SIGNAL LOST';
    dom.signalBanner.classList.remove('hidden');
    const syncHint = state.lastSyncDate
      ? `上次同步 ${formatLocalTimeSec(state.lastSyncDate)}，当前保留上次数据并自动重试。`
      : '尚未获取到有效数据，正在持续重试拉取 data/status.json。';
    dom.signalDetail.textContent = state.lastError ? `${syncHint}（${state.lastError}）` : syncHint;
  } else {
    dom.liveStatus.className = 'live-pill is-live';
    dom.liveStatusText.textContent = 'LIVE';
    dom.signalBanner.classList.add('hidden');
  }

  renderFooter();
}

/* ---------- Tier 1 Left: Active Workstations ---------- */

function createActiveAgentCard(agent) {
  const status = String(agent.status || 'IDLE').toUpperCase();
  const statusLower = status.toLowerCase();
  const stale = isAgentStale(agent);
  const pct = clampProgress(agent.progress);

  const card = el('article', `agent-card is-${statusLower}${stale ? ' is-stale' : ''}`);

  // Top: Name + Role | Status badge (+ STALE tag)
  const top = el('div', 'agent-card-top');
  const identity = el('div', 'agent-identity');
  identity.appendChild(el('h3', 'agent-name', agent.name || agent.id));
  if (agent.role) {
    const roleEl = el('p', 'agent-role', agent.role);
    roleEl.title = agent.role;
    identity.appendChild(roleEl);
  }

  const badges = el('div', 'agent-badges');
  if (stale) {
    const staleTag = el('span', 'stale-tag mono', 'STALE');
    staleTag.title = 'RUNNING 状态超过 30 分钟未更新';
    badges.appendChild(staleTag);
  }

  const badge = el('span', `status-badge status-${statusLower} mono`);
  const dot = el('span', `status-dot${status === 'RUNNING' && !stale ? ' is-pulsing' : ''}`);
  dot.setAttribute('aria-hidden', 'true');
  badge.appendChild(dot);
  badge.appendChild(document.createTextNode(status));
  badges.appendChild(badge);

  top.appendChild(identity);
  top.appendChild(badges);
  card.appendChild(top);

  // One-line bold current task
  const taskText = agent.task || '暂无任务描述';
  const taskEl = el('p', 'agent-task', taskText);
  taskEl.title = taskText;
  card.appendChild(taskEl);

  // Slim 3px progress bar + % in mono
  const progress = el('div', 'agent-progress');
  const progressRow = el('div', 'agent-progress-row');
  progressRow.appendChild(el('span', 'agent-stage', agent.stage || '—'));
  progressRow.appendChild(el('span', 'agent-pct mono', `${pct}%`));
  progress.appendChild(progressRow);

  const track = el('div', 'progress-track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuenow', String(pct));
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-label', `${agent.name || agent.id} 进度`);

  const fill = el('div', `progress-fill is-${statusLower}`);
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  progress.appendChild(track);
  card.appendChild(progress);

  // Footer: relative updated time (absolute in title) + optional output link
  const foot = el('div', 'agent-foot');
  const timeEl = el('span', 'agent-time', formatRelativeTime(agent.updatedAt));
  if (agent.updatedAt) {
    timeEl.title = formatLocalDateTime(agent.updatedAt);
  }
  foot.appendChild(timeEl);

  const outLink = createExternalLink(agent.link, 'agent-link', '查看输出 ↗');
  if (outLink) {
    outLink.title = agent.link;
    foot.appendChild(outLink);
  }
  card.appendChild(foot);

  return card;
}

function createStandbyRow(agent) {
  const status = String(agent.status || 'IDLE').toUpperCase();
  const row = el('div', 'standby-row');

  row.appendChild(el('span', 'standby-name', agent.name || agent.id));
  row.appendChild(el('span', 'standby-status mono', status));

  const summaryText = agent.task && agent.task !== '待命' ? agent.task : agent.role || '待命';
  const taskEl = el('span', 'standby-task', summaryText);
  taskEl.title = summaryText;
  row.appendChild(taskEl);

  const right = el('div', 'standby-right');
  const linkEl = createExternalLink(agent.link, 'agent-link', '链接 ↗');
  if (linkEl) {
    linkEl.title = agent.link;
    right.appendChild(linkEl);
  }

  const timeEl = el('span', 'agent-time', formatRelativeTime(agent.updatedAt));
  if (agent.updatedAt) {
    timeEl.title = formatLocalDateTime(agent.updatedAt);
  }
  right.appendChild(timeEl);
  row.appendChild(right);

  return row;
}

function renderAgents() {
  const agents = Array.isArray(state.data?.agents) ? state.data.agents : [];

  const running = [];
  const waiting = [];
  const standby = [];

  for (const agent of agents) {
    const st = String(agent?.status || 'IDLE').toUpperCase();
    if (st === 'RUNNING') running.push(agent);
    else if (st === 'WAITING') waiting.push(agent);
    else standby.push(agent);
  }

  const active = [...running, ...waiting];
  dom.agentsMeta.textContent = `${running.length} 运行中 · ${waiting.length} 等待确认 · ${standby.length} 待命`;

  dom.activeAgentsGrid.replaceChildren();
  if (active.length === 0) {
    dom.activeAgentsGrid.appendChild(el('div', 'empty-workstations', '当前没有运行中或等待中的 Agent'));
  } else {
    const frag = document.createDocumentFragment();
    for (const agent of active) {
      frag.appendChild(createActiveAgentCard(agent));
    }
    dom.activeAgentsGrid.appendChild(frag);
  }

  if (standby.length === 0) {
    dom.standbyGroup.classList.add('hidden');
    dom.standbyList.replaceChildren();
  } else {
    dom.standbyGroup.classList.remove('hidden');
    dom.standbyLabel.textContent = `待命 ${standby.length}`;
    dom.standbyPreview.textContent = standby.map((a) => a.name || a.id).join(' · ');

    const frag = document.createDocumentFragment();
    for (const agent of standby) {
      frag.appendChild(createStandbyRow(agent));
    }
    dom.standbyList.replaceChildren(frag);
  }
}

/* ---------- Tier 1 Right: Action Required Spotlight ---------- */

function renderActions() {
  const rawActions = Array.isArray(state.data?.actions) ? [...state.data.actions] : [];
  // Sort high priority first
  rawActions.sort((a, b) => {
    const pa = a?.priority === 'high' ? 0 : 1;
    const pb = b?.priority === 'high' ? 0 : 1;
    return pa - pb;
  });

  const hasItems = rawActions.length > 0;
  dom.actionsPanel.classList.toggle('has-items', hasItems);
  dom.actionsCountBadge.textContent = String(rawActions.length);
  dom.actionsList.replaceChildren();

  if (!hasItems) {
    const empty = el('div', 'actions-empty');
    empty.appendChild(el('div', 'actions-empty-title', '全部清零 ✓'));
    empty.appendChild(el('div', 'actions-empty-sub', '没有需要你处理的事项'));
    dom.actionsList.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of rawActions) {
    const card = el('div', 'action-item');

    const top = el('div', 'action-item-top');
    top.appendChild(el('h3', 'action-title', item.title || item.id));
    if (item.priority === 'high') {
      top.appendChild(el('span', 'action-priority mono', 'HIGH'));
    }
    card.appendChild(top);

    if (item.detail) {
      card.appendChild(el('p', 'action-detail', item.detail));
    }

    const metaBits = [];
    if (item.agent) metaBits.push(`来自 ${item.agent}`);
    if (item.due) metaBits.push(`截止 ${item.due}`);
    if (item.createdAt) metaBits.push(formatRelativeTime(item.createdAt));

    if (metaBits.length > 0) {
      const meta = el('div', 'action-meta', metaBits.join(' · '));
      if (item.createdAt) {
        meta.title = formatLocalDateTime(item.createdAt);
      }
      card.appendChild(meta);
    }

    const ctaText = item.linkLabel ? `${item.linkLabel} →` : '去确认 →';
    const cta = createExternalLink(item.link, 'action-cta', ctaText);
    if (cta) {
      card.appendChild(cta);
    }

    frag.appendChild(card);
  }

  dom.actionsList.appendChild(frag);
}

/* ---------- Tier 2: Episode Production Board ---------- */

function resolveStepperState(ep) {
  const status = ep?.status || 'in_progress';
  const stage = ep?.stage || '';

  if (status === 'published' || stage === 'published') {
    return { doneCount: 6, currentIndex: -1, isReview: false };
  }
  if (status === 'review' || stage === 'review') {
    return { doneCount: 5, currentIndex: 5, isReview: true };
  }

  const stageToIndex = {
    script: 0,
    voice: 1,
    subtitles: 1,
    art: 2,
    render: 3,
    archive: 4,
  };
  const idx = stage in stageToIndex ? stageToIndex[stage] : 0;
  return { doneCount: idx, currentIndex: idx, isReview: false };
}

function createStepper(ep) {
  const { doneCount, currentIndex, isReview } = resolveStepperState(ep);
  const stepper = el('div', 'stepper');
  stepper.setAttribute('aria-label', '生产阶段进度');

  STEPPER_STEPS.forEach((label, idx) => {
    const isDone = idx < doneCount;
    const isCurrent = idx === currentIndex;
    let cls = 'step';
    if (isDone) cls += ' is-done';
    if (isCurrent) cls += isReview ? ' is-current is-review-step' : ' is-current';

    const step = el('div', cls);
    const dot = el('span', 'step-dot');
    dot.setAttribute('aria-hidden', 'true');
    step.appendChild(dot);
    step.appendChild(el('span', 'step-label', label));
    stepper.appendChild(step);
  });

  return stepper;
}

function syncFilterButtons() {
  for (const btn of dom.filterButtons) {
    const active = btn.dataset.filter === state.filter;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

function renderEpisodes() {
  const episodes = Array.isArray(state.data?.episodes) ? state.data.episodes : [];

  const published = episodes.filter((ep) => ep?.status === 'published');
  const inProgress = episodes.filter((ep) => ep?.status !== 'published');

  const counts = {
    all: episodes.length,
    in_progress: inProgress.length,
    published: published.length,
  };
  for (const [key, val] of Object.entries(counts)) {
    const badge = document.querySelector(`[data-count-for="${key}"]`);
    if (badge) badge.textContent = String(val);
  }

  let filtered = episodes;
  if (state.filter === 'published') filtered = published;
  else if (state.filter === 'in_progress') filtered = inProgress;

  let shownCredits = 0;
  let shownUsd = 0;
  for (const ep of filtered) {
    if (typeof ep?.credits === 'number' && Number.isFinite(ep.credits)) shownCredits += ep.credits;
    if (typeof ep?.usd === 'number' && Number.isFinite(ep.usd)) shownUsd += ep.usd;
  }

  const scopeLabel = state.filter === 'all' ? '全部' : state.filter === 'in_progress' ? '进行中' : '已发布';
  dom.totalsText.replaceChildren();
  dom.totalsText.appendChild(document.createTextNode(`${scopeLabel} ${filtered.length} 集 · 配音额度合计 `));
  dom.totalsText.appendChild(
    el('span', 'mono', `${numberFmt.format(shownCredits)} cr · ~$${shownUsd.toFixed(2)}`)
  );

  dom.episodesGrid.replaceChildren();

  if (filtered.length === 0) {
    dom.episodesGrid.appendChild(el('div', 'ep-empty', '当前筛选下暂无剧集'));
    return;
  }

  const frag = document.createDocumentFragment();
  for (const ep of filtered) {
    const status = ep.status || 'in_progress';
    const isReview = status === 'review' || ep.stage === 'review';
    const isPublished = status === 'published';

    const card = el('article', `ep-card${isPublished ? ' is-published' : ''}`);

    // Top row: ep id (mono) + status pill
    const top = el('div', 'ep-top');
    top.appendChild(el('span', 'ep-id mono', ep.id));

    const pillTone = isPublished ? 'is-published' : isReview ? 'is-review' : 'is-in-progress';
    const pillText = isReview ? '待验收' : ep.statusLabel || (isPublished ? '已发布' : '进行中');
    const pill = el('span', `ep-pill ${pillTone}`, pillText);
    pill.title = ep.statusLabel || pillText;
    top.appendChild(pill);
    card.appendChild(top);

    // Title (2-line clamp)
    const titleEl = el('h3', 'ep-title', ep.title || ep.id);
    titleEl.title = ep.title || ep.id;
    card.appendChild(titleEl);

    // 6-step stage stepper
    card.appendChild(createStepper(ep));

    // Credit cost badge when available
    const hasCredits = typeof ep.credits === 'number' && Number.isFinite(ep.credits);
    const usdStr = formatUsd(ep.usd);
    if (hasCredits || usdStr) {
      const metaRow = el('div', 'ep-meta-row');
      const parts = [];
      if (hasCredits) parts.push(`${numberFmt.format(ep.credits)} cr`);
      if (usdStr) parts.push(`~${usdStr}`);
      metaRow.appendChild(el('span', 'ep-cost mono', parts.join(' · ')));
      card.appendChild(metaRow);
    }

    // Quick links row
    const links = Array.isArray(ep.links) ? ep.links : [];
    const validLinks = [];
    for (const item of links) {
      const a = createExternalLink(item?.url, 'ep-link', `${item?.label || 'Link'} ↗`);
      if (a) validLinks.push(a);
    }
    if (validLinks.length > 0) {
      const linksRow = el('div', 'ep-links');
      for (const a of validLinks) {
        linksRow.appendChild(a);
      }
      card.appendChild(linksRow);
    }

    frag.appendChild(card);
  }

  dom.episodesGrid.appendChild(frag);
}

/* ---------- Tier 3: Secondary (Activity & Links, collapsed by default) ---------- */

function syncSecondaryView() {
  dom.secondaryPanel.classList.toggle('is-open', state.secondaryOpen);
  dom.secondaryBody.classList.toggle('hidden', !state.secondaryOpen);
  dom.secondaryToggle.setAttribute('aria-expanded', state.secondaryOpen ? 'true' : 'false');
  dom.secondaryToggleText.textContent = state.secondaryOpen ? '收起' : '展开';

  for (const tab of dom.secondaryTabs) {
    const isActive = state.secondaryOpen && tab.dataset.tab === state.secondaryTab;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
  }

  dom.panelActivity.classList.toggle('hidden', state.secondaryTab !== 'activity');
  dom.panelLinks.classList.toggle('hidden', state.secondaryTab !== 'links');
}

function renderEvents() {
  const raw = Array.isArray(state.data?.events) ? [...state.data.events] : [];
  raw.sort((a, b) => {
    const tb = parseTimestamp(b?.ts);
    const ta = parseTimestamp(a?.ts);
    if (Number.isNaN(tb) && Number.isNaN(ta)) return 0;
    if (Number.isNaN(tb)) return -1;
    if (Number.isNaN(ta)) return 1;
    return tb - ta;
  });

  const events = raw.slice(0, MAX_FEED_ITEMS);
  dom.activityCount.textContent = String(events.length);
  dom.activityList.replaceChildren();

  if (events.length === 0) {
    dom.activityList.appendChild(el('li', 'activity-msg', '暂无日志记录'));
    return;
  }

  const frag = document.createDocumentFragment();
  for (const ev of events) {
    const level = ['info', 'success', 'warn', 'error'].includes(ev?.level) ? ev.level : 'info';
    const li = el('li', 'activity-row');

    const dot = el('span', `level-dot level-${level}`);
    dot.setAttribute('aria-hidden', 'true');
    dot.title = level;
    li.appendChild(dot);

    const ms = parseTimestamp(ev?.ts);
    const timeEl = el('time', 'activity-time mono', Number.isNaN(ms) ? '--:--' : formatLocalTimeMin(ms));
    if (ev?.ts) {
      timeEl.dateTime = ev.ts;
      timeEl.title = formatLocalDateTime(ev.ts);
    }
    li.appendChild(timeEl);

    const agentEl = el('span', 'activity-agent mono', ev?.agent || 'system');
    agentEl.title = ev?.agent || 'system';
    li.appendChild(agentEl);

    li.appendChild(el('span', 'activity-msg', ev?.message || ''));
    frag.appendChild(li);
  }

  dom.activityList.appendChild(frag);
}

function renderLinks() {
  const links = Array.isArray(state.data?.links) ? state.data.links : [];
  dom.linksGrid.replaceChildren();

  let count = 0;
  const frag = document.createDocumentFragment();
  for (const item of links) {
    const a = createExternalLink(item?.url, 'link-card');
    if (!a) continue;
    count += 1;

    const head = el('div', 'link-card-head');
    head.appendChild(el('span', 'link-card-title', item.label || item.url));
    head.appendChild(el('span', 'link-card-arrow', '↗'));
    a.appendChild(head);

    if (item.desc) {
      a.appendChild(el('span', 'link-card-desc', item.desc));
    }

    const li = el('li');
    li.appendChild(a);
    frag.appendChild(li);
  }

  dom.linksCount.textContent = String(count);
  if (count === 0) {
    dom.linksGrid.appendChild(el('li', 'activity-msg', '暂无常用入口'));
    return;
  }
  dom.linksGrid.appendChild(frag);
}

function renderAll() {
  renderHeader();
  if (state.data) {
    renderAgents();
    renderActions();
    renderEpisodes();
    renderEvents();
    renderLinks();
  }
}

/* ---------- Data Fetching & 20s Polling ---------- */

async function fetchStatus() {
  if (state.isFetching) return;
  state.isFetching = true;
  dom.refreshBtn.classList.add('is-loading');

  try {
    const url = `./data/status.json?t=${Date.now()}`;
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const payload = await response.json();
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid JSON payload');
    }

    state.data = payload;
    state.lastSyncDate = new Date();
    state.signalLost = false;
    state.lastError = '';
    renderAll();
  } catch (err) {
    state.signalLost = true;
    state.lastError = err instanceof Error ? err.message : 'Network error';
    renderHeader();
  } finally {
    state.isFetching = false;
    state.countdown = POLL_INTERVAL_SEC;
    dom.refreshBtn.classList.remove('is-loading');
    updatePollDisplay();
  }
}

/* ---------- Events & Init ---------- */

function bindEvents() {
  dom.refreshBtn.addEventListener('click', () => {
    fetchStatus();
  });

  for (const btn of dom.filterButtons) {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'all';
      syncFilterButtons();
      renderEpisodes();
    });
  }

  for (const tab of dom.secondaryTabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab || 'activity';
      if (state.secondaryOpen && state.secondaryTab === target) {
        state.secondaryOpen = false;
      } else {
        state.secondaryTab = target;
        state.secondaryOpen = true;
      }
      syncSecondaryView();
    });
  }

  dom.secondaryToggle.addEventListener('click', () => {
    state.secondaryOpen = !state.secondaryOpen;
    syncSecondaryView();
  });
}

function init() {
  bindEvents();
  syncFilterButtons();
  syncSecondaryView();
  updateLiveClock();
  updatePollDisplay();
  renderFooter();
  fetchStatus();

  let ticks = 0;
  window.setInterval(() => {
    updateLiveClock();
    ticks += 1;

    if (!state.isFetching) {
      state.countdown -= 1;
      if (state.countdown <= 0) {
        fetchStatus();
      } else {
        updatePollDisplay();
      }
    }

    // Refresh relative timestamps & STALE markers every 15s
    if (ticks % 15 === 0 && state.data) {
      renderAgents();
      renderActions();
    }
  }, 1000);
}

init();
