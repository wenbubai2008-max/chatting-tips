(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LiaoFeedback = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_SHOWN_RECENT = 50;
  const MAX_COPIED_RECENT = 30;
  const MAX_BYTES = 500 * 1024;
  const COMPACT_THRESHOLD_BYTES = 450 * 1024;
  const SURPRISE_BUCKETS = ['0-20', '21-40', '41-60', '61-80', '81-100'];

  function getSurpriseBucket(val) {
    const n = Number(val ?? 45);
    if (n <= 20) return '0-20';
    if (n <= 40) return '21-40';
    if (n <= 60) return '41-60';
    if (n <= 80) return '61-80';
    return '81-100';
  }

  function createEmptyState() {
    return {
      schemaVersion: 1,
      enabled: true,
      shownRecent: [],
      copiedRecent: [],
      dislikedIds: [],
      byPhrase: {},
      byTopic: {},
      byDirection: {},
      bySurpriseBucket: {
        '0-20': { shown: 0, copied: 0, liked: 0, disliked: 0 },
        '21-40': { shown: 0, copied: 0, liked: 0, disliked: 0 },
        '41-60': { shown: 0, copied: 0, liked: 0, disliked: 0 },
        '61-80': { shown: 0, copied: 0, liked: 0, disliked: 0 },
        '81-100': { shown: 0, copied: 0, liked: 0, disliked: 0 }
      },
      byPosition: {},
      byTechnique: {}
    };
  }

  function pushUniqueCap(arr, id, cap) {
    if (!id) return;
    const idx = arr.indexOf(id);
    if (idx >= 0) arr.splice(idx, 1);
    arr.push(id);
    if (arr.length > cap) arr.splice(0, arr.length - cap);
  }

  function ensureBucket(map, key, template) {
    if (!map[key]) map[key] = { ...template };
    return map[key];
  }

  function createStore(storageKey, storage) {
    const storeKey = `${storageKey || 'liaoliangju-id-v1'}-feedback-v1`;
    const ls = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    let state = createEmptyState();

    function load() {
      if (!ls) return;
      try {
        const raw = ls.getItem(storeKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.schemaVersion === 1) {
          state = {
            ...createEmptyState(),
            ...parsed,
            bySurpriseBucket: {
              ...createEmptyState().bySurpriseBucket,
              ...(parsed.bySurpriseBucket || {})
            }
          };
        }
      } catch {}
    }

    function compactIfNeeded() {
      let raw = JSON.stringify(state);
      if (raw.length <= COMPACT_THRESHOLD_BYTES) return raw;
      const entries = Object.entries(state.byPhrase);
      entries.sort((a, b) => {
        const scoreA = (a[1].copied || 0) * 3 + (a[1].liked || 0) * 3 + (a[1].disliked || 0) * 2 + (a[1].shown || 0);
        const scoreB = (b[1].copied || 0) * 3 + (b[1].liked || 0) * 3 + (b[1].disliked || 0) * 2 + (b[1].shown || 0);
        return scoreA - scoreB;
      });
      while (raw.length > COMPACT_THRESHOLD_BYTES && entries.length > 50) {
        const [dropId] = entries.shift();
        delete state.byPhrase[dropId];
        raw = JSON.stringify(state);
      }
      return raw;
    }

    function save() {
      if (!ls) return;
      try {
        const raw = compactIfNeeded();
        if (raw.length <= MAX_BYTES) {
          ls.setItem(storeKey, raw);
        }
      } catch {}
    }

    function recordShown(batch, topicId) {
      if (!state.enabled || !Array.isArray(batch)) return;
      const tpKey = topicId || 'unknown';
      const tp = ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, liked: 0, disliked: 0, refreshes: 0 });
      batch.forEach((item, idx) => {
        if (!item || !item.id || item.contentType === 'advice' || item.contentType === 'noReply') return;
        const pid = item.id;
        const dir = item.displayDirection || item.direction || 'natural';
        const sb = getSurpriseBucket(item.surprise);
        const pos = String(idx + 1);

        pushUniqueCap(state.shownRecent, pid, MAX_SHOWN_RECENT);

        const p = ensureBucket(state.byPhrase, pid, { shown: 0, copied: 0, liked: 0, disliked: 0, topicId: tpKey, dir, surpriseBucket: sb });
        p.shown++;
        p.topicId = tpKey;
        p.dir = dir;
        p.surpriseBucket = sb;

        tp.shown++;
        ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, liked: 0, disliked: 0 }).shown++;
        ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, liked: 0, disliked: 0 }).shown++;
        ensureBucket(state.byPosition, pos, { shown: 0, copied: 0 }).shown++;

        for (const tech of (item.technique || [])) {
          ensureBucket(state.byTechnique, tech, { shown: 0, liked: 0, disliked: 0 }).shown++;
        }
      });
      save();
    }

    function recordRefresh(topicId) {
      if (!state.enabled) return;
      const tpKey = topicId || 'unknown';
      ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, liked: 0, disliked: 0, refreshes: 0 }).refreshes++;
      save();
    }

    function recordCopy(item, topicId, position) {
      if (!state.enabled || !item || !item.id) return;
      if (item.contentType === 'advice' || item.contentType === 'noReply') return;
      const pid = item.id;
      const tpKey = topicId || item.topicId || state.byPhrase[pid]?.topicId || 'unknown';
      const dir = item.displayDirection || item.direction || state.byPhrase[pid]?.dir || 'natural';
      const sb = getSurpriseBucket(item.surprise);

      pushUniqueCap(state.copiedRecent, pid, MAX_COPIED_RECENT);
      const p = ensureBucket(state.byPhrase, pid, { shown: 0, copied: 0, liked: 0, disliked: 0, topicId: tpKey, dir, surpriseBucket: sb });
      p.copied++;

      ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, liked: 0, disliked: 0, refreshes: 0 }).copied++;
      ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, liked: 0, disliked: 0 }).copied++;
      ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, liked: 0, disliked: 0 }).copied++;
      if (position) {
        ensureBucket(state.byPosition, String(position), { shown: 0, copied: 0 }).copied++;
      }
      save();
    }

    function recordVote(item, vote, topicId) {
      if (!state.enabled || !item || !item.id || (vote !== 'like' && vote !== 'dislike')) return;
      const pid = item.id;
      const tpKey = topicId || item.topicId || state.byPhrase[pid]?.topicId || 'unknown';
      const dir = item.displayDirection || item.direction || state.byPhrase[pid]?.dir || 'natural';
      const sb = getSurpriseBucket(item.surprise);
      const p = ensureBucket(state.byPhrase, pid, { shown: 0, copied: 0, liked: 0, disliked: 0, topicId: tpKey, dir, surpriseBucket: sb });
      const tp = ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, liked: 0, disliked: 0, refreshes: 0 });
      const d = ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, liked: 0, disliked: 0 });
      const s = ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, liked: 0, disliked: 0 });

      if (vote === 'like') {
        p.liked++;
        tp.liked++;
        d.liked++;
        s.liked++;
        state.dislikedIds = state.dislikedIds.filter(x => x !== pid);
        for (const tech of (item.technique || [])) {
          ensureBucket(state.byTechnique, tech, { shown: 0, liked: 0, disliked: 0 }).liked++;
        }
      } else {
        p.disliked++;
        tp.disliked++;
        d.disliked++;
        s.disliked++;
        pushUniqueCap(state.dislikedIds, pid, 200);
        for (const tech of (item.technique || [])) {
          ensureBucket(state.byTechnique, tech, { shown: 0, liked: 0, disliked: 0 }).disliked++;
        }
      }
      save();
    }

    function setEnabled(flag) {
      state.enabled = Boolean(flag);
      save();
    }

    function clearStats() {
      const enabled = state.enabled;
      state = createEmptyState();
      state.enabled = enabled;
      if (ls) {
        try { ls.setItem(storeKey, JSON.stringify(state)); } catch {}
      }
    }

    function getRotationState() {
      if (!state.enabled) {
        return { shownIds: [], copiedIds: [], dislikedIds: [], scoreGap: 0 };
      }
      return {
        shownIds: [...state.shownRecent],
        copiedIds: [...state.copiedRecent],
        dislikedIds: [...state.dislikedIds],
        scoreGap: 5
      };
    }

    function buildReport() {
      const phraseEntries = Object.entries(state.byPhrase);
      const totalShown = phraseEntries.reduce((s, [, v]) => s + (v.shown || 0), 0);
      if (totalShown === 0 && Object.keys(state.byTopic).length === 0) {
        return {
          schemaVersion: 1,
          enabled: state.enabled,
          hasData: false,
          storageBytes: getStorageBytes(),
          topics: [],
          directions: {},
          surpriseBuckets: SURPRISE_BUCKETS.reduce((acc, b) => { acc[b] = { shown: 0, copied: 0, copyRate: null }; return acc; }, {}),
          techniques: {},
          positions: {},
          topDislikedPhrases: [],
          topRefreshedTopics: []
        };
      }

      const rate = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(2)) : null);
      const topics = Object.entries(state.byTopic).map(([id, v]) => ({
        topicId: id,
        shown: v.shown || 0,
        copied: v.copied || 0,
        liked: v.liked || 0,
        disliked: v.disliked || 0,
        refreshes: v.refreshes || 0,
        copyRatePct: rate(v.copied || 0, v.shown || 0)
      }));
      const directions = {};
      for (const [k, v] of Object.entries(state.byDirection)) {
        directions[k] = { ...v, copyRatePct: rate(v.copied || 0, v.shown || 0) };
      }
      const surpriseBuckets = {};
      for (const b of SURPRISE_BUCKETS) {
        const v = state.bySurpriseBucket[b] || { shown: 0, copied: 0, liked: 0, disliked: 0 };
        surpriseBuckets[b] = { ...v, copyRatePct: rate(v.copied || 0, v.shown || 0) };
      }
      const techniques = {};
      for (const [k, v] of Object.entries(state.byTechnique)) {
        techniques[k] = { ...v, likeRatePct: rate(v.liked || 0, v.shown || 0) };
      }
      const positions = {};
      for (const [k, v] of Object.entries(state.byPosition)) {
        positions[k] = { ...v, copyRatePct: rate(v.copied || 0, v.shown || 0) };
      }
      const topDislikedPhrases = phraseEntries
        .filter(([, v]) => (v.disliked || 0) > 0)
        .sort((a, b) => (b[1].disliked || 0) - (a[1].disliked || 0))
        .slice(0, 20)
        .map(([phraseId, v]) => ({ phraseId, ...v }));
      const topRefreshedTopics = [...topics]
        .filter(t => t.refreshes > 0)
        .sort((a, b) => b.refreshes - a.refreshes)
        .slice(0, 20);

      return {
        schemaVersion: 1,
        enabled: state.enabled,
        hasData: true,
        storageBytes: getStorageBytes(),
        topics,
        directions,
        surpriseBuckets,
        techniques,
        positions,
        topDislikedPhrases,
        topRefreshedTopics
      };
    }

    function exportCsv() {
      const rows = ['phraseId,topicId,direction,surpriseBucket,shown,copied,liked,disliked'];
      for (const [pid, v] of Object.entries(state.byPhrase)) {
        rows.push([
          pid,
          v.topicId || '',
          v.dir || '',
          v.surpriseBucket || '',
          v.shown || 0,
          v.copied || 0,
          v.liked || 0,
          v.disliked || 0
        ].join(','));
      }
      return rows.join('\n') + '\n';
    }

    function getStorageBytes() {
      try { return JSON.stringify(state).length; } catch { return 0; }
    }

    load();

    return {
      storeKey,
      getState: () => state,
      isEnabled: () => state.enabled,
      setEnabled,
      recordShown,
      recordRefresh,
      recordCopy,
      recordVote,
      clearStats,
      getRotationState,
      buildReport,
      exportCsv,
      getStorageBytes,
      MAX_BYTES,
      MAX_SHOWN_RECENT,
      MAX_COPIED_RECENT
    };
  }

  return {
    createStore,
    getSurpriseBucket,
    SURPRISE_BUCKETS,
    MAX_BYTES,
    MAX_SHOWN_RECENT,
    MAX_COPIED_RECENT
  };
});
