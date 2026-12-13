#!/usr/bin/env node
// session-clear: いまの会話のコンテキストの使用量を測り、閾値の段階を判定する。
// 使い方: node .claude/scripts/context-usage.js [--transcript <path>]
// 出力: 1 行の JSON。失敗したときは {"error": "..."} を出して終了コード 1。
// Claude Code の会話の記録（トランスクリプト）を読むだけで、何も書き込まない。
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// 上限が 1M トークンのモデル。ここにないモデルは 200K とみなす（安全側）。
// モデルが増えたら、この表を直した版を出す。
const ONE_MILLION_MODELS = [
  'claude-fable-5-2', 'claude-fable-5-1', 'claude-fable-5',
  'claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6',
  'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-sonnet-4-6',
  'claude-haiku-5-5',
];
const DEFAULT_WINDOW = 200000;
const DEFAULT_THRESHOLDS_PERCENT = [50, 70, 80, 90];

function fail(message) {
  process.stdout.write(JSON.stringify({ error: message }) + '\n');
  process.exit(1);
}

function readConfig() {
  const file = path.join(__dirname, '..', 'session-clear.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`設定ファイルを読めません: ${file}: ${e.message}`);
  }
}

function newestJsonl(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => path.join(dir, f))
    .map((f) => ({ f, t: fs.statSync(f).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files.length ? files[0].f : null;
}

function findTranscript() {
  const i = process.argv.indexOf('--transcript');
  if (i !== -1 && process.argv[i + 1]) return { file: process.argv[i + 1], how: 'argument' };

  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const projects = path.join(configDir, 'projects');
  if (!fs.existsSync(projects)) fail(`会話の記録の置き場が見つかりません: ${projects}`);

  // Claude Code が Bash に渡すセッション ID でファイルを特定する。同じリポジトリで
  // 複数の会話を開いていても取り違えない。
  const id = process.env.CLAUDE_CODE_SESSION_ID;
  if (id) {
    for (const d of fs.readdirSync(projects)) {
      const f = path.join(projects, d, `${id}.jsonl`);
      if (fs.existsSync(f)) return { file: f, how: 'session-id' };
    }
  }

  // 代わりに、作業ディレクトリに対応する置き場のいちばん新しい記録を使う。
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    const f = newestJsonl(path.join(projects, dir.replace(/[^A-Za-z0-9]/g, '-')));
    if (f) return { file: f, how: 'newest-in-project' };
    if (path.dirname(dir) === dir) break;
  }
  fail('いまの会話の記録が見つかりません');
}

function lastUsage(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    fail(`会話の記録を読めません: ${file}: ${e.message}`);
  }
  let last = null;
  for (const line of text.split('\n')) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== 'assistant' || o.isSidechain) continue;
    const m = o.message || {};
    if (!m.usage || !m.model || m.model === '<synthetic>') continue;
    last = m;
  }
  if (!last) fail(`会話の記録に使用量がありません: ${file}`);
  const u = last.usage;
  const used = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  return { used, model: last.model };
}

function contextWindow(model, config) {
  if (Number.isFinite(config.context_window_tokens)) {
    return { tokens: config.context_window_tokens, source: 'config' };
  }
  const id = String(model).replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
  if (/\[1m\]$/i.test(model) || ONE_MILLION_MODELS.includes(id)) {
    return { tokens: 1000000, source: 'model-table' };
  }
  return { tokens: DEFAULT_WINDOW, source: 'default' };
}

function thresholds(windowTokens, config) {
  if (Array.isArray(config.thresholds_tokens) && config.thresholds_tokens.length) {
    return config.thresholds_tokens.map(Number).sort((a, b) => a - b);
  }
  const percents = Array.isArray(config.thresholds_percent) && config.thresholds_percent.length
    ? config.thresholds_percent
    : DEFAULT_THRESHOLDS_PERCENT;
  return percents.map((p) => Math.round(windowTokens * Number(p) / 100)).sort((a, b) => a - b);
}

const config = readConfig();
const { file, how } = findTranscript();
const { used, model } = lastUsage(file);
const win = contextWindow(model, config);
const ts = thresholds(win.tokens, config);
const level = ts.filter((t) => used >= t).length;

process.stdout.write(JSON.stringify({
  used_tokens: used,
  context_window_tokens: win.tokens,
  context_window_source: win.source,
  used_percent: Math.round(used / win.tokens * 1000) / 10,
  model,
  thresholds_tokens: ts,
  level,
  levels: ts.length,
  next_threshold_tokens: level < ts.length ? ts[level] : null,
  transcript_found_by: how,
}) + '\n');
