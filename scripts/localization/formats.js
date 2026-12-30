'use strict';

// UTF-8 JSONL & RFC-4180 CSV serialization helpers (zero external dependencies)

function serializeJsonl(records) {
  return records.map(r => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '');
}

function parseJsonl(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error(`Line ${i + 1}: expected JSON object`);
      }
      out.push(obj);
    } catch (err) {
      throw new Error(`Invalid JSONL at line ${i + 1}: ${err.message}`);
    }
  }
  return out;
}

const CSV_COLUMNS = [
  'key',
  'recordId',
  'fieldType',
  'contentCategory',
  'source',
  'sourceHash',
  'context',
  'targetLang',
  'translation',
  'status'
];

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function serializeCsv(records) {
  const header = CSV_COLUMNS.join(',');
  const rows = records.map(r => CSV_COLUMNS.map(col => csvEscape(r[col])).join(','));
  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';
}

function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r') {
        if (src[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  if (inQuotes) throw new Error('Invalid CSV: unterminated quoted field');
  if (rows.length === 0) return [];

  const header = rows[0].map(h => h.trim());
  const requiredCols = ['key', 'sourceHash', 'translation'];
  for (const rc of requiredCols) {
    if (!header.includes(rc)) {
      throw new Error(`Invalid CSV header: missing required column "${rc}"`);
    }
  }

  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r];
    if (vals.length === 1 && vals[0].trim() === '') continue;
    const obj = {};
    for (let c = 0; c < header.length; c++) {
      obj[header[c]] = vals[c] ?? '';
    }
    out.push(obj);
  }
  return out;
}

module.exports = {
  CSV_COLUMNS,
  serializeJsonl,
  parseJsonl,
  serializeCsv,
  parseCsv
};
