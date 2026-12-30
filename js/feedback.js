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
  const VALID_SOURCES = new Set(['reply', 'opener', 'polish', 'library']);

  function getSurpriseBucket(val) {
    const n = Number(val ?? 45);
    if (n <= 20) return '0-20';
    if (n <= 40) return '21-40';
    if (n <= 60) return '41-60';
    if (n <= 80) return '61-80';
    return '81-100';
  }

  function normSource(src) {
    const s = String(src || 'reply').toLowerCase();
    return VALID_SOURCES.has(s) ? s : 'reply';
  }

  function createEmptyState() {
    return {
      schemaVersion: 2,
      enabled: true,
      shownRecent: [],
      copiedRecent: [],
      dislikedIds: [],
      // Current display impression tracking (not persisted forever; bounded to active session)
      currentVotes: {}, // { [phraseId]: 'like' | 'dislike' }
      copiedInCurrentDisplay: {}, // { [phraseId]: true }
      byPhrase: {},
      byTopic: {},
      bySource: {
        reply: { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        opener: { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        polish: { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        library: { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 }
      },
      byDirection: {},
      bySurpriseBucket: {
        '0-20': { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        '21-40': { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        '41-60': { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        '61-80': { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 },
        '81-100': { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 }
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

  function decNonNeg(obj, field) {
    obj[field] = Math.max(0, (obj[field] || 0) - 1);
  }

  function safeRate(num, den) {
    if (!den || den <= 0) return null;
    const pct = (Math.min(num, den) / den) * 100;
    return Number(pct.toFixed(2));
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
        if (parsed && typeof parsed === 'object' && (parsed.schemaVersion === 1 || parsed.schemaVersion === 2)) {
          const base = createEmptyState();
          state = {
            ...base,
            ...parsed,
            schemaVersion: 2,
            bySource: { ...base.bySource, ...(parsed.bySource || {}) },
            bySurpriseBucket: { ...base.bySurpriseBucket, ...(parsed.bySurpriseBucket || {}) },
            currentVotes: parsed.currentVotes || {},
            copiedInCurrentDisplay: parsed.copiedInCurrentDisplay || {}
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

    function recordShown(batch, topicId, source = 'reply') {
      if (!state.enabled || !Array.isArray(batch)) return { recorded: false };
      const tpKey = topicId || 'unknown';
      const srcKey = normSource(source);
      const tp = ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0, refreshes: 0 });
      const srcBucket = ensureBucket(state.bySource, srcKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });

      batch.forEach((item, idx) => {
        if (!item || !item.id || item.contentType === 'advice' || item.contentType === 'noReply') return;
        const pid = item.id;
        const dir = item.displayDirection || item.direction || 'natural';
        const sb = getSurpriseBucket(item.surprise);
        const pos = String(idx + 1);

        // Start a fresh display impression for this phraseId
        delete state.currentVotes[pid];
        delete state.copiedInCurrentDisplay[pid];

        pushUniqueCap(state.shownRecent, pid, MAX_SHOWN_RECENT);

        const p = ensureBucket(state.byPhrase, pid, {
          shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0,
          topicId: tpKey, dir, surpriseBucket: sb, source: srcKey
        });
        p.shown++;
        p.topicId = tpKey;
        p.dir = dir;
        p.surpriseBucket = sb;
        p.source = srcKey;

        tp.shown++;
        srcBucket.shown++;
        ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 }).shown++;
        ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 }).shown++;
        ensureBucket(state.byPosition, pos, { shown: 0, copied: 0, copiedRaw: 0 }).shown++;

        for (const tech of (item.technique || [])) {
          ensureBucket(state.byTechnique, tech, { shown: 0, liked: 0, disliked: 0 }).shown++;
        }
      });
      save();
      return { recorded: true };
    }

    function recordRefresh(topicId) {
      if (!state.enabled) return false;
      const tpKey = topicId || 'unknown';
      ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0, refreshes: 0 }).refreshes++;
      save();
      return true;
    }

    /**
     * Records a copy ONLY when copySucceeded is explicitly true (default true when omitted for callers that guard beforehand).
     * Repeated copies of the same displayed phrase increment `copiedRaw`,
     * while `copied` (unique copied impressions) increments only once per impression so copyRate <= 100%.
     */
    function recordCopy(item, topicId, position, source = 'reply', copySucceeded = true) {
      if (!state.enabled || !copySucceeded || !item || !item.id) return { recorded: false };
      if (item.contentType === 'advice' || item.contentType === 'noReply') return { recorded: false };

      const pid = item.id;
      const pExisting = state.byPhrase[pid];
      const tpKey = topicId || item.topicId || pExisting?.topicId || 'unknown';
      const srcKey = normSource(source || pExisting?.source || 'reply');
      const dir = item.displayDirection || item.direction || pExisting?.dir || 'natural';
      const sb = getSurpriseBucket(item.surprise);

      pushUniqueCap(state.copiedRecent, pid, MAX_COPIED_RECENT);

      const p = ensureBucket(state.byPhrase, pid, {
        shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0,
        topicId: tpKey, dir, surpriseBucket: sb, source: srcKey
      });
      p.copiedRaw = (p.copiedRaw || 0) + 1;

      const tp = ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0, refreshes: 0 });
      const srcB = ensureBucket(state.bySource, srcKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });
      const dB = ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });
      const sB = ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });
      tp.copiedRaw = (tp.copiedRaw || 0) + 1;
      srcB.copiedRaw = (srcB.copiedRaw || 0) + 1;
      dB.copiedRaw = (dB.copiedRaw || 0) + 1;
      sB.copiedRaw = (sB.copiedRaw || 0) + 1;

      // Only count toward unique `copied` impression rate once per display (prevents copyRate > 100%)
      const alreadyCopiedInImpression = Boolean(state.copiedInCurrentDisplay[pid]);
      if (!alreadyCopiedInImpression) {
        state.copiedInCurrentDisplay[pid] = true;
        // Ensure shown >= copied if copied directly from library without prior recordShown
        if (p.shown === 0) {
          p.shown = 1;
          tp.shown++;
          srcB.shown++;
          dB.shown++;
          sB.shown++;
          if (position) ensureBucket(state.byPosition, String(position), { shown: 0, copied: 0, copiedRaw: 0 }).shown++;
        }
        p.copied++;
        tp.copied++;
        srcB.copied++;
        dB.copied++;
        sB.copied++;
        if (position) {
          const posB = ensureBucket(state.byPosition, String(position), { shown: 0, copied: 0, copiedRaw: 0 });
          posB.copied++;
          posB.copiedRaw = (posB.copiedRaw || 0) + 1;
        }
      } else if (position) {
        const posB = ensureBucket(state.byPosition, String(position), { shown: 0, copied: 0, copiedRaw: 0 });
        posB.copiedRaw = (posB.copiedRaw || 0) + 1;
      }

      save();
      return { recorded: true, duplicateInImpression: alreadyCopiedInImpression };
    }

    /**
     * Mutually exclusive vote per current displayed phrase:
     * - Repeating the same vote cancels it (activeVote -> null) and decrements all counters.
     * - Switching like <-> dislike decrements old counters and increments new counters.
     */
    function recordVote(item, vote, topicId, source = 'reply') {
      if (!state.enabled || !item || !item.id || (vote !== 'like' && vote !== 'dislike')) {
        return { recorded: false, activeVote: state.currentVotes[item?.id] || null };
      }

      const pid = item.id;
      const pExisting = state.byPhrase[pid];
      const tpKey = topicId || item.topicId || pExisting?.topicId || 'unknown';
      const srcKey = normSource(source || pExisting?.source || 'reply');
      const dir = item.displayDirection || item.direction || pExisting?.dir || 'natural';
      const sb = getSurpriseBucket(item.surprise);

      const p = ensureBucket(state.byPhrase, pid, {
        shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0,
        topicId: tpKey, dir, surpriseBucket: sb, source: srcKey
      });
      const tp = ensureBucket(state.byTopic, tpKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0, refreshes: 0 });
      const srcB = ensureBucket(state.bySource, srcKey, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });
      const dB = ensureBucket(state.byDirection, dir, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });
      const sB = ensureBucket(state.bySurpriseBucket, sb, { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 });

      const prevVote = state.currentVotes[pid] || null;

      // Helper to apply/revert vote across all aggregated buckets synchronously
      function adjustCounters(kind, delta) {
        const field = kind === 'like' ? 'liked' : 'disliked';
        const fn = delta > 0 ? (o => { o[field] = (o[field] || 0) + 1; }) : (o => decNonNeg(o, field));
        fn(p);
        fn(tp);
        fn(srcB);
        fn(dB);
        fn(sB);
        for (const tech of (item.technique || [])) {
          const tb = ensureBucket(state.byTechnique, tech, { shown: 0, liked: 0, disliked: 0 });
          fn(tb);
        }
      }

      if (prevVote === vote) {
        // Toggle off / cancel
        adjustCounters(prevVote, -1);
        delete state.currentVotes[pid];
        if (prevVote === 'dislike') {
          state.dislikedIds = state.dislikedIds.filter(x => x !== pid);
        }
        save();
        return { recorded: true, activeVote: null, action: 'cancelled' };
      }

      if (prevVote) {
        // Revert previous vote before applying the new mutually exclusive vote
        adjustCounters(prevVote, -1);
      }
      adjustCounters(vote, +1);
      state.currentVotes[pid] = vote;
      if (vote === 'like') {
        state.dislikedIds = state.dislikedIds.filter(x => x !== pid);
      } else {
        pushUniqueCap(state.dislikedIds, pid, 200);
      }

      save();
      return { recorded: true, activeVote: vote, action: prevVote ? 'switched' : 'added' };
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
          schemaVersion: 2,
          enabled: state.enabled,
          hasData: false,
          storageBytes: getStorageBytes(),
          sources: createEmptyState().bySource,
          topics: [],
          directions: {},
          surpriseBuckets: SURPRISE_BUCKETS.reduce((acc, b) => { acc[b] = { shown: 0, copied: 0, copyRatePct: null }; return acc; }, {}),
          techniques: {},
          positions: {},
          topDislikedPhrases: [],
          topRefreshedTopics: []
        };
      }

      const topics = Object.entries(state.byTopic).map(([id, v]) => ({
        topicId: id,
        shown: v.shown || 0,
        copied: v.copied || 0,
        copiedRaw: v.copiedRaw || v.copied || 0,
        liked: v.liked || 0,
        disliked: v.disliked || 0,
        refreshes: v.refreshes || 0,
        copyRatePct: safeRate(v.copied || 0, v.shown || 0)
      }));
      const sources = {};
      for (const [k, v] of Object.entries(state.bySource)) {
        sources[k] = { ...v, copyRatePct: safeRate(v.copied || 0, v.shown || 0) };
      }
      const directions = {};
      for (const [k, v] of Object.entries(state.byDirection)) {
        directions[k] = { ...v, copyRatePct: safeRate(v.copied || 0, v.shown || 0) };
      }
      const surpriseBuckets = {};
      for (const b of SURPRISE_BUCKETS) {
        const v = state.bySurpriseBucket[b] || { shown: 0, copied: 0, copiedRaw: 0, liked: 0, disliked: 0 };
        surpriseBuckets[b] = { ...v, copyRatePct: safeRate(v.copied || 0, v.shown || 0) };
      }
      const techniques = {};
      for (const [k, v] of Object.entries(state.byTechnique)) {
        techniques[k] = { ...v, likeRatePct: safeRate(v.liked || 0, v.shown || 0) };
      }
      const positions = {};
      for (const [k, v] of Object.entries(state.byPosition)) {
        positions[k] = { ...v, copyRatePct: safeRate(v.copied || 0, v.shown || 0) };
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
        schemaVersion: 2,
        enabled: state.enabled,
        hasData: true,
        storageBytes: getStorageBytes(),
        sources,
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
      const rows = ['phraseId,source,topicId,direction,surpriseBucket,shown,copied,copiedRaw,liked,disliked'];
      for (const [pid, v] of Object.entries(state.byPhrase)) {
        rows.push([
          pid,
          v.source || 'reply',
          v.topicId || '',
          v.dir || '',
          v.surpriseBucket || '',
          v.shown || 0,
          v.copied || 0,
          v.copiedRaw || v.copied || 0,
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
