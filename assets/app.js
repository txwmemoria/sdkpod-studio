/**
 * SDK PODS · AI FACTORY — studio.sdkpod.com
 * Zero-build vanilla ES module dashboard controller.
 * Polls ./data/status.json every 20s with cache: 'no-store'.
 */

const POLL_INTERVAL_SEC = 20;
const STALE_THRESHOLD_MS = 30 * 60 * 1000;
const MAX_FEED_ITEMS = 30;
const CLOCK_TZ = 'Asia/Shanghai';

const state = {
  data: null,
  lastSyncDate: null,
  signalLost: false,
  lastError: '',
  isFetching: false,
  countdown: POLL_INTERVAL_SEC,
  filter: 'all',
  search: '',
  highlightedEpId: null,
};

const dom = {
  factoryTitle: document.getElementById('factory-title'),
  factoryBeacon: document.getElementById('factory-beacon'),
  factoryBeaconText: document.getElementById('factory-beacon-text'),
  activeAgentsCount: document.getElementById('active-agents-count'),
  totalAgentsCount: document.getElementById('total-agents-count'),
  liveClock: document.getElementById('live-clock'),
  lastSync: document.getElementById('last-sync'),
  pollCountdown: document.getElementById('poll-countdown'),
  pollBar: document.getElementById('poll-bar'),
  refreshBtn: document.getElementById('refresh-btn'),
  signalBanner: document.getElementById('signal-banner'),
  signalDetail: document.getElementById('signal-detail'),
  signalRetry: document.getElementById('signal-retry'),
  agentsSummary: document.getElementById('agents-summary'),
  agentsGrid: document.getElementById('agents-grid'),
  pipelineTrack: document.getElementById('pipeline-track'),
  episodesCreditsSummary: document.getElementById('episodes-credits-summary'),
  filterButtons: Array.from(document.querySelectorAll('.filter-btn')),
  searchInput: document.getElementById('episode-search'),
  searchClear: document.getElementById('search-clear'),
  episodesTbody: document.getElementById('episodes-tbody'),
  totalsScope: document.getElementById('totals-scope'),
  totalsCredits: document.getElementById('totals-credits'),
  totalsCount: document.getElementById('totals-count'),
  eventsCount: document.getElementById('events-count'),
  activityFeed: document.getElementById('activity-feed'),
  quickOpsList: document.getElementById('quick-ops-list'),
  factoryUpdated: document.getElementById('factory-updated'),
  schemaVersion: document.getElementById('schema-version'),
};

const clockTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: CLOCK_TZ,
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: CLOCK_TZ,
  hour12: false,
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const numberFormatter = new Intl.NumberFormat('en-US');

/* ---------- Safe Helpers ---------- */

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

function formatCstTime(dateOrMs) {
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return clockTimeFormatter.format(d);
}

function formatCstDateTime(iso) {
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return '--';
  return `${dateTimeFormatter.format(new Date(ms))} CST`;
}

function formatRelativeTime(iso) {
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return '未知时间';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 0) return '刚刚';
  if (diffSec < 45) return `${diffSec}秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}天前`;
}

function isAgentStale(agent) {
  if (!agent || agent.status !== 'RUNNING') return false;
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

function createCornerBrackets(parent) {
  for (const pos of ['tl', 'tr', 'bl', 'br']) {
    const c = el('span', `corner ${pos}`);
    c.setAttribute('aria-hidden', 'true');
    parent.appendChild(c);
  }
}

/* ---------- Rendering: Telemetry & Signal State ---------- */

function updateLiveClock() {
  dom.liveClock.textContent = `${formatCstTime(new Date())} CST`;
}

function updatePollDisplay() {
  dom.pollCountdown.textContent = `${state.countdown}s`;
  const pct = (state.countdown / POLL_INTERVAL_SEC) * 100;
  dom.pollBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (state.signalLost) {
    dom.signalRetry.textContent = `RETRY IN ${state.countdown}s`;
  }
}

function renderTelemetryHeader() {
  const data = state.data;
  const factory = data?.factory ?? {};
  const agents = Array.isArray(data?.agents) ? data.agents : [];

  if (factory.name) {
    dom.factoryTitle.textContent = factory.name;
  }

  const runningCount = agents.filter((a) => a.status === 'RUNNING').length;
  dom.activeAgentsCount.textContent = data ? String(runningCount) : '--';
  dom.totalAgentsCount.textContent = data ? `/ ${agents.length} RUNNING` : '/ -- RUNNING';

  dom.lastSync.textContent = state.lastSyncDate ? formatCstTime(state.lastSyncDate) : '--:--:--';
  dom.factoryUpdated.textContent = factory.updatedAt ? formatCstDateTime(factory.updatedAt) : '--';
  dom.schemaVersion.textContent = `SCHEMA v${data?.schemaVersion ?? 1}`;

  dom.factoryBeacon.className = 'beacon';
  if (state.signalLost) {
    dom.factoryBeacon.classList.add('beacon-lost');
    dom.factoryBeaconText.textContent = 'SIGNAL LOST';
    dom.signalBanner.classList.remove('hidden');
    const syncHint = state.lastSyncDate
      ? `上次成功同步 ${formatCstTime(state.lastSyncDate)} CST，当前保留已有数据并持续重试。`
      : '尚未获取到有效数据，正在持续重试拉取 data/status.json。';
    dom.signalDetail.textContent = state.lastError ? `${syncHint}（${state.lastError}）` : syncHint;
  } else {
    dom.signalBanner.classList.add('hidden');
    const status = String(factory.status || 'ONLINE').toUpperCase();
    dom.factoryBeaconText.textContent = status;
    if (status === 'ONLINE') {
      dom.factoryBeacon.classList.add('beacon-online');
    } else if (status === 'OFFLINE') {
      dom.factoryBeacon.classList.add('beacon-offline');
    } else {
      dom.factoryBeacon.classList.add('beacon-degraded');
    }
  }
}

/* ---------- Rendering: Agent Workstations ---------- */

function renderAgents() {
  const agents = Array.isArray(state.data?.agents) ? state.data.agents : [];
  dom.agentsGrid.replaceChildren();

  const counts = { RUNNING: 0, WAITING: 0, IDLE: 0, PAUSED: 0 };
  for (const agent of agents) {
    const st = String(agent.status || 'IDLE').toUpperCase();
    if (st in counts) counts[st] += 1;
  }
  dom.agentsSummary.textContent = `${counts.RUNNING} RUNNING · ${counts.WAITING} WAITING · ${counts.IDLE} IDLE${
    counts.PAUSED > 0 ? ` · ${counts.PAUSED} PAUSED` : ''
  }`;

  if (agents.length === 0) {
    const empty = el('div', 'panel agent-card', '暂无 Agent 状态数据');
    dom.agentsGrid.appendChild(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const agent of agents) {
    const status = String(agent.status || 'IDLE').toUpperCase();
    const statusLower = status.toLowerCase();
    const stale = isAgentStale(agent);
    const pct = clampProgress(agent.progress);

    const card = el('article', `agent-card is-${statusLower}${stale ? ' is-stale' : ''}`);
    createCornerBrackets(card);

    // Header row
    const top = el('div', 'agent-top');
    const identity = el('div', 'agent-identity');
    identity.appendChild(el('h3', 'agent-name', agent.name || agent.id));
    identity.appendChild(el('p', 'agent-role', agent.role || '—'));

    const badges = el('div', 'agent-badges');
    const pill = el('span', `status-pill status-${statusLower}`);
    const dot = el('span', `status-dot${status === 'RUNNING' && !stale ? ' is-pulsing' : ''}`);
    dot.setAttribute('aria-hidden', 'true');
    pill.appendChild(dot);
    pill.appendChild(document.createTextNode(status));
    badges.appendChild(pill);

    if (stale) {
      const staleTag = el('span', 'stale-tag', 'STALE');
      staleTag.title = 'RUNNING 状态已超过 30 分钟未更新';
      badges.appendChild(staleTag);
    }

    top.appendChild(identity);
    top.appendChild(badges);
    card.appendChild(top);

    // Current task
    card.appendChild(el('p', 'agent-task', agent.task || '待命中'));

    // Stage + progress bar
    const progressBlock = el('div', 'agent-progress-block');
    const progressMeta = el('div', 'agent-progress-meta');
    progressMeta.appendChild(el('span', 'stage-pill', agent.stage || '—'));
    progressMeta.appendChild(el('span', 'progress-pct mono', `${pct}%`));
    progressBlock.appendChild(progressMeta);

    const track = el('div', 'progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuenow', String(pct));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-label', `${agent.name || agent.id} 进度`);

    const fill = el('div', `progress-fill fill-${statusLower}`);
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    progressBlock.appendChild(track);
    card.appendChild(progressBlock);

    // Footer: updatedAt (relative + absolute) + optional output link
    const footer = el('div', 'agent-footer');
    const updatedWrap = el('div', 'agent-updated');
    updatedWrap.appendChild(el('span', 'updated-rel', formatRelativeTime(agent.updatedAt)));
    updatedWrap.appendChild(el('span', 'updated-abs mono', formatCstDateTime(agent.updatedAt)));
    footer.appendChild(updatedWrap);

    const outLink = createExternalLink(agent.link, 'agent-link', 'OUTPUT ↗');
    if (outLink) {
      outLink.title = agent.link;
      footer.appendChild(outLink);
    }

    card.appendChild(footer);
    fragment.appendChild(card);
  }

  dom.agentsGrid.appendChild(fragment);
}

/* ---------- Rendering: Assembly Line Pipeline ---------- */

function createPipelineConnector(isHot) {
  const wrap = el('div', `pipeline-connector${isHot ? ' is-hot' : ''}`);
  wrap.setAttribute('aria-hidden', 'true');

  const svgNS = 'http://www.w3.org/2000/svg';

  // Horizontal connector (desktop)
  const svgH = document.createElementNS(svgNS, 'svg');
  svgH.setAttribute('class', 'connector-h');
  svgH.setAttribute('viewBox', '0 0 26 24');
  const lineH = document.createElementNS(svgNS, 'line');
  lineH.setAttribute('class', 'flow-line');
  lineH.setAttribute('x1', '0');
  lineH.setAttribute('y1', '12');
  lineH.setAttribute('x2', '20');
  lineH.setAttribute('y2', '12');
  const arrowH = document.createElementNS(svgNS, 'polygon');
  arrowH.setAttribute('class', 'flow-arrow');
  arrowH.setAttribute('points', '18,8 25,12 18,16');
  svgH.appendChild(lineH);
  svgH.appendChild(arrowH);
  wrap.appendChild(svgH);

  // Vertical connector (mobile)
  const svgV = document.createElementNS(svgNS, 'svg');
  svgV.setAttribute('class', 'connector-v');
  svgV.setAttribute('viewBox', '0 0 24 28');
  const lineV = document.createElementNS(svgNS, 'line');
  lineV.setAttribute('class', 'flow-line');
  lineV.setAttribute('x1', '12');
  lineV.setAttribute('y1', '0');
  lineV.setAttribute('x2', '12');
  lineV.setAttribute('y2', '21');
  const arrowV = document.createElementNS(svgNS, 'polygon');
  arrowV.setAttribute('class', 'flow-arrow');
  arrowV.setAttribute('points', '8,19 12,27 16,19');
  svgV.appendChild(lineV);
  svgV.appendChild(arrowV);
  wrap.appendChild(svgV);

  return wrap;
}

function focusEpisodeInMatrix(epId) {
  state.filter = 'all';
  state.search = '';
  state.highlightedEpId = epId;
  dom.searchInput.value = '';
  dom.searchClear.classList.add('hidden');
  syncFilterButtons();
  renderEpisodes();

  const row = dom.episodesTbody.querySelector(`tr[data-ep-id="${CSS.escape(epId)}"]`);
  if (row) {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderPipeline() {
  const stations = Array.isArray(state.data?.stations) ? state.data.stations : [];
  const episodes = Array.isArray(state.data?.episodes) ? state.data.episodes : [];
  dom.pipelineTrack.replaceChildren();

  if (stations.length === 0) {
    dom.pipelineTrack.appendChild(el('div', 'station-empty mono', 'NO STATIONS DEFINED'));
    return;
  }

  const byStage = new Map();
  for (const ep of episodes) {
    const key = ep.stage || '';
    if (!byStage.has(key)) byStage.set(key, []);
    byStage.get(key).push(ep);
  }

  const fragment = document.createDocumentFragment();
  stations.forEach((station, idx) => {
    const eps = byStage.get(station.id) ?? [];
    const active = eps.length > 0;
    let tone = '';
    if (station.id === 'review') tone = 'tone-review';
    else if (station.id === 'published') tone = 'tone-published';

    const node = el('div', `station-node${active ? ' is-active' : ''}${tone ? ` ${tone}` : ''}`);
    node.dataset.stationId = station.id;

    const head = el('div', 'station-head');
    head.appendChild(el('span', 'station-num mono', String(idx + 1).padStart(2, '0')));
    head.appendChild(el('span', 'station-count mono', String(eps.length)));
    node.appendChild(head);

    node.appendChild(el('div', 'station-label', station.label));
    node.appendChild(el('div', 'station-en mono', station.labelEn));

    const chipsWrap = el('div', 'station-chips');
    if (eps.length === 0) {
      chipsWrap.appendChild(el('span', 'station-empty mono', 'IDLE'));
    } else {
      for (const ep of eps) {
        const chip = el('button', `ep-chip chip-${ep.status || 'in_progress'}`);
        chip.type = 'button';
        chip.title = `${ep.id}: ${ep.title} (${ep.statusLabel || ep.status})`;
        chip.appendChild(el('span', '', ep.id));
        const dot = el('span', 'ep-chip-dot');
        dot.setAttribute('aria-hidden', 'true');
        chip.appendChild(dot);
        chip.addEventListener('click', () => focusEpisodeInMatrix(ep.id));
        chipsWrap.appendChild(chip);
      }
    }
    node.appendChild(chipsWrap);
    fragment.appendChild(node);

    if (idx < stations.length - 1) {
      const nextStation = stations[idx + 1];
      const nextHasEps = (byStage.get(nextStation.id) ?? []).length > 0;
      fragment.appendChild(createPipelineConnector(active || nextHasEps));
    }
  });

  dom.pipelineTrack.appendChild(fragment);
}

/* ---------- Rendering: Episode Matrix ---------- */

function getStationLabelMap() {
  const map = new Map();
  for (const st of state.data?.stations ?? []) {
    map.set(st.id, st);
  }
  return map;
}

function getEpisodeStatusCode(status) {
  if (status === 'published') return 'LIVE';
  if (status === 'review') return 'QA';
  return 'WIP';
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
  const stationMap = getStationLabelMap();

  // Filter counts & global totals
  const counts = { all: episodes.length, published: 0, in_progress: 0, review: 0 };
  let allCredits = 0;
  let allUsd = 0;

  for (const ep of episodes) {
    if (ep.status in counts) counts[ep.status] += 1;
    if (typeof ep.credits === 'number' && Number.isFinite(ep.credits)) allCredits += ep.credits;
    if (typeof ep.usd === 'number' && Number.isFinite(ep.usd)) allUsd += ep.usd;
  }

  for (const [key, val] of Object.entries(counts)) {
    const badge = document.querySelector(`[data-count-for="${key}"]`);
    if (badge) badge.textContent = String(val);
  }

  dom.episodesCreditsSummary.textContent = `ELEVENLABS TOTAL: ${numberFormatter.format(allCredits)} credits (~$${allUsd.toFixed(2)})`;

  const query = state.search.trim().toLowerCase();
  const filtered = episodes.filter((ep) => {
    if (state.filter !== 'all' && ep.status !== state.filter) return false;
    if (!query) return true;
    const st = stationMap.get(ep.stage);
    const haystack = [
      ep.id,
      ep.title,
      ep.status,
      ep.statusLabel,
      ep.stage,
      st?.label,
      st?.labelEn,
      ep.notes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  dom.episodesTbody.replaceChildren();

  let shownCredits = 0;
  let shownUsd = 0;

  if (filtered.length === 0) {
    const tr = el('tr', 'empty-row');
    const td = el('td', '', 'NO MATCHING EPISODES · 无匹配分集');
    td.colSpan = 7;
    tr.appendChild(td);
    dom.episodesTbody.appendChild(tr);
  } else {
    const fragment = document.createDocumentFragment();
    for (const ep of filtered) {
      if (typeof ep.credits === 'number' && Number.isFinite(ep.credits)) shownCredits += ep.credits;
      if (typeof ep.usd === 'number' && Number.isFinite(ep.usd)) shownUsd += ep.usd;

      const tr = el('tr', state.highlightedEpId === ep.id ? 'is-highlighted' : '');
      tr.dataset.epId = ep.id;

      // 1. EP ID
      const tdId = el('td');
      tdId.appendChild(el('span', 'ep-id-badge mono', ep.id));
      tr.appendChild(tdId);

      // 2. Title & Notes
      const tdTitle = el('td');
      tdTitle.appendChild(el('div', 'ep-title-text', ep.title));
      if (ep.notes) {
        tdTitle.appendChild(el('div', 'ep-notes', ep.notes));
      }
      tr.appendChild(tdTitle);

      // 3. Status pill
      const tdStatus = el('td');
      const statusPill = el('span', `ep-status-pill ep-status-${ep.status || 'in_progress'}`);
      statusPill.appendChild(el('span', 'ep-status-code mono', getEpisodeStatusCode(ep.status)));
      statusPill.appendChild(el('span', '', ep.statusLabel || ep.status));
      tdStatus.appendChild(statusPill);
      tr.appendChild(tdStatus);

      // 4. Stage
      const tdStage = el('td');
      const stInfo = stationMap.get(ep.stage);
      const stageWrap = el('div', 'ep-stage-cell');
      stageWrap.appendChild(el('span', 'ep-stage-zh', stInfo?.label || ep.stage));
      stageWrap.appendChild(el('span', 'ep-stage-id mono', stInfo?.labelEn || ep.stage));
      tdStage.appendChild(stageWrap);
      tr.appendChild(tdStage);

      // 5. Words / Shots
      const tdMetrics = el('td', 'mono');
      const hasWords = typeof ep.words === 'number' && Number.isFinite(ep.words);
      const hasShots = typeof ep.shots === 'number' && Number.isFinite(ep.shots);
      if (hasWords || hasShots) {
        const pair = el('div', 'metric-pair');
        pair.textContent = `${hasWords ? `${numberFormatter.format(ep.words)} 词` : '—'} / ${
          hasShots ? `${numberFormatter.format(ep.shots)} 镜` : '—'
        }`;
        tdMetrics.appendChild(pair);
      } else {
        tdMetrics.appendChild(el('span', 'metric-empty', '—'));
      }
      tr.appendChild(tdMetrics);

      // 6. ElevenLabs Credits (~$)
      const tdCredits = el('td', 'mono');
      const hasCredits = typeof ep.credits === 'number' && Number.isFinite(ep.credits);
      const usdFormatted = formatUsd(ep.usd);
      if (hasCredits || usdFormatted) {
        tdCredits.appendChild(
          el('span', 'metric-pair', hasCredits ? `${numberFormatter.format(ep.credits)} cr` : '—')
        );
        if (usdFormatted) {
          tdCredits.appendChild(el('span', 'metric-sub', `~${usdFormatted}`));
        }
      } else {
        tdCredits.appendChild(el('span', 'metric-empty', '—'));
      }
      tr.appendChild(tdCredits);

      // 7. Links
      const tdLinks = el('td');
      const linksWrap = el('div', 'ep-links');
      const links = Array.isArray(ep.links) ? ep.links : [];
      let validCount = 0;
      for (const item of links) {
        const a = createExternalLink(item?.url, 'ext-link-pill', `${item?.label || 'Link'} ↗`);
        if (a) {
          linksWrap.appendChild(a);
          validCount += 1;
        }
      }
      if (validCount === 0) {
        linksWrap.appendChild(el('span', 'metric-empty mono', '—'));
      }
      tdLinks.appendChild(linksWrap);
      tr.appendChild(tdLinks);

      fragment.appendChild(tr);
    }
    dom.episodesTbody.appendChild(fragment);
  }

  const isFiltered = state.filter !== 'all' || query.length > 0;
  dom.totalsScope.textContent = isFiltered ? `筛选合计（全部 ${numberFormatter.format(allCredits)} cr / ~$${allUsd.toFixed(2)}）` : '全部分集合计';
  dom.totalsCredits.textContent = `${numberFormatter.format(shownCredits)} credits (~$${shownUsd.toFixed(2)})`;
  dom.totalsCount.textContent = `${filtered.length} / ${episodes.length} EPISODES`;
}

/* ---------- Rendering: Activity Feed & Quick Ops ---------- */

function renderEvents() {
  const rawEvents = Array.isArray(state.data?.events) ? [...state.data.events] : [];
  rawEvents.sort((a, b) => {
    const tb = parseTimestamp(b?.ts);
    const ta = parseTimestamp(a?.ts);
    if (Number.isNaN(tb) && Number.isNaN(ta)) return 0;
    if (Number.isNaN(tb)) return -1;
    if (Number.isNaN(ta)) return 1;
    return tb - ta;
  });

  const events = rawEvents.slice(0, MAX_FEED_ITEMS);
  dom.eventsCount.textContent = `SHOWING ${events.length} / MAX ${MAX_FEED_ITEMS}`;
  dom.activityFeed.replaceChildren();

  if (events.length === 0) {
    dom.activityFeed.appendChild(el('li', 'activity-item mono', 'NO EVENTS LOGGED'));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const ev of events) {
    const level = ['info', 'success', 'warn', 'error'].includes(ev?.level) ? ev.level : 'info';
    const li = el('li', `activity-item level-${level}`);

    const ms = parseTimestamp(ev?.ts);
    const timeText = Number.isNaN(ms) ? '--:--:--' : formatCstTime(ms);
    const timeEl = el('time', 'event-ts mono', timeText);
    if (ev?.ts) {
      timeEl.dateTime = ev.ts;
      timeEl.title = formatCstDateTime(ev.ts);
    }

    li.appendChild(timeEl);
    li.appendChild(el('span', `event-level event-level-${level} mono`, level));
    li.appendChild(el('span', 'event-agent mono', ev?.agent || 'system'));
    li.appendChild(el('span', 'event-msg', ev?.message || ''));

    fragment.appendChild(li);
  }

  dom.activityFeed.appendChild(fragment);
}

function renderQuickOps() {
  const links = Array.isArray(state.data?.links) ? state.data.links : [];
  dom.quickOpsList.replaceChildren();

  if (links.length === 0) {
    dom.quickOpsList.appendChild(el('li', 'ops-desc mono', 'NO QUICK LINKS'));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of links) {
    const li = el('li');
    const a = createExternalLink(item?.url, 'ops-card');
    if (!a) continue;

    const head = el('div', 'ops-card-head');
    head.appendChild(el('span', 'ops-label', item.label || item.url));
    head.appendChild(el('span', 'ops-arrow', '↗'));
    a.appendChild(head);

    if (item.desc) {
      a.appendChild(el('span', 'ops-desc', item.desc));
    }
    li.appendChild(a);
    fragment.appendChild(li);
  }

  dom.quickOpsList.appendChild(fragment);
}

function renderAll() {
  renderTelemetryHeader();
  if (state.data) {
    renderAgents();
    renderPipeline();
    renderEpisodes();
    renderEvents();
    renderQuickOps();
  }
}

/* ---------- Data Fetching & Polling Loop ---------- */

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
    renderTelemetryHeader();
  } finally {
    state.isFetching = false;
    state.countdown = POLL_INTERVAL_SEC;
    dom.refreshBtn.classList.remove('is-loading');
    updatePollDisplay();
  }
}

/* ---------- Event Listeners & Init ---------- */

function bindEvents() {
  dom.refreshBtn.addEventListener('click', () => {
    fetchStatus();
  });

  for (const btn of dom.filterButtons) {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'all';
      state.highlightedEpId = null;
      syncFilterButtons();
      renderEpisodes();
    });
  }

  dom.searchInput.addEventListener('input', () => {
    state.search = dom.searchInput.value;
    state.highlightedEpId = null;
    dom.searchClear.classList.toggle('hidden', state.search.length === 0);
    renderEpisodes();
  });

  dom.searchClear.addEventListener('click', () => {
    state.search = '';
    dom.searchInput.value = '';
    dom.searchClear.classList.add('hidden');
    dom.searchInput.focus();
    renderEpisodes();
  });
}

function init() {
  bindEvents();
  updateLiveClock();
  updatePollDisplay();
  fetchStatus();

  let tickCounter = 0;
  window.setInterval(() => {
    updateLiveClock();
    tickCounter += 1;

    if (!state.isFetching) {
      state.countdown -= 1;
      if (state.countdown <= 0) {
        fetchStatus();
      } else {
        updatePollDisplay();
      }
    }

    // Periodically refresh relative timestamps & STALE indicators
    if (tickCounter % 15 === 0 && state.data) {
      renderAgents();
    }
  }, 1000);
}

init();
