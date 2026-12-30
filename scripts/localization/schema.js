'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function hashSource(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex').slice(0, 16);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function loadSourceDb(sourceDir) {
  return {
    settings: readJson(path.join(sourceDir, 'settings.json')),
    rules: readJson(path.join(sourceDir, 'rules.json')),
    scoring: readJson(path.join(sourceDir, 'scoring.json')),
    phrasesDoc: readJson(path.join(sourceDir, 'chat-phrases.json')),
    topics: readJson(path.join(sourceDir, 'reply-topics.json')),
    openers: readJson(path.join(sourceDir, 'openers.json')),
    polish: readJson(path.join(sourceDir, 'polish-templates.json'))
  };
}

function classifyPhraseStyle(item) {
  const dir = item?.direction || '';
  const techs = Array.isArray(item?.technique) ? item.technique : [];
  if (dir === 'fun' || techs.includes('teasing') || techs.includes('reversal') || techs.includes('flirting') || techs.includes('exaggeration')) {
    return 'transcreate_humor_or_flirt';
  }
  return 'natural_colloquial_phrase';
}

/**
 * Extracts all translatable entries from the canonical source database using stable IDs & field names.
 * Never extracts record IDs, ref IDs, numeric scores, internal enums, or algorithm logic.
 * For id-ID, also provides `existingIdText` so existing Indonesian phrases are reused automatically.
 */
function extractTranslatableEntries(db) {
  const entries = [];
  const seenKeys = new Set();

  function add(key, recordId, fieldType, contentCategory, source, context, existingByLang) {
    if (source === undefined || source === null) return;
    const srcStr = String(source);
    if (!srcStr.trim()) return;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate stable translation key detected: ${key}`);
    }
    seenKeys.add(key);
    entries.push({
      key,
      recordId: String(recordId),
      fieldType,
      contentCategory,
      source: srcStr,
      sourceHash: hashSource(srcStr),
      context: String(context || ''),
      existingByLang: existingByLang || {}
    });
  }

  // 1. settings.json: brand, ui, stages, personalities, goals, directions, categories, categoryGroups, samples, hotTags
  const st = db.settings || {};
  if (st.brand) {
    add('settings:brand:name', 'brand', 'brand.name', 'ui_text', st.brand.name, 'App brand name in header');
    add('settings:brand:sub', 'brand', 'brand.sub', 'ui_text', st.brand.sub, 'App subtitle in header');
    add('settings:brand:title', 'brand', 'brand.title', 'ui_text', st.brand.title, 'Browser document <title>');
  }
  for (const [uiKey, uiVal] of Object.entries(st.ui || {})) {
    if (typeof uiVal === 'string' && uiVal.trim()) {
      add(`settings:ui:${uiKey}`, uiKey, 'ui.label', 'ui_text', uiVal, `UI label/button/prompt (${uiKey})`);
    }
  }
  for (const stage of (st.stages || [])) {
    add(`settings:stage:${stage.id}:label`, `stage-${stage.id}`, 'stage.label', 'ui_text', stage.label, `Relationship stage ${stage.id} (${stage.key})`);
  }
  for (const pers of (st.personalities || [])) {
    add(`settings:personality:${pers.id}:label`, pers.id, 'personality.label', 'ui_text', pers.label, `Personality option (${pers.id})`);
  }
  for (const goal of (st.goals || [])) {
    add(`settings:goal:${goal.id}:label`, goal.id, 'goal.label', 'ui_text', goal.label, `Chat goal option (${goal.id})`);
  }
  for (const [dirKey, dirObj] of Object.entries(st.directions || {})) {
    add(`settings:direction:${dirKey}:label`, dirKey, 'direction.label', 'ui_text', dirObj.label, `Recommendation card direction badge (${dirKey})`);
  }
  for (const cat of (st.categories || [])) {
    add(`settings:category:${cat.id}:label`, cat.id, 'category.label', 'ui_text', cat.label, `Phrase library category (${cat.id})`);
  }
  for (const grp of (st.categoryGroups || [])) {
    add(`settings:categoryGroup:${grp.id}:label`, grp.id, 'categoryGroup.label', 'ui_text', grp.label, `Sidebar category group (${grp.id})`);
  }
  (st.samples?.reply || []).forEach((s, i) => {
    add(`settings:sample:reply_${i + 1}`, `sample-reply-${i + 1}`, 'sample.reply', 'localized_example', s, 'Quick-try sample message for Reply mode');
  });
  (st.samples?.polish || []).forEach((s, i) => {
    add(`settings:sample:polish_${i + 1}`, `sample-polish-${i + 1}`, 'sample.polish', 'localized_example', s, 'Quick-try sample phrase for Polish mode');
  });
  (st.hotTags || []).forEach((tag, i) => {
    add(`settings:hotTag:tag_${i + 1}`, `hotTag-${i + 1}`, 'hotTag', 'localized_example', tag, 'Quick search tag in library');
  });

  // 2. chat-phrases.json (1020 base phrases)
  for (const p of (db.phrasesDoc?.phrases || [])) {
    const ctx = `Category=${p.categoryId || p.category}; Stage=${p.stageMin || 1}; Direction=${p.direction || 'natural'}; Situation=${p.situation || ''}`;
    if (p.situation) {
      add(`phrase:${p.id}:situation`, p.id, 'phrase.situation', 'ui_text', p.situation, ctx);
    }
    const srcText = p.text?.zh || p.text?.primary || p.text?.id || '';
    if (srcText) {
      add(`phrase:${p.id}:text`, p.id, 'phrase.text', classifyPhraseStyle(p), srcText, ctx, {
        'zh-CN': p.text?.zh || '',
        'id-ID': p.text?.id || ''
      });
    }
    if (p.followUp?.expectedReply) {
      add(`phrase:${p.id}:followUp.expectedReply`, p.id, 'phrase.followUp.expectedReply', 'ui_text', p.followUp.expectedReply, `${ctx}; Expected reply before follow-up`);
    }
    const fuSrc = p.followUp?.text?.zh || p.followUp?.text?.primary || p.followUp?.text?.id || '';
    if (fuSrc) {
      add(`phrase:${p.id}:followUp.text`, p.id, 'phrase.followUp.text', classifyPhraseStyle(p), fuSrc, `${ctx}; Follow-up reply when they say: ${p.followUp?.expectedReply || ''}`, {
        'zh-CN': p.followUp?.text?.zh || '',
        'id-ID': p.followUp?.text?.id || ''
      });
    }
  }

  // 3. reply-topics.json (topic names + inline options + advice/noReply)
  for (const tp of (db.topics || [])) {
    const tpCtx = `ReplyTopic=${tp.id}; SceneType=${tp.sceneType || 'daily'}; Safety=${Boolean(tp.safety)}`;
    add(`topic:${tp.id}:name`, tp.id, 'topic.name', 'ui_text', tp.name, tpCtx);
    for (const o of (tp.options || [])) {
      if (o.ref) continue;
      const oid = o.optionId || o.id;
      const optCtx = `${tpCtx}; Option=${oid}; Direction=${o.direction || 'natural'}; ContentType=${o.contentType || 'reply'}`;
      if (o.contentType === 'advice' || o.contentType === 'noReply') {
        const advSrc = o.advice?.['zh-CN'] || o.advice?.zh || o.adviceText || '';
        if (advSrc) {
          add(`topic_opt:${tp.id}:${oid}:advice`, oid, 'topicOption.advice', 'system_advice', advSrc, optCtx, {
            'zh-CN': o.advice?.['zh-CN'] || '',
            'id-ID': o.advice?.['id-ID'] || '',
            'en-US': o.advice?.['en-US'] || ''
          });
        }
      } else {
        const optSrc = o.text?.zh || o.text?.primary || o.text?.id || '';
        if (optSrc) {
          add(`topic_opt:${tp.id}:${oid}:text`, oid, 'topicOption.text', classifyPhraseStyle(o), optSrc, optCtx, {
            'zh-CN': o.text?.zh || '',
            'id-ID': o.text?.id || ''
          });
        }
        if (o.followUp?.expectedReply) {
          add(`topic_opt:${tp.id}:${oid}:followUp.expectedReply`, oid, 'topicOption.followUp.expectedReply', 'ui_text', o.followUp.expectedReply, optCtx);
        }
        const fuSrc = o.followUp?.text?.zh || o.followUp?.text?.primary || o.followUp?.text?.id || '';
        if (fuSrc) {
          add(`topic_opt:${tp.id}:${oid}:followUp.text`, oid, 'topicOption.followUp.text', classifyPhraseStyle(o), fuSrc, optCtx, {
            'zh-CN': o.followUp?.text?.zh || '',
            'id-ID': o.followUp?.text?.id || ''
          });
        }
      }
    }
  }

  // 4. openers.json
  for (const sc of (db.openers?.scenarios || [])) {
    const scCtx = `OpenerScenario=${sc.id}; SceneType=${sc.sceneType || 'daily'}`;
    add(`opener:${sc.id}:label`, sc.id, 'opener.label', 'ui_text', sc.label, scCtx);
    if (sc.subtitle) add(`opener:${sc.id}:subtitle`, sc.id, 'opener.subtitle', 'ui_text', sc.subtitle, scCtx);
    for (const o of (sc.options || [])) {
      if (o.ref) continue;
      const oid = o.optionId || o.id;
      const optSrc = o.text?.zh || o.text?.primary || o.text?.id || '';
      if (optSrc) {
        add(`opener_opt:${sc.id}:${oid}:text`, oid, 'openerOption.text', classifyPhraseStyle(o), optSrc, `${scCtx}; Option=${oid}`, {
          'zh-CN': o.text?.zh || '',
          'id-ID': o.text?.id || ''
        });
      }
      if (o.followUp?.expectedReply) {
        add(`opener_opt:${sc.id}:${oid}:followUp.expectedReply`, oid, 'openerOption.followUp.expectedReply', 'ui_text', o.followUp.expectedReply, scCtx);
      }
      const fuSrc = o.followUp?.text?.zh || o.followUp?.text?.primary || o.followUp?.text?.id || '';
      if (fuSrc) {
        add(`opener_opt:${sc.id}:${oid}:followUp.text`, oid, 'openerOption.followUp.text', classifyPhraseStyle(o), fuSrc, scCtx, {
          'zh-CN': o.followUp?.text?.zh || '',
          'id-ID': o.followUp?.text?.id || ''
        });
      }
    }
  }

  // 5. polish-templates.json
  for (const it of (db.polish?.intents || [])) {
    const itCtx = `PolishIntent=${it.id}; SceneType=${it.sceneType || 'daily'}`;
    add(`polish:${it.id}:label`, it.id, 'polish.label', 'ui_text', it.label, itCtx);
    if (it.example) {
      add(`polish:${it.id}:example`, it.id, 'polish.example', 'localized_example', it.example, `${itCtx}; Example input sentence`);
    }
    for (const o of (it.options || [])) {
      if (o.ref) continue;
      const oid = o.optionId || o.id;
      const optSrc = o.text?.zh || o.text?.primary || o.text?.id || '';
      if (optSrc) {
        add(`polish_opt:${it.id}:${oid}:text`, oid, 'polishOption.text', classifyPhraseStyle(o), optSrc, `${itCtx}; Option=${oid}`, {
          'zh-CN': o.text?.zh || '',
          'id-ID': o.text?.id || ''
        });
      }
      if (o.followUp?.expectedReply) {
        add(`polish_opt:${it.id}:${oid}:followUp.expectedReply`, oid, 'polishOption.followUp.expectedReply', 'ui_text', o.followUp.expectedReply, itCtx);
      }
      const fuSrc = o.followUp?.text?.zh || o.followUp?.text?.primary || o.followUp?.text?.id || '';
      if (fuSrc) {
        add(`polish_opt:${it.id}:${oid}:followUp.text`, oid, 'polishOption.followUp.text', classifyPhraseStyle(o), fuSrc, itCtx, {
          'zh-CN': o.followUp?.text?.zh || '',
          'id-ID': o.followUp?.text?.id || ''
        });
      }
    }
  }

  return entries;
}

module.exports = {
  hashSource,
  loadSourceDb,
  extractTranslatableEntries
};
