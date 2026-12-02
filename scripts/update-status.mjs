#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_FILE = path.resolve(__dirname, '..', 'data', 'status.json');

const VALID_AGENT_STATUSES = new Set(['RUNNING', 'IDLE', 'WAITING', 'PAUSED']);
const VALID_EPISODE_STATUSES = new Set(['published', 'in_progress', 'review']);
const VALID_EVENT_LEVELS = new Set(['info', 'success', 'warn', 'error']);
const MAX_EVENTS = 100;

const DEFAULT_EPISODE_STATUS_LABELS = {
  published: '已发布',
  in_progress: '生产中',
  review: '待人工验收发布',
};

const DEFAULT_EPISODE_STAGES = {
  published: 'published',
  in_progress: 'script',
  review: 'review',
};

function printHelp() {
  const help = `SDK PODS · AI FACTORY — status.json updater (zero-dep Node >=18)

Usage:
  node scripts/update-status.mjs agent <id> [options]
  node scripts/update-status.mjs episode <id> [options]
  node scripts/update-status.mjs event [options]

Global options:
  --file <path>          Override status.json path (default: data/status.json)
  -h, --help             Show this help message

Subcommand: agent <id>
  Creates the agent if missing, updates fields and updatedAt (local ISO8601).
  --status <STATUS>      RUNNING | IDLE | WAITING | PAUSED
  --task <text>          Current task description
  --stage <text>         Current stage label
  --progress <0-100>     Numeric progress percentage (0..100)
  --link <url>           Optional output URL (http/https; pass "" to clear)
  --name <text>          Display name
  --role <text>          Role description

Subcommand: episode <id>
  Creates the episode if missing or updates fields.
  --status <status>      published | in_progress | review
  --statusLabel <text>   Human-readable status label
  --stage <stationId>    Pipeline station id (e.g. script, render, archive, review, published)
  --title <text>         Episode title
  --words <N>            Word count (non-negative integer)
  --shots <N>            Shot count (non-negative integer)
  --credits <N>          ElevenLabs credits used (non-negative integer)
  --usd <N>              Estimated USD cost (non-negative number)
  --notes <text>         Notes (pass "" to clear)
  --add-link <lbl=url>   Add or update a link entry (repeatable)

Subcommand: event
  Prepends a new activity log entry and keeps the most recent 100 entries.
  --agent <id>           Agent identifier (required)
  --level <level>        info | success | warn | error (default: info)
  --message <text>       Event message (required)

Examples:
  node scripts/update-status.mjs agent mac-agy --status RUNNING --progress 80 --task "验证看板渲染"
  node scripts/update-status.mjs episode ep04 --status review --statusLabel "待人工验收发布" --stage review
  node scripts/update-status.mjs event --agent sunny --level success --message "studio.sdkpod.com 已上线"
`;
  process.stdout.write(help);
}

function fail(message) {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
}

function formatLocalIsoNow(date = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMin);
  const offH = pad(Math.floor(absOffset / 60));
  const offM = pad(absOffset % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offH}:${offM}`;
}

function validateHttpUrl(value, fieldName) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    fail(`Invalid URL for ${fieldName}: "${value}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    fail(`${fieldName} must use http:// or https:// protocol: "${value}"`);
  }
  return parsed.href;
}

function parseNonNegativeNumber(raw, fieldName, { integer = false, max = Infinity } = {}) {
  if (raw === '' || raw === null || raw === undefined) {
    fail(`${fieldName} requires a numeric value`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    fail(`Invalid number for ${fieldName}: "${raw}"`);
  }
  if (num < 0 || num > max) {
    fail(`${fieldName} must be between 0 and ${max} (got ${raw})`);
  }
  if (integer && !Number.isInteger(num)) {
    fail(`${fieldName} must be an integer (got ${raw})`);
  }
  return num;
}

function parseArgs(argv) {
  const positionals = [];
  const flags = new Map();
  const multiFlags = new Map();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      flags.set('help', true);
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      let key;
      let val;
      if (eqIdx !== -1) {
        key = token.slice(2, eqIdx);
        val = token.slice(eqIdx + 1);
      } else {
        key = token.slice(2);
        if (i + 1 >= argv.length) {
          fail(`Missing value for option --${key}`);
        }
        val = argv[i + 1];
        i += 1;
      }
      if (!key) {
        fail(`Invalid option "${token}"`);
      }
      if (key === 'add-link') {
        const list = multiFlags.get(key) ?? [];
        list.push(val);
        multiFlags.set(key, list);
      } else {
        flags.set(key, val);
      }
      continue;
    }
    if (token.startsWith('-') && token.length > 1) {
      fail(`Unknown option "${token}". Use --help for usage.`);
    }
    positionals.push(token);
  }

  return { positionals, flags, multiFlags };
}

function assertAllowedFlags(flags, multiFlags, allowed) {
  for (const key of flags.keys()) {
    if (!allowed.has(key)) {
      fail(`Unknown option --${key}. Use --help for usage.`);
    }
  }
  for (const key of multiFlags.keys()) {
    if (!allowed.has(key)) {
      fail(`Unknown option --${key}. Use --help for usage.`);
    }
  }
}

function readStatusFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    fail(`Cannot read status file "${filePath}": ${err.message}`);
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    fail(`Invalid JSON in "${filePath}": ${err.message}`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    fail(`Status file "${filePath}" must contain a JSON object`);
  }
  if (!data.factory || typeof data.factory !== 'object') {
    data.factory = { name: 'SDK PODS · AI FACTORY', updatedAt: formatLocalIsoNow(), status: 'ONLINE' };
  }
  if (!Array.isArray(data.agents)) data.agents = [];
  if (!Array.isArray(data.episodes)) data.episodes = [];
  if (!Array.isArray(data.events)) data.events = [];
  return data;
}

function writeStatusAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.tmp`);
  const content = `${JSON.stringify(data, null, 2)}\n`;

  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // ignore cleanup error
    }
    fail(`Failed to write "${filePath}" atomically: ${err.message}`);
  }
}

function handleAgent(data, id, flags, multiFlags, now) {
  if (!id || !id.trim()) {
    fail('Subcommand "agent" requires an <id> argument.');
  }
  const allowed = new Set(['file', 'status', 'task', 'stage', 'progress', 'link', 'name', 'role']);
  assertAllowedFlags(flags, multiFlags, allowed);

  const patch = {};
  if (flags.has('status')) {
    const status = String(flags.get('status')).toUpperCase();
    if (!VALID_AGENT_STATUSES.has(status)) {
      fail(`Invalid agent --status "${flags.get('status')}". Allowed: ${[...VALID_AGENT_STATUSES].join(', ')}`);
    }
    patch.status = status;
  }
  if (flags.has('progress')) {
    patch.progress = parseNonNegativeNumber(flags.get('progress'), '--progress', { max: 100 });
  }
  if (flags.has('task')) patch.task = String(flags.get('task'));
  if (flags.has('stage')) patch.stage = String(flags.get('stage'));
  if (flags.has('name')) {
    const name = String(flags.get('name')).trim();
    if (!name) fail('--name cannot be empty');
    patch.name = name;
  }
  if (flags.has('role')) patch.role = String(flags.get('role'));
  if (flags.has('link')) {
    const linkVal = String(flags.get('link')).trim();
    patch.link = linkVal === '' ? null : validateHttpUrl(linkVal, '--link');
  }

  let agent = data.agents.find((a) => a.id === id);
  const isNew = !agent;
  if (isNew) {
    agent = {
      id,
      name: patch.name ?? id,
      role: patch.role ?? '',
      status: patch.status ?? 'IDLE',
      task: patch.task ?? '',
      stage: patch.stage ?? '',
      progress: patch.progress ?? 0,
      updatedAt: now,
    };
    if (patch.link) {
      agent.link = patch.link;
    }
    data.agents.push(agent);
  } else {
    if (patch.name !== undefined) agent.name = patch.name;
    if (patch.role !== undefined) agent.role = patch.role;
    if (patch.status !== undefined) agent.status = patch.status;
    if (patch.task !== undefined) agent.task = patch.task;
    if (patch.stage !== undefined) agent.stage = patch.stage;
    if (patch.progress !== undefined) agent.progress = patch.progress;
    if (patch.link === null) {
      delete agent.link;
    } else if (patch.link !== undefined) {
      agent.link = patch.link;
    }
    agent.updatedAt = now;
  }

  return `${isNew ? 'Created' : 'Updated'} agent "${id}" (${agent.status}, ${agent.progress}%)`;
}

function handleEpisode(data, id, flags, multiFlags, now) {
  if (!id || !id.trim()) {
    fail('Subcommand "episode" requires an <id> argument.');
  }
  const allowed = new Set([
    'file',
    'status',
    'statusLabel',
    'stage',
    'title',
    'words',
    'shots',
    'credits',
    'usd',
    'notes',
    'add-link',
  ]);
  assertAllowedFlags(flags, multiFlags, allowed);

  const patch = {};
  if (flags.has('status')) {
    const status = String(flags.get('status'));
    if (!VALID_EPISODE_STATUSES.has(status)) {
      fail(`Invalid episode --status "${status}". Allowed: ${[...VALID_EPISODE_STATUSES].join(', ')}`);
    }
    patch.status = status;
  }
  if (flags.has('statusLabel')) {
    const label = String(flags.get('statusLabel')).trim();
    if (!label) fail('--statusLabel cannot be empty');
    patch.statusLabel = label;
  }
  if (flags.has('stage')) {
    const stage = String(flags.get('stage')).trim();
    if (!stage) fail('--stage cannot be empty');
    patch.stage = stage;
  }
  if (flags.has('title')) {
    const title = String(flags.get('title')).trim();
    if (!title) fail('--title cannot be empty');
    patch.title = title;
  }
  if (flags.has('words')) {
    patch.words = parseNonNegativeNumber(flags.get('words'), '--words', { integer: true });
  }
  if (flags.has('shots')) {
    patch.shots = parseNonNegativeNumber(flags.get('shots'), '--shots', { integer: true });
  }
  if (flags.has('credits')) {
    patch.credits = parseNonNegativeNumber(flags.get('credits'), '--credits', { integer: true });
  }
  if (flags.has('usd')) {
    patch.usd = parseNonNegativeNumber(flags.get('usd'), '--usd');
  }
  if (flags.has('notes')) {
    const notes = String(flags.get('notes'));
    patch.notes = notes === '' ? null : notes;
  }

  const parsedLinks = [];
  for (const rawLink of multiFlags.get('add-link') ?? []) {
    const eqIdx = rawLink.indexOf('=');
    if (eqIdx <= 0) {
      fail(`Invalid --add-link "${rawLink}". Expected format: Label=https://...`);
    }
    const label = rawLink.slice(0, eqIdx).trim();
    const url = validateHttpUrl(rawLink.slice(eqIdx + 1).trim(), '--add-link');
    if (!label) fail(`Empty label in --add-link "${rawLink}"`);
    parsedLinks.push({ label, url });
  }

  let ep = data.episodes.find((e) => e.id === id);
  const isNew = !ep;
  if (isNew) {
    const status = patch.status ?? 'in_progress';
    ep = {
      id,
      title: patch.title ?? id,
      status,
      statusLabel: patch.statusLabel ?? DEFAULT_EPISODE_STATUS_LABELS[status],
      stage: patch.stage ?? DEFAULT_EPISODE_STAGES[status],
      links: [],
    };
    if (patch.words !== undefined) ep.words = patch.words;
    if (patch.shots !== undefined) ep.shots = patch.shots;
    if (patch.credits !== undefined) ep.credits = patch.credits;
    if (patch.usd !== undefined) ep.usd = patch.usd;
    if (patch.notes) ep.notes = patch.notes;
    data.episodes.push(ep);
  } else {
    if (patch.title !== undefined) ep.title = patch.title;
    if (patch.status !== undefined) ep.status = patch.status;
    if (patch.statusLabel !== undefined) ep.statusLabel = patch.statusLabel;
    if (patch.stage !== undefined) ep.stage = patch.stage;
    if (patch.words !== undefined) ep.words = patch.words;
    if (patch.shots !== undefined) ep.shots = patch.shots;
    if (patch.credits !== undefined) ep.credits = patch.credits;
    if (patch.usd !== undefined) ep.usd = patch.usd;
    if (patch.notes === null) {
      delete ep.notes;
    } else if (patch.notes !== undefined) {
      ep.notes = patch.notes;
    }
    if (!Array.isArray(ep.links)) ep.links = [];
  }

  for (const entry of parsedLinks) {
    const existing = ep.links.find((l) => l.label === entry.label);
    if (existing) {
      existing.url = entry.url;
    } else {
      ep.links.push(entry);
    }
  }

  void now;
  return `${isNew ? 'Created' : 'Updated'} episode "${id}" (${ep.status}, stage=${ep.stage})`;
}

function handleEvent(data, flags, multiFlags, now) {
  const allowed = new Set(['file', 'agent', 'level', 'message']);
  assertAllowedFlags(flags, multiFlags, allowed);

  const agent = flags.has('agent') ? String(flags.get('agent')).trim() : '';
  if (!agent) {
    fail('Subcommand "event" requires --agent <id>');
  }
  const message = flags.has('message') ? String(flags.get('message')).trim() : '';
  if (!message) {
    fail('Subcommand "event" requires --message "<text>"');
  }
  const level = flags.has('level') ? String(flags.get('level')).toLowerCase() : 'info';
  if (!VALID_EVENT_LEVELS.has(level)) {
    fail(`Invalid event --level "${flags.get('level')}". Allowed: ${[...VALID_EVENT_LEVELS].join(', ')}`);
  }

  data.events.unshift({
    ts: now,
    agent,
    level,
    message,
  });
  if (data.events.length > MAX_EVENTS) {
    data.events = data.events.slice(0, MAX_EVENTS);
  }

  return `Recorded event [${level}] from "${agent}" (${data.events.length} total)`;
}

function main() {
  const { positionals, flags, multiFlags } = parseArgs(process.argv.slice(2));

  if (flags.get('help') || positionals.length === 0) {
    printHelp();
    process.exit(flags.get('help') ? 0 : 1);
  }

  const command = positionals[0];
  const targetFile = flags.has('file') ? path.resolve(String(flags.get('file'))) : DEFAULT_FILE;
  const now = formatLocalIsoNow();
  const data = readStatusFile(targetFile);

  let summary;
  switch (command) {
    case 'agent':
      if (positionals.length > 2) {
        fail(`Unexpected extra arguments for "agent": ${positionals.slice(2).join(' ')}`);
      }
      summary = handleAgent(data, positionals[1], flags, multiFlags, now);
      break;
    case 'episode':
      if (positionals.length > 2) {
        fail(`Unexpected extra arguments for "episode": ${positionals.slice(2).join(' ')}`);
      }
      summary = handleEpisode(data, positionals[1], flags, multiFlags, now);
      break;
    case 'event':
      if (positionals.length > 1) {
        fail(`Unexpected positional arguments for "event": ${positionals.slice(1).join(' ')}`);
      }
      summary = handleEvent(data, flags, multiFlags, now);
      break;
    default:
      fail(`Unknown subcommand "${command}". Expected: agent, episode, or event. Use --help for usage.`);
  }

  data.factory.updatedAt = now;
  writeStatusAtomic(targetFile, data);
  process.stdout.write(`${summary} -> ${targetFile}\n`);
}

main();
