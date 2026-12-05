/**
 * A small RFC 4180 CSV reader. Brokerage exports put newlines and commas inside
 * quoted cells (Robinhood writes "Apple\nCUSIP: 037833100"), so a line-by-line split
 * is not enough. The delimiter is detected from the first lines: comma, semicolon or tab.
 */

export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const sample = text.split(/\r?\n/, 20).join('\n');
  const count = (ch: string) => {
    let n = 0;
    let quoted = false;
    for (const c of sample) {
      if (c === '"') quoted = !quoted;
      else if (c === ch && !quoted) n++;
    }
    return n;
  };
  const tabs = count('\t');
  const semis = count(';');
  const commas = count(',');
  if (tabs > semis && tabs > commas) return '\t';
  return semis > commas ? ';' : ',';
}

/** Parse CSV text into rows of trimmed cells. Blank lines are kept as empty rows. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

/**
 * Read a number the way brokerages write it: "$1,234.56", "-$12.30", "(1,234.56)"
 * for negatives, "+1.2%", "1.234,56" with a decimal comma. Dashes, "n/a" and blanks
 * give NaN.
 */
export function parseAmount(raw: string | undefined, decimalComma = false): number {
  if (raw == null) return NaN;
  let v = raw.trim();
  if (!v || /^(-+|n\/?a|--|—)$/i.test(v)) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(v)) {
    neg = true;
    v = v.slice(1, -1);
  }
  v = v.replace(/[\s$€£¥%]|USD|EUR|GBP|CHF|CAD|JPY/gi, '');
  if (v.startsWith('-')) {
    neg = !neg;
    v = v.slice(1);
  } else if (v.startsWith('+')) v = v.slice(1);
  if (decimalComma) v = v.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  else v = v.replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) return NaN;
  const x = parseFloat(v);
  return neg ? -x : x;
}
