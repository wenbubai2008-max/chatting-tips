'use strict';

const fs = require('fs');
const path = require('path');
const { extractTranslatableEntries, loadSourceDb } = require('./schema');
const { parseJsonl, serializeJsonl, parseCsv, serializeCsv } = require('./formats');

const CJK_RE = /[\u4e00-\u9fff]/;
const VALID_STATUSES = new Set(['new', 'done', 'source_changed', 'needs_review', 'deleted']);

function isNonChineseLocale(lang) {
  return !/^zh\b/i.test(String(lang || ''));
}

function getLangDir(translationsRoot, lang) {
  return path.join(translationsRoot, lang);
}

function loadMeta(translationsRoot, lang) {
  const metaPath = path.join(getLangDir(translationsRoot, lang), 'meta.json');
  if (fs.existsSync(metaPath)) {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  }
  const shortCode = String(lang).split('-')[0].toLowerCase();
  return {
    lang,
    primaryField: shortCode,
    primaryLangTag: shortCode,
    uiLang: lang,
    displayMode: 'monolingual',
    packId: `${lang}-standalone`,
    storageKey: `liaoliangju-${shortCode}-v2`,
    prefsKey: `liaoliangju-${shortCode}-prefs-v2`,
    isTestPack: false,
    allowCjkInTranslation: !isNonChineseLocale(lang)
  };
}

function loadStoredMessages(translationsRoot, lang) {
  const filePath = path.join(getLangDir(translationsRoot, lang), 'messages.jsonl');
  if (!fs.existsSync(filePath)) return [];
  return parseJsonl(fs.readFileSync(filePath, 'utf8'));
}

function saveStoredMessages(translationsRoot, lang, records) {
  const dir = getLangDir(translationsRoot, lang);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'messages.jsonl');
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, serializeJsonl(records), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Synchronizes the source DB entries against stored translation history for `lang`.
 * Preserves all human translation history (marks removed source entries as `deleted` rather than destroying them).
 * Reuses existing target-language texts in the canonical DB (e.g., zh-CN or existing id-ID phrases) when initializing.
 */
function syncTranslations(sourceDir, translationsRoot, lang) {
  const db = loadSourceDb(sourceDir);
  const sourceEntries = extractTranslatableEntries(db);
  const stored = loadStoredMessages(translationsRoot, lang);
  const storedMap = new Map();
  for (const rec of stored) {
    if (rec && rec.key) storedMap.set(rec.key, rec);
  }

  const activeKeys = new Set();
  const merged = [];
  const counts = { totalActive: 0, new: 0, done: 0, source_changed: 0, needs_review: 0, deleted: 0 };

  for (const entry of sourceEntries) {
    activeKeys.add(entry.key);
    counts.totalActive++;
    const prev = storedMap.get(entry.key);

    if (!prev) {
      // Check if canonical source already contains verified text for this locale (e.g. zh-CN or existing id-ID phrases)
      const prefilled = entry.existingByLang?.[lang] || '';
      const hasPrefill = Boolean(prefilled && prefilled.trim() && (!isNonChineseLocale(lang) || !CJK_RE.test(prefilled)));
      const status = hasPrefill ? 'done' : 'new';
      counts[status]++;
      merged.push({
        key: entry.key,
        recordId: entry.recordId,
        fieldType: entry.fieldType,
        contentCategory: entry.contentCategory,
        source: entry.source,
        sourceHash: entry.sourceHash,
        context: entry.context,
        targetLang: lang,
        translation: hasPrefill ? prefilled : '',
        status
      });
    } else if (prev.sourceHash !== entry.sourceHash) {
      counts.source_changed++;
      merged.push({
        key: entry.key,
        recordId: entry.recordId,
        fieldType: entry.fieldType,
        contentCategory: entry.contentCategory,
        source: entry.source,
        sourceHash: entry.sourceHash,
        context: entry.context,
        targetLang: lang,
        translation: prev.translation || '',
        previousSource: prev.source || '',
        status: 'source_changed'
      });
    } else {
      let status = prev.status || (prev.translation?.trim() ? 'done' : 'new');
      if (status === 'deleted') {
        status = prev.translation?.trim() ? 'needs_review' : 'new';
      }
      if (status === 'done' && !String(prev.translation || '').trim()) {
        status = 'new';
      }
      counts[status] = (counts[status] || 0) + 1;
      merged.push({
        key: entry.key,
        recordId: entry.recordId,
        fieldType: entry.fieldType,
        contentCategory: entry.contentCategory,
        source: entry.source,
        sourceHash: entry.sourceHash,
        context: entry.context,
        targetLang: lang,
        translation: prev.translation || '',
        status
      });
    }
  }

  // Mark removed keys as `deleted` without destroying translation history
  for (const prev of stored) {
    if (!activeKeys.has(prev.key)) {
      counts.deleted++;
      merged.push({
        ...prev,
        targetLang: lang,
        status: 'deleted'
      });
    }
  }

  return { merged, counts, sourceEntries, db };
}

function exportPack({ sourceDir, translationsRoot, lang, delta = false, format = 'jsonl', outFile }) {
  const { merged, counts } = syncTranslations(sourceDir, translationsRoot, lang);
  saveStoredMessages(translationsRoot, lang, merged);

  const selected = delta
    ? merged.filter(r => r.status === 'new' || r.status === 'source_changed' || r.status === 'needs_review' || (r.status !== 'deleted' && !String(r.translation || '').trim()))
    : merged.filter(r => r.status !== 'deleted');

  const content = format === 'csv' ? serializeCsv(selected) : serializeJsonl(selected);
  const targetPath = outFile || path.join(getLangDir(translationsRoot, lang), `export-${delta ? 'delta' : 'full'}.${format}`);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, 'utf8');

  return {
    outFile: targetPath,
    exportedCount: selected.length,
    delta,
    format,
    counts
  };
}

/**
 * Imports translated records from a JSONL or CSV file with strict validation gates.
 * Atomic: if ANY validation error occurs, throws without modifying stored translations or source DB.
 */
function importPack({ sourceDir, translationsRoot, lang, filePath }) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Import file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  const incoming = ext === '.csv' ? parseCsv(raw) : parseJsonl(raw);

  if (!Array.isArray(incoming) || incoming.length === 0) {
    throw new Error('Import file contains no translation records');
  }

  const meta = loadMeta(translationsRoot, lang);
  const { merged } = syncTranslations(sourceDir, translationsRoot, lang);
  const currentMap = new Map(merged.map(r => [r.key, r]));

  const errors = [];
  const seenImportKeys = new Set();

  for (let i = 0; i < incoming.length; i++) {
    const rec = incoming[i];
    const rowLabel = `row #${i + 1}`;

    if (!rec || typeof rec !== 'object') {
      errors.push(`${rowLabel}: invalid record object`);
      continue;
    }
    if (!rec.key || typeof rec.key !== 'string' || !rec.key.trim()) {
      errors.push(`${rowLabel}: missing stable "key"`);
      continue;
    }
    if (seenImportKeys.has(rec.key)) {
      errors.push(`${rowLabel}: duplicate key "${rec.key}" in import file`);
      continue;
    }
    seenImportKeys.add(rec.key);

    const existing = currentMap.get(rec.key);
    if (!existing) {
      errors.push(`${rowLabel}: unknown or missing source ID/key "${rec.key}"`);
      continue;
    }
    if (existing.status === 'deleted') {
      errors.push(`${rowLabel}: key "${rec.key}" was deleted from source DB`);
      continue;
    }
    if (rec.targetLang && rec.targetLang !== lang) {
      errors.push(`${rowLabel}: targetLang mismatch for "${rec.key}" (expected ${lang}, got ${rec.targetLang})`);
      continue;
    }
    if (!rec.sourceHash || rec.sourceHash !== existing.sourceHash) {
      errors.push(`${rowLabel}: stale sourceHash for "${rec.key}" (expected ${existing.sourceHash}, got ${rec.sourceHash || 'missing'}) — refusing to overwrite updated source text`);
      continue;
    }
    const trans = String(rec.translation ?? '').trim();
    if (!trans) {
      errors.push(`${rowLabel}: blank translation for "${rec.key}"`);
      continue;
    }
    if (rec.status && !VALID_STATUSES.has(rec.status)) {
      errors.push(`${rowLabel}: invalid status "${rec.status}" for "${rec.key}"`);
      continue;
    }
    if (!meta.allowCjkInTranslation && CJK_RE.test(trans)) {
      errors.push(`${rowLabel}: unexpected Chinese characters mixed into ${lang} translation for "${rec.key}": "${trans.slice(0, 40)}"`);
      continue;
    }
  }

  if (errors.length > 0) {
    const err = new Error(`Import rejected with ${errors.length} validation error(s):\n- ${errors.join('\n- ')}`);
    err.validationErrors = errors;
    throw err;
  }

  // Apply updates atomically
  let updatedCount = 0;
  for (const rec of incoming) {
    const cur = currentMap.get(rec.key);
    cur.translation = String(rec.translation).trim();
    cur.status = rec.status === 'needs_review' ? 'needs_review' : 'done';
    delete cur.previousSource;
    updatedCount++;
  }

  saveStoredMessages(translationsRoot, lang, merged);
  return { importedCount: updatedCount, lang };
}

function getStatus({ sourceDir, translationsRoot, lang }) {
  const { merged, counts } = syncTranslations(sourceDir, translationsRoot, lang);
  const pending = counts.new + counts.source_changed + counts.needs_review;
  const pctDone = counts.totalActive > 0
    ? Number(((counts.done / counts.totalActive) * 100).toFixed(2))
    : 100;
  return {
    lang,
    totalActive: counts.totalActive,
    done: counts.done,
    new: counts.new,
    source_changed: counts.source_changed,
    needs_review: counts.needs_review,
    deleted: counts.deleted,
    pendingToTranslate: pending,
    completionPct: pctDone,
    sampleMissing: merged.filter(r => r.status !== 'done' && r.status !== 'deleted').slice(0, 10).map(r => ({ key: r.key, recordId: r.recordId, fieldType: r.fieldType, status: r.status }))
  };
}

module.exports = {
  CJK_RE,
  isNonChineseLocale,
  loadMeta,
  loadStoredMessages,
  saveStoredMessages,
  syncTranslations,
  exportPack,
  importPack,
  getStatus
};
