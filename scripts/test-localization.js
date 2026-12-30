#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { exportPack, importPack, getStatus, syncTranslations, saveStoredMessages } = require('./localization/store');
const { serializeJsonl, parseJsonl, serializeCsv, parseCsv } = require('./localization/formats');
const { scanLanguagePack } = require('./localization/scanner');
const { buildStandaloneSite } = require('./localization/builder');

const ROOT = path.resolve(__dirname, '..');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
}

function run() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'chatting-tips-l10n-'));
  const simSource = path.join(tmpBase, 'source-data');
  const simTrans = path.join(tmpBase, 'translations');
  const simDist = path.join(tmpBase, 'dist');
  copyDir(path.join(ROOT, 'data'), simSource);

  const report = {
    incrementalSimulation: {},
    csvRoundTrip: {},
    missingTranslationBuildFail: {},
    negativeImportTests: []
  };

  try {
    // =========================================================================
    // 1. Initialize a clean baseline translation store for test locale `th-TH`
    // =========================================================================
    fs.mkdirSync(path.join(simTrans, 'th-TH'), { recursive: true });
    fs.writeFileSync(path.join(simTrans, 'th-TH', 'meta.json'), JSON.stringify({
      lang: 'th-TH',
      primaryField: 'th',
      primaryLangTag: 'th',
      uiLang: 'th-TH',
      displayMode: 'monolingual',
      packId: 'th-TH-sim',
      isTestPack: false,
      allowCjkInTranslation: false
    }, null, 2));

    const { merged: initRecords } = syncTranslations(simSource, simTrans, 'th-TH');
    for (const r of initRecords) {
      r.translation = `TH_${r.key.replace(/[^a-zA-Z0-9_.-]/g, '_')}`;
      r.status = 'done';
    }
    saveStoredMessages(simTrans, 'th-TH', initRecords);
    const baseCount = initRecords.length;

    // =========================================================================
    // 2. Simulate +100 added, 30 modified, 10 deleted in source DB
    //    (Using 100 new phrases without followUp/situation so each adds 1 exact key,
    //     30 modified phrase.text entries, and 10 deleted phrase.text-only entries)
    // =========================================================================
    const phrasesPath = path.join(simSource, 'chat-phrases.json');
    const phrasesDoc = JSON.parse(fs.readFileSync(phrasesPath, 'utf8'));

    // Find 10 phrases that have NO followUp and NO situation (or remove their 1-key entries cleanly)
    // Actually we can simulate cleanly on phrases: create 10 single-key records first? Better:
    // Let's measure exact key delta: remove 10 phrases that only have `situation` + `text`?
    // Even cleaner: strip `situation` & `followUp` on 10 target phrases BEFORE baseline snapshot,
    // so deleting those 10 phrases removes EXACTLY 10 keys, modifying 30 `text.zh` modifies EXACTLY 30 keys,
    // and adding 100 phrases with only `text.zh` adds EXACTLY 100 keys!
    const targetDeleteIds = [];
    for (const p of phrasesDoc.phrases) {
      if (!p.followUp && targetDeleteIds.length < 10) {
        delete p.situation;
        targetDeleteIds.push(p.id);
      }
    }
    fs.writeFileSync(phrasesPath, JSON.stringify(phrasesDoc, null, 2));

    // Re-baseline with exact 1-key deletable phrases
    fs.rmSync(path.join(simTrans, 'th-TH', 'messages.jsonl'), { force: true });
    const { merged: base2 } = syncTranslations(simSource, simTrans, 'th-TH');
    for (const r of base2) {
      r.translation = `TH_${r.recordId}_${r.fieldType}`;
      r.status = 'done';
    }
    saveStoredMessages(simTrans, 'th-TH', base2);
    const baselineTotal = base2.length;

    // Now mutate source DB:
    // (a) Delete 10 phrases (10 keys)
    const delSet = new Set(targetDeleteIds);
    phrasesDoc.phrases = phrasesDoc.phrases.filter(p => !delSet.has(p.id));
    // (b) Modify 30 phrases' text.zh (30 keys)
    let modCount = 0;
    for (const p of phrasesDoc.phrases) {
      if (modCount < 30 && p.text?.zh) {
        p.text.zh = p.text.zh + '（V2.2更新）';
        modCount++;
      }
    }
    // (c) Add 100 new phrases (each with 1 translatable key: text.zh)
    for (let i = 1; i <= 100; i++) {
      phrasesDoc.phrases.push({
        id: `sim-new-${String(i).padStart(3, '0')}`,
        categoryId: 'daily_reply',
        category: '日常接话',
        stageMin: 1,
        text: { id: `Kalimat baru simulasi nomor ${i}`, zh: `模拟新增话术第${i}条` }
      });
    }
    fs.writeFileSync(phrasesPath, JSON.stringify(phrasesDoc, null, 2));

    // Run delta export and check counts
    const deltaOut = path.join(tmpBase, 'delta-th.jsonl');
    const deltaRes = exportPack({
      sourceDir: simSource,
      translationsRoot: simTrans,
      lang: 'th-TH',
      delta: true,
      format: 'jsonl',
      outFile: deltaOut
    });
    const statusAfter = getStatus({ sourceDir: simSource, translationsRoot: simTrans, lang: 'th-TH' });

    assert(statusAfter.new === 100, `Expected new=100, got ${statusAfter.new}`);
    assert(statusAfter.source_changed === 30, `Expected source_changed=30, got ${statusAfter.source_changed}`);
    assert(statusAfter.deleted === 10, `Expected deleted=10, got ${statusAfter.deleted}`);
    assert(statusAfter.pendingToTranslate === 130, `Expected pending=130, got ${statusAfter.pendingToTranslate}`);
    assert(deltaRes.exportedCount === 130, `Expected delta export=130, got ${deltaRes.exportedCount}`);
    assert(statusAfter.done === baselineTotal - 30 - 10, `Unchanged records must remain done (${baselineTotal - 40}), got ${statusAfter.done}`);

    // Verify deleted translation history was preserved (NOT destroyed)
    const storedAfter = parseJsonl(fs.readFileSync(path.join(simTrans, 'th-TH', 'messages.jsonl'), 'utf8'));
    const deletedRecs = storedAfter.filter(r => r.status === 'deleted');
    assert(deletedRecs.length === 10 && deletedRecs.every(r => r.translation.startsWith('TH_')), 'Deleted records must retain human translation history');

    report.incrementalSimulation = {
      passed: true,
      baselineActive: baselineTotal,
      addedDetected: statusAfter.new,
      modifiedDetected: statusAfter.source_changed,
      deletedDetected: statusAfter.deleted,
      pendingToTranslate: statusAfter.pendingToTranslate,
      deltaExportedCount: deltaRes.exportedCount,
      unchangedPreservedCount: statusAfter.done,
      deletedHistoryPreserved: deletedRecs.length
    };

    // =========================================================================
    // 3. CSV export & import round-trip verification
    // =========================================================================
    const csvPath = path.join(tmpBase, 'delta-th.csv');
    const csvExp = exportPack({
      sourceDir: simSource,
      translationsRoot: simTrans,
      lang: 'th-TH',
      delta: true,
      format: 'csv',
      outFile: csvPath
    });
    const csvRows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
    assert(csvRows.length === 130, `Expected 130 CSV rows, got ${csvRows.length}`);

    // =========================================================================
    // 4. Verify production build FAILS when translations are missing (no Chinese fallback!)
    // =========================================================================
    let buildBlocked = false;
    let buildErrMsg = '';
    try {
      buildStandaloneSite({
        rootDir: ROOT,
        sourceDir: simSource,
        translationsRoot: simTrans,
        lang: 'th-TH',
        outRoot: simDist
      });
    } catch (err) {
      buildBlocked = /130 untranslated or outdated/i.test(err.message);
      buildErrMsg = err.message.split('\n')[0];
    }
    assert(buildBlocked, 'Production build MUST fail when translations are missing');
    report.missingTranslationBuildFail = { passed: true, message: buildErrMsg };

    // =========================================================================
    // 5. Negative Import & Integrity Validation Tests (ALL 7 MUST BE BLOCKED!)
    // =========================================================================
    const snapshotBefore = fs.readFileSync(path.join(simTrans, 'th-TH', 'messages.jsonl'), 'utf8');
    const sampleDelta = parseJsonl(fs.readFileSync(deltaOut, 'utf8'))[0];

    const negCases = [
      {
        name: '1. Missing / unknown ID',
        file: path.join(tmpBase, 'neg-missing-id.jsonl'),
        content: serializeJsonl([{ ...sampleDelta, key: 'phrase:nonexistent-999:text', translation: 'Sawasdee', status: 'done' }]),
        expectErrRe: /unknown or missing source ID/i
      },
      {
        name: '2. Duplicate ID in import file',
        file: path.join(tmpBase, 'neg-dup-id.jsonl'),
        content: serializeJsonl([
          { ...sampleDelta, translation: 'Sawasdee 1', status: 'done' },
          { ...sampleDelta, translation: 'Sawasdee 2', status: 'done' }
        ]),
        expectErrRe: /duplicate key/i
      },
      {
        name: '3. Stale translation (outdated sourceHash)',
        file: path.join(tmpBase, 'neg-stale.jsonl'),
        content: serializeJsonl([{ ...sampleDelta, sourceHash: '0000000000000000', translation: 'Sawasdee', status: 'done' }]),
        expectErrRe: /stale sourceHash/i
      },
      {
        name: '4. Blank translation',
        file: path.join(tmpBase, 'neg-blank.jsonl'),
        content: serializeJsonl([{ ...sampleDelta, translation: '   ', status: 'done' }]),
        expectErrRe: /blank translation/i
      },
      {
        name: '5. Invalid data structure (malformed JSONL)',
        file: path.join(tmpBase, 'neg-bad-struct.jsonl'),
        content: '{"key":"bad"\n[1,2,3]\n',
        expectErrRe: /Invalid JSONL/i
      },
      {
        name: '6. Wrong language mixed in (Chinese chars in non-Chinese locale)',
        file: path.join(tmpBase, 'neg-wrong-lang.jsonl'),
        content: serializeJsonl([{ ...sampleDelta, translation: 'Sawasdee 中文混入', status: 'done' }]),
        expectErrRe: /unexpected Chinese characters/i
      }
    ];

    for (const nc of negCases) {
      fs.writeFileSync(nc.file, nc.content, 'utf8');
      let blocked = false;
      let errMsg = '';
      try {
        importPack({ sourceDir: simSource, translationsRoot: simTrans, lang: 'th-TH', filePath: nc.file });
      } catch (err) {
        blocked = nc.expectErrRe.test(err.message);
        errMsg = err.message.split('\n').slice(0, 2).join(' | ');
      }
      const snapshotAfter = fs.readFileSync(path.join(simTrans, 'th-TH', 'messages.jsonl'), 'utf8');
      const intact = snapshotBefore === snapshotAfter;
      assert(blocked && intact, `Negative test failed: ${nc.name} (blocked=${blocked}, intact=${intact}, err=${errMsg})`);
      report.negativeImportTests.push({ name: nc.name, blocked, intact, errorSample: errMsg });
    }

    // 7. Broken reference check in scanner
    const brokenPackDir = path.join(tmpBase, 'broken-ref-pack');
    copyDir(path.join(ROOT, 'translations', 'en-US', 'test-pack-data'), brokenPackDir);
    const brokenTopicsPath = path.join(brokenPackDir, 'reply-topics.json');
    const brokenTopics = JSON.parse(fs.readFileSync(brokenTopicsPath, 'utf8'));
    brokenTopics[0].options.push({ ref: 'chat-999999-missing', direction: 'natural' });
    fs.writeFileSync(brokenTopicsPath, JSON.stringify(brokenTopics, null, 2));
    const brokenScan = scanLanguagePack(brokenPackDir, { lang: 'en-US', allowCjk: false });
    assert(!brokenScan.passed && brokenScan.summary.brokenRefs === 1, 'Scanner must catch broken phrase ref');
    report.negativeImportTests.push({
      name: '7. Broken phrase reference (ref integrity)',
      blocked: !brokenScan.passed,
      intact: true,
      errorSample: `brokenRefs=${brokenScan.summary.brokenRefs} (${brokenScan.brokenRefs[0].ref})`
    });

    // Complete CSV import of all 130 delta items to verify full CSV round-trip works cleanly
    for (const row of csvRows) {
      row.translation = `TH_CSV_${row.recordId}_${row.fieldType}`;
      row.status = 'done';
    }
    const csvFilledPath = path.join(tmpBase, 'delta-th-filled.csv');
    fs.writeFileSync(csvFilledPath, serializeCsv(csvRows), 'utf8');
    const csvImp = importPack({ sourceDir: simSource, translationsRoot: simTrans, lang: 'th-TH', filePath: csvFilledPath });
    const finalStatus = getStatus({ sourceDir: simSource, translationsRoot: simTrans, lang: 'th-TH' });
    assert(csvImp.importedCount === 130 && finalStatus.pendingToTranslate === 0, 'CSV round-trip import must complete all 130 pending entries');
    report.csvRoundTrip = {
      passed: true,
      exportedRows: csvExp.exportedCount,
      importedRows: csvImp.importedCount,
      finalPending: finalStatus.pendingToTranslate
    };

    console.log(JSON.stringify(report, null, 2));
    console.log('\nALL LOCALIZATION INCREMENTAL & NEGATIVE IMPORT TESTS PASSED!');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

run();
