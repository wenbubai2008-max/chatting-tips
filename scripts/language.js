#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { exportPack, importPack, getStatus, loadMeta } = require('./localization/store');
const { buildStandaloneSite } = require('./localization/builder');
const { scanLanguagePack } = require('./localization/scanner');

const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(tok);
    }
  }
  return args;
}

function usage() {
  console.log(`Usage:
  node scripts/language.js export   --lang <lang> [--delta] [--format jsonl|csv] [--out <file>] [--source-dir <dir>] [--translations-dir <dir>]
  node scripts/language.js import   --lang <lang> --file <file> [--source-dir <dir>] [--translations-dir <dir>]
  node scripts/language.js status   --lang <lang> [--source-dir <dir>] [--translations-dir <dir>]
  node scripts/language.js validate --lang <lang> [--source-dir <dir>] [--translations-dir <dir>] [--data-dir <dir>]
  node scripts/language.js build    --lang <lang> [--source-dir <dir>] [--translations-dir <dir>] [--out-dir <dir>] [--test-pack]
`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  const lang = args.lang;

  if (!cmd || args.help) {
    usage();
    process.exit(cmd ? 0 : 1);
  }
  if (!lang || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(lang)) {
    console.error('Error: valid --lang is required (e.g. zh-CN, id-ID, en-US, th-TH)');
    process.exit(1);
  }

  const sourceDir = args['source-dir'] ? path.resolve(args['source-dir']) : path.join(ROOT, 'data');
  const translationsRoot = args['translations-dir'] ? path.resolve(args['translations-dir']) : path.join(ROOT, 'translations');
  const outRoot = args['out-dir'] ? path.resolve(args['out-dir']) : path.join(ROOT, 'dist');

  try {
    if (cmd === 'export') {
      const format = String(args.format || 'jsonl').toLowerCase();
      if (format !== 'jsonl' && format !== 'csv') {
        throw new Error(`Unsupported format "${format}". Use jsonl or csv.`);
      }
      const res = exportPack({
        sourceDir,
        translationsRoot,
        lang,
        delta: Boolean(args.delta),
        format,
        outFile: args.out ? path.resolve(args.out) : undefined
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'import') {
      if (!args.file) throw new Error('--file <path> is required for import');
      const res = importPack({
        sourceDir,
        translationsRoot,
        lang,
        filePath: path.resolve(args.file)
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'status') {
      const res = getStatus({ sourceDir, translationsRoot, lang });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'validate') {
      const meta = loadMeta(translationsRoot, lang);
      const result = { lang, isTestPack: Boolean(meta.isTestPack) };
      if (args['data-dir']) {
        const targetDataDir = path.resolve(args['data-dir']);
        const scan = scanLanguagePack(targetDataDir, { lang, allowCjk: Boolean(meta.allowCjkInTranslation) });
        result.scan = scan;
        console.log(JSON.stringify(result, null, 2));
        if (!scan.passed) process.exit(1);
      } else {
        const status = getStatus({ sourceDir, translationsRoot, lang });
        const distDataDir = path.join(outRoot, lang, 'data');
        const distHtml = path.join(outRoot, lang, 'index.html');
        result.status = status;
        if (fs.existsSync(distDataDir)) {
          result.distScan = scanLanguagePack(distDataDir, {
            lang,
            allowCjk: Boolean(meta.allowCjkInTranslation),
            htmlPath: fs.existsSync(distHtml) ? distHtml : null
          });
        }
        const ok = (meta.isTestPack ? true : status.pendingToTranslate === 0) &&
                   (!result.distScan || result.distScan.passed);
        result.passed = ok;
        console.log(JSON.stringify(result, null, 2));
        if (!ok) process.exit(1);
      }
    } else if (cmd === 'build') {
      const res = buildStandaloneSite({
        rootDir: ROOT,
        sourceDir,
        translationsRoot,
        lang,
        outRoot,
        version: args.version || 'v2.2',
        testPack: Boolean(args['test-pack'])
      });
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.error(`Unknown command: ${cmd}`);
      usage();
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}

main();
