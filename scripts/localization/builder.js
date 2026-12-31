'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadSourceDb } = require('./schema');
const { loadMeta, syncTranslations, isNonChineseLocale, CJK_RE } = require('./store');
const { scanLanguagePack } = require('./scanner');
const { mergeSharedLogicRules } = require('./rule-sync');

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function injectHtmlLocalization(htmlSrc, settings) {
  let html = htmlSrc;
  const ui = settings.ui || {};
  const uiLang = settings.uiLang || 'en-US';
  const title = settings.brand?.title || settings.brand?.name || 'Chatting Tips';
  const brandName = settings.brand?.name || 'Chatting Tips';
  const brandSub = settings.brand?.sub || '';

  html = html.replace(/<html\s+lang="[^"]*">/i, `<html lang="${escapeHtml(uiLang)}">`);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(/(<div class="brand">[\s\S]*?(?:<\/svg>|<img[^>]*>)\s*<span>)[\s\S]*?(<\/span>)/, `$1${escapeHtml(brandName)}$2`);
  html = html.replace(/(<span class="brand-sub">)[\s\S]*?(<\/span>)/, `$1${escapeHtml(brandSub)}$2`);

  // Replace inner text of elements with data-i18n="key"
  html = html.replace(/(<([a-zA-Z0-9-]+)[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, key, inner, close) => {
    const val = ui[key];
    return val !== undefined ? `${open}${escapeHtml(val)}${close}` : m;
  });

  // Replace placeholder of elements with data-i18n-placeholder="key"
  html = html.replace(/(<[^>]*\bdata-i18n-placeholder="([^"]+)"[^>]*\bplaceholder=")([^"]*)(")/g, (m, pre, key, oldPh, post) => {
    const val = ui[key];
    return val !== undefined ? `${pre}${escapeHtml(val)}${post}` : m;
  });

  return html;
}

function filterKeysForLang(keys, allowCjk) {
  if (!Array.isArray(keys)) return [];
  if (allowCjk) {
    // Pure Chinese: keep keys containing CJK or universal short tokens (ok, haha) without pure Indonesian phrases
    return keys.filter(k => CJK_RE.test(k) || /^(?:ok|haha|offer)$/i.test(k.trim()));
  }
  // Non-Chinese: strictly strip any key containing CJK characters
  return keys.filter(k => !CJK_RE.test(k));
}

function applyOverrides(obj, overrides) {
  if (!overrides || !obj) return obj;
  const id = obj.id || obj.optionId;
  if (!id || !overrides[id]) return obj;
  const patch = overrides[id];
  const allowedFields = ['surprise', 'warmth', 'clarity', 'engagement', 'direction', 'stageMin'];
  for (const f of allowedFields) {
    if (patch[f] !== undefined) obj[f] = patch[f];
  }
  return obj;
}

function buildStandaloneData({ sourceDir, translationsRoot, lang, testPack = false }) {
  const meta = loadMeta(translationsRoot, lang);
  const allowCjk = Boolean(meta.allowCjkInTranslation);
  const isTest = Boolean(testPack || meta.isTestPack);
  const langDir = path.join(translationsRoot, lang);
  const testPackDataDir = path.join(langDir, 'test-pack-data');

  // If this is an explicit standalone test pack (e.g., en-US test edition), load its dedicated pure data
  if (isTest && fs.existsSync(testPackDataDir)) {
    const db = loadSourceDb(testPackDataDir);
    db.settings.isTestPack = true;
    db.settings.displayMode = 'monolingual';
    db.settings.secondaryField = null;
    if (!/TEST/i.test(db.settings.brand?.sub || '')) {
      db.settings.brand.sub = `${db.settings.brand?.sub || lang} [TEST PACK]`.trim();
    }
    return {
      isTestPack: true,
      files: {
        'settings.json': db.settings,
        'rules.json': db.rules,
        'scoring.json': db.scoring,
        'chat-phrases.json': db.phrasesDoc,
        'reply-topics.json': db.topics,
        'openers.json': db.openers,
        'polish-templates.json': db.polish
      }
    };
  }

  // Full production single-language build: strictly require 100% translated active entries
  const { merged, db } = syncTranslations(sourceDir, translationsRoot, lang);
  const missing = merged.filter(r => r.status !== 'deleted' && (r.status !== 'done' || !String(r.translation || '').trim()));
  if (missing.length > 0) {
    const details = missing.slice(0, 50).map(m => `${m.key} (recordId=${m.recordId}, field=${m.fieldType}, status=${m.status})`).join('\n- ');
    const err = new Error(`Build aborted for ${lang}: ${missing.length} untranslated or outdated field(s) found (fallback to Chinese is forbidden):\n- ${details}`);
    err.missingFields = missing;
    throw err;
  }

  const transMap = new Map();
  for (const r of merged) {
    if (r.status !== 'deleted') transMap.set(r.key, r.translation);
  }
  const tr = (key, fallbackRequired = true) => {
    if (transMap.has(key)) return transMap.get(key);
    if (fallbackRequired) throw new Error(`Missing translation key during build: ${key}`);
    return '';
  };

  const primaryField = meta.primaryField || lang.split('-')[0];

  // Optional localized score/tone overrides
  const overridesPath = path.join(langDir, 'overrides.json');
  const overrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, 'utf8')) : {};

  // Optional localized rules (keywords, normalizations, patterns, factExtractors)
  const localRulesPath = path.join(langDir, 'rules.json');
  const localRules = fs.existsSync(localRulesPath) ? JSON.parse(fs.readFileSync(localRulesPath, 'utf8')) : null;
  const topicKeysPath = path.join(langDir, 'topic-keys.json');
  const topicKeysOverride = fs.existsSync(topicKeysPath) ? JSON.parse(fs.readFileSync(topicKeysPath, 'utf8')) : {};
  const polishKeysPath = path.join(langDir, 'polish-keys.json');
  const polishKeysOverride = fs.existsSync(polishKeysPath) ? JSON.parse(fs.readFileSync(polishKeysPath, 'utf8')) : {};

  // 1. Build pure monolingual settings.json
  const srcSettings = db.settings;
  const outSettings = {
    schemaVersion: 2,
    packId: meta.packId || `${lang}-standalone`,
    displayMode: 'monolingual',
    primaryField,
    secondaryField: null,
    primaryLangTag: meta.primaryLangTag || primaryField,
    uiLang: meta.uiLang || lang,
    storageKey: meta.storageKey || `liaoliangju-${primaryField}-v2`,
    prefsKey: meta.prefsKey || `liaoliangju-${primaryField}-prefs-v2`,
    isTestPack: false,
    brand: {
      name: tr('settings:brand:name'),
      sub: tr('settings:brand:sub'),
      title: tr('settings:brand:title')
    },
    ui: {},
    stages: (srcSettings.stages || []).map(s => ({
      id: s.id,
      key: s.key,
      label: tr(`settings:stage:${s.id}:label`)
    })),
    personalities: (srcSettings.personalities || []).map(p => ({
      id: p.id,
      label: tr(`settings:personality:${p.id}:label`)
    })),
    goals: (srcSettings.goals || []).map(g => ({
      id: g.id,
      label: tr(`settings:goal:${g.id}:label`)
    })),
    directions: {},
    categories: (srcSettings.categories || []).map(c => ({
      id: c.id,
      label: tr(`settings:category:${c.id}:label`),
      icon: c.icon
    })),
    samples: {
      reply: (srcSettings.samples?.reply || []).map((_, i) => tr(`settings:sample:reply_${i + 1}`)),
      polish: (srcSettings.samples?.polish || []).map((_, i) => tr(`settings:sample:polish_${i + 1}`))
    },
    hotTags: (srcSettings.hotTags || []).map((_, i) => tr(`settings:hotTag:tag_${i + 1}`)),
    categoryGroups: (srcSettings.categoryGroups || []).map(g => ({
      id: g.id,
      label: tr(`settings:categoryGroup:${g.id}:label`),
      categoryIds: [...g.categoryIds]
    }))
  };

  for (const uiKey of Object.keys(srcSettings.ui || {})) {
    const val = srcSettings.ui[uiKey];
    if (typeof val === 'string' && val.trim()) {
      outSettings.ui[uiKey] = tr(`settings:ui:${uiKey}`);
    } else {
      outSettings.ui[uiKey] = '';
    }
  }
  for (const [dirKey, dirObj] of Object.entries(srcSettings.directions || {})) {
    outSettings.directions[dirKey] = {
      label: tr(`settings:direction:${dirKey}:label`),
      badge: dirObj.badge
    };
  }

  const catLabelById = new Map(outSettings.categories.map(c => [c.id, c.label]));
  const stageLabelById = new Map(outSettings.stages.map(s => [s.id, s.label]));

  // 2. Build pure chat-phrases.json
  const outPhrases = (db.phrasesDoc?.phrases || []).map(p => {
    const out = {
      id: p.id,
      categoryId: p.categoryId,
      category: catLabelById.get(p.categoryId) || p.categoryId,
      situation: p.situation ? tr(`phrase:${p.id}:situation`) : '',
      stageMin: p.stageMin || 1,
      relationship: stageLabelById.get(p.stageMin || 1) || '',
      direction: p.direction || 'natural',
      surprise: p.surprise,
      warmth: p.warmth,
      clarity: p.clarity,
      engagement: p.engagement,
      reward: p.reward,
      technique: p.technique,
      qualityScore: p.qualityScore,
      subject: p.subject,
      eventState: p.eventState,
      timeState: p.timeState,
      resultState: p.resultState,
      relativeTime: p.relativeTime,
      polarity: p.polarity,
      intent: p.intent,
      requires: p.requires,
      excludes: p.excludes,
      text: { [primaryField]: tr(`phrase:${p.id}:text`) }
    };
    if (p.followUp) {
      out.followUp = {
        expectedReply: p.followUp.expectedReply ? tr(`phrase:${p.id}:followUp.expectedReply`) : '',
        text: { [primaryField]: tr(`phrase:${p.id}:followUp.text`) }
      };
    }
    return applyOverrides(out, overrides);
  });

  const outPhrasesDoc = {
    schemaVersion: 2,
    lang,
    categories: outSettings.categories.map(c => c.label),
    phrases: outPhrases
  };

  // 3. Build pure reply-topics.json
  const outTopics = (db.topics || []).map(tp => {
    const rawKeys = topicKeysOverride[tp.id] || filterKeysForLang(tp.keys, allowCjk);
    const outOpts = (tp.options || []).map(o => {
      if (o.ref) return { ...o };
      const oid = o.optionId || o.id;
      const copy = { ...o };
      delete copy.text;
      delete copy.advice;
      if (o.contentType === 'advice' || o.contentType === 'noReply') {
        copy.adviceText = tr(`topic_opt:${tp.id}:${oid}:advice`);
      } else {
        copy.text = { [primaryField]: tr(`topic_opt:${tp.id}:${oid}:text`) };
        if (o.followUp) {
          copy.followUp = {
            expectedReply: o.followUp.expectedReply ? tr(`topic_opt:${tp.id}:${oid}:followUp.expectedReply`) : '',
            text: { [primaryField]: tr(`topic_opt:${tp.id}:${oid}:followUp.text`) }
          };
        }
      }
      return applyOverrides(copy, overrides);
    });
    return {
      ...tp,
      name: tr(`topic:${tp.id}:name`),
      keys: rawKeys,
      options: outOpts
    };
  });

  // 4. Build pure openers.json
  const outOpeners = {
    schemaVersion: 2,
    scenarios: (db.openers?.scenarios || []).map(sc => ({
      ...sc,
      label: tr(`opener:${sc.id}:label`),
      subtitle: sc.subtitle ? tr(`opener:${sc.id}:subtitle`) : '',
      options: (sc.options || []).map(o => {
        if (o.ref) return { ...o };
        const oid = o.optionId || o.id;
        const copy = { ...o };
        copy.text = { [primaryField]: tr(`opener_opt:${sc.id}:${oid}:text`) };
        if (o.followUp) {
          copy.followUp = {
            expectedReply: o.followUp.expectedReply ? tr(`opener_opt:${sc.id}:${oid}:followUp.expectedReply`) : '',
            text: { [primaryField]: tr(`opener_opt:${sc.id}:${oid}:followUp.text`) }
          };
        }
        return applyOverrides(copy, overrides);
      })
    }))
  };

  // 5. Build pure polish-templates.json
  const outPolish = {
    schemaVersion: 2,
    intents: (db.polish?.intents || []).map(it => {
      const baseKeys = polishKeysOverride[it.id] || filterKeysForLang(it.keys, allowCjk);
      const localizedExample = it.example ? tr(`polish:${it.id}:example`) : '';
      const localizedLabel = tr(`polish:${it.id}:label`);
      const mergedKeys = [...new Set([...baseKeys, localizedLabel, localizedExample].filter(Boolean))];
      return {
        ...it,
        label: localizedLabel,
        example: localizedExample,
        keys: mergedKeys,
        options: (it.options || []).map(o => {
        if (o.ref) return { ...o };
        const oid = o.optionId || o.id;
        const copy = { ...o };
        copy.text = { [primaryField]: tr(`polish_opt:${it.id}:${oid}:text`) };
        if (o.followUp) {
          copy.followUp = {
            expectedReply: o.followUp.expectedReply ? tr(`polish_opt:${it.id}:${oid}:followUp.expectedReply`) : '',
            text: { [primaryField]: tr(`polish_opt:${it.id}:${oid}:followUp.text`) }
          };
        }
        return applyOverrides(copy, overrides);
      })
      };
    })
  };

  // 6. Build pure rules.json (localized rules file merged with canonical language-independent logic rules)
  if (!localRules) {
    throw new Error(`Missing localized rules file: ${localRulesPath}. Rules must be maintained separately per language without CJK leaks.`);
  }
  const mergedRules = mergeSharedLogicRules(db.rules, localRules);

  return {
    isTestPack: false,
    files: {
      'settings.json': outSettings,
      'rules.json': mergedRules,
      'scoring.json': db.scoring,
      'chat-phrases.json': outPhrasesDoc,
      'reply-topics.json': outTopics,
      'openers.json': outOpeners,
      'polish-templates.json': outPolish
    }
  };
}

function getDirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += getDirSizeBytes(full);
    else total += fs.statSync(full).size;
  }
  return total;
}

function buildStandaloneSite({ rootDir, sourceDir, translationsRoot, lang, outRoot, version = 'v2.2', testPack = false }) {
  const meta = loadMeta(translationsRoot, lang);
  const allowCjk = Boolean(meta.allowCjkInTranslation);
  const { isTestPack, files } = buildStandaloneData({ sourceDir, translationsRoot, lang, testPack });

  const distDir = path.join(outRoot, lang);
  const distDataDir = path.join(distDir, 'data');
  const distJsDir = path.join(distDir, 'js');

  // Clean previous build output for this lang
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDataDir, { recursive: true });
  fs.mkdirSync(distJsDir, { recursive: true });

  // Write pure target-language database files
  for (const [fname, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(distDataDir, fname), JSON.stringify(content, null, 2) + '\n', 'utf8');
  }

  // Copy core web runtime files only (no tests, no scripts, no git, no docs, no other languages)
  const rawHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const htmlForLang = lang === 'id-ID'
    ? rawHtml
    : rawHtml.replace(/\s*<script src="\.\/js\/spario-router\.js"><\/script>/, '');
  const localizedHtml = injectHtmlLocalization(htmlForLang, files['settings.json']);
  fs.writeFileSync(path.join(distDir, 'index.html'), localizedHtml, 'utf8');
  fs.copyFileSync(path.join(rootDir, 'styles.css'), path.join(distDir, 'styles.css'));
  fs.copyFileSync(path.join(rootDir, 'js', 'matcher.js'), path.join(distJsDir, 'matcher.js'));
  fs.copyFileSync(path.join(rootDir, 'js', 'feedback.js'), path.join(distJsDir, 'feedback.js'));
  fs.copyFileSync(path.join(rootDir, 'js', 'app.js'), path.join(distJsDir, 'app.js'));
  const srcAssetsDir = path.join(rootDir, 'assets');
  if (fs.existsSync(srcAssetsDir)) {
    fs.cpSync(srcAssetsDir, path.join(distDir, 'assets'), { recursive: true });
  }
  if (lang === 'id-ID') {
    const srcRouter = path.join(rootDir, 'js', 'spario-router.js');
    const srcModel = path.join(sourceDir, 'spario-model.json');
    const srcCards = path.join(sourceDir, 'spario-cards.json');
    if (fs.existsSync(srcRouter)) fs.copyFileSync(srcRouter, path.join(distJsDir, 'spario-router.js'));
    if (fs.existsSync(srcModel)) fs.copyFileSync(srcModel, path.join(distDataDir, 'spario-model.json'));
    if (fs.existsSync(srcCards)) fs.copyFileSync(srcCards, path.join(distDataDir, 'spario-cards.json'));
  }
  const srcLexId = path.join(sourceDir, 'lexicon-id.json');
  if (lang === 'id-ID' && fs.existsSync(srcLexId)) {
    fs.copyFileSync(srcLexId, path.join(distDataDir, 'lexicon-id.json'));
  }

  // Run strict post-build language purity & integrity scan
  const scanReport = scanLanguagePack(distDataDir, {
    lang,
    allowCjk,
    htmlPath: path.join(distDir, 'index.html')
  });
  if (!scanReport.passed) {
    throw new Error(`Post-build purity scan FAILED for ${lang}:\n${JSON.stringify(scanReport, null, 2)}`);
  }

  // Package into dist/chatting-tips-<lang>-<version>.zip
  const zipName = `chatting-tips-${lang}-${version}.zip`;
  const zipPath = path.join(outRoot, zipName);
  fs.rmSync(zipPath, { force: true });
  execFileSync('zip', ['-rq', zipPath, lang], { cwd: outRoot });

  const dirBytes = getDirSizeBytes(distDir);
  const zipBytes = fs.statSync(zipPath).size;

  return {
    lang,
    isTestPack,
    distDir,
    zipPath,
    dirBytes,
    dirKB: Number((dirBytes / 1024).toFixed(1)),
    zipBytes,
    zipKB: Number((zipBytes / 1024).toFixed(1)),
    scanSummary: scanReport.summary
  };
}

module.exports = {
  injectHtmlLocalization,
  buildStandaloneData,
  buildStandaloneSite
};
