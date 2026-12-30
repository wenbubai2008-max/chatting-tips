'use strict';

/**
 * Single-source-of-truth sync and diff utility for language-independent logic rules.
 * Ensures fixes to shared logic (`compoundRules`, `genericLowPriorityTopics`,
 * `lowConfidenceThreshold`, `questionSignals.statementToQuestionMap`) propagate
 * automatically to every standalone language build without manual duplication.
 */

function mergeSharedLogicRules(sourceRules, targetRules) {
  const src = sourceRules || {};
  const tgt = targetRules ? JSON.parse(JSON.stringify(targetRules)) : {};

  // Always inherit language-independent logic from canonical data/rules.json
  tgt.compoundRules = JSON.parse(JSON.stringify(src.compoundRules || []));
  tgt.genericLowPriorityTopics = [...(src.genericLowPriorityTopics || [])];
  tgt.lowConfidenceThreshold = src.lowConfidenceThreshold ?? 6;

  if (!tgt.questionSignals) tgt.questionSignals = {};
  tgt.questionSignals.statementToQuestionMap = JSON.parse(
    JSON.stringify(src.questionSignals?.statementToQuestionMap || {})
  );

  return tgt;
}

function diffRuleIds(sourceRules, targetRules, lang) {
  const getIds = list => new Set((list || []).map(x => x.id).filter(Boolean));
  const compare = (srcList, tgtList) => {
    const s = getIds(srcList);
    const t = getIds(tgtList);
    const missing = [...s].filter(id => !t.has(id));
    const extra = [...t].filter(id => !s.has(id));
    return { sourceCount: s.size, targetCount: t.size, missing, extra };
  };

  const compoundDiff = compare(sourceRules?.compoundRules, targetRules?.compoundRules);
  const srcFx = sourceRules?.factExtractors || {};
  const tgtFx = targetRules?.factExtractors || {};
  const factExtractorsDiff = {};
  for (const key of ['subjects', 'eventStates', 'resultStates', 'relativeTimes', 'facts']) {
    factExtractorsDiff[key] = compare(srcFx[key], tgtFx[key]);
  }

  const genericMissing = (sourceRules?.genericLowPriorityTopics || []).filter(
    id => !(targetRules?.genericLowPriorityTopics || []).includes(id)
  );
  const genericExtra = (targetRules?.genericLowPriorityTopics || []).filter(
    id => !(sourceRules?.genericLowPriorityTopics || []).includes(id)
  );

  const ok =
    compoundDiff.missing.length === 0 &&
    compoundDiff.extra.length === 0 &&
    genericMissing.length === 0 &&
    genericExtra.length === 0 &&
    sourceRules?.lowConfidenceThreshold === targetRules?.lowConfidenceThreshold;

  return {
    lang,
    passed: ok,
    compoundRules: compoundDiff,
    genericLowPriorityTopics: { missing: genericMissing, extra: genericExtra },
    lowConfidenceThresholdMatch: sourceRules?.lowConfidenceThreshold === targetRules?.lowConfidenceThreshold,
    factExtractors: factExtractorsDiff
  };
}

module.exports = {
  mergeSharedLogicRules,
  diffRuleIds
};
