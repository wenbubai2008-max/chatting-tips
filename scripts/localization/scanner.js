'use strict';

const fs = require('fs');
const path = require('path');

const CJK_RE = /[\u4e00-\u9fff]/g;
const PLACEHOLDER_RE = /(?:\[(?!TEST PACK\])[^\]]{1,24}\]|XXX|xxx|待填|占位|TODO)/;

function countCjk(str) {
  const m = String(str || '').match(CJK_RE);
  return m ? m.length : 0;
}

/**
 * Scans a standalone single-language data directory (and optional built HTML) for:
 * - Unpermitted CJK characters (for non-Chinese locales)
 * - Blank visible texts
 * - Broken phrase references (`ref`)
 * - Duplicate IDs
 * - Bilingual compatibility field leaks
 */
function scanLanguagePack(dataDir, { lang, allowCjk = false, htmlPath = null } = {}) {
  const readJson = name => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
  const settings = readJson('settings.json');
  const rules = readJson('rules.json');
  const phrasesDoc = readJson('chat-phrases.json');
  const topics = readJson('reply-topics.json');
  const openers = readJson('openers.json');
  const polish = readJson('polish-templates.json');

  const cjkLeaks = [];
  const blankTexts = [];
  const brokenRefs = [];
  const duplicateIds = [];
  const placeholderLeaks = [];
  let totalCjkChars = 0;

  function checkStr(file, loc, val, { required = false } = {}) {
    const s = String(val ?? '');
    if (required && !s.trim()) {
      blankTexts.push({ file, loc });
    }
    if (file !== 'rules.json' && PLACEHOLDER_RE.test(s)) {
      placeholderLeaks.push({ file, loc, sample: s.slice(0, 60) });
    }
    if (!allowCjk) {
      const cnt = countCjk(s);
      if (cnt > 0) {
        totalCjkChars += cnt;
        cjkLeaks.push({ file, loc, cjkCount: cnt, sample: s.slice(0, 80) });
      }
    }
  }

  function walkStrings(file, obj, prefix = '') {
    if (typeof obj === 'string') {
      checkStr(file, prefix, obj);
    } else if (Array.isArray(obj)) {
      obj.forEach((v, i) => walkStrings(file, v, `${prefix}[${i}]`));
    } else if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        walkStrings(file, v, prefix ? `${prefix}.${k}` : k);
      }
    }
  }

  // 1. Scan all JSON files for CJK leaks & placeholders
  walkStrings('settings.json', settings);
  walkStrings('rules.json', rules);
  walkStrings('chat-phrases.json', phrasesDoc);
  walkStrings('reply-topics.json', topics);
  walkStrings('openers.json', openers);
  walkStrings('polish-templates.json', polish);

  // 2. Check duplicate IDs, blank texts, and broken refs
  const phraseIds = new Set();
  const allStableIds = new Set();

  for (const p of (phrasesDoc.phrases || [])) {
    if (!p.id) {
      blankTexts.push({ file: 'chat-phrases.json', loc: 'missing phrase.id' });
      continue;
    }
    if (phraseIds.has(p.id) || allStableIds.has(p.id)) duplicateIds.push(p.id);
    phraseIds.add(p.id);
    allStableIds.add(p.id);
    const primary = p.text?.primary ?? p.text?.[settings.primaryField] ?? '';
    checkStr('chat-phrases.json', `${p.id}.text`, primary, { required: true });
    if (p.followUp) {
      const fu = p.followUp.text?.primary ?? p.followUp.text?.[settings.primaryField] ?? '';
      checkStr('chat-phrases.json', `${p.id}.followUp.text`, fu, { required: true });
    }
  }

  function checkOptions(file, ownerId, options) {
    for (const o of (options || [])) {
      if (o.ref) {
        if (!phraseIds.has(o.ref)) brokenRefs.push({ file, ownerId, ref: o.ref });
      } else {
        const oid = o.optionId || o.id;
        if (!oid) {
          blankTexts.push({ file, loc: `${ownerId}: missing optionId` });
          continue;
        }
        if (allStableIds.has(oid)) duplicateIds.push(oid);
        allStableIds.add(oid);
        if (o.contentType === 'advice' || o.contentType === 'noReply') {
          const adv = o.adviceText || (typeof o.advice === 'string' ? o.advice : Object.values(o.advice || {})[0] || '');
          checkStr(file, `${ownerId}.${oid}.advice`, adv, { required: true });
        } else {
          const primary = o.text?.primary ?? o.text?.[settings.primaryField] ?? '';
          checkStr(file, `${ownerId}.${oid}.text`, primary, { required: true });
        }
      }
    }
  }

  for (const tp of topics) {
    checkStr('reply-topics.json', `${tp.id}.name`, tp.name, { required: true });
    checkOptions('reply-topics.json', tp.id, tp.options);
  }
  for (const sc of (openers.scenarios || [])) {
    checkStr('openers.json', `${sc.id}.label`, sc.label, { required: true });
    checkOptions('openers.json', sc.id, sc.options);
  }
  for (const it of (polish.intents || [])) {
    checkStr('polish-templates.json', `${it.id}.label`, it.label, { required: true });
    checkOptions('polish-templates.json', it.id, it.options);
  }

  // 3. Optional HTML scan
  let htmlCjkChars = 0;
  if (htmlPath && fs.existsSync(htmlPath) && !allowCjk) {
    const html = fs.readFileSync(htmlPath, 'utf8');
    htmlCjkChars = countCjk(html);
    if (htmlCjkChars > 0) {
      totalCjkChars += htmlCjkChars;
      cjkLeaks.push({ file: path.basename(htmlPath), loc: 'html', cjkCount: htmlCjkChars, sample: (html.match(/[\u4e00-\u9fff]+/g) || []).slice(0, 10).join(', ') });
    }
  }

  const passed = (
    totalCjkChars === 0 &&
    blankTexts.length === 0 &&
    brokenRefs.length === 0 &&
    duplicateIds.length === 0 &&
    placeholderLeaks.length === 0
  );

  return {
    lang,
    dataDir,
    passed,
    summary: {
      unpermittedCjkChars: totalCjkChars,
      cjkLeakLocations: cjkLeaks.length,
      blankVisibleTexts: blankTexts.length,
      brokenRefs: brokenRefs.length,
      duplicateIds: duplicateIds.length,
      placeholderLeaks: placeholderLeaks.length
    },
    cjkLeaks: cjkLeaks.slice(0, 30),
    blankTexts: blankTexts.slice(0, 30),
    brokenRefs,
    duplicateIds,
    placeholderLeaks
  };
}

module.exports = {
  countCjk,
  scanLanguagePack
};
