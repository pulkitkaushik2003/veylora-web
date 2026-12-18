import readXlsxFile from 'read-excel-file/browser';

export interface ImportedRecipient {
  name?: string;
  phoneNumber?: string;
  email?: string;
  extra: Record<string, string>;
}

export interface ImportResult {
  lines: string[];
  skipped: number;
  docs?: { email: string; file: string }[];
  headers: string[];
  rows: Record<string, string>[];
  recipients: ImportedRecipient[];
}

/** Splits one CSV line, handling "quoted, values". */
function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function formatCell(c: unknown): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date && !Number.isNaN(c.getTime())) {
    return c.toISOString().slice(0, 10);
  }
  return String(c).trim();
}

async function readRows(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    const sheets = await readXlsxFile(file);
    const chosen = sheets.find(s => s.data && s.data.some(r => r.some(c => c !== null && c !== undefined && String(c).trim() !== ''))) ?? sheets[0];
    const rawRows = chosen?.data ?? [];
    const cleaned = rawRows
      .map((r: any[]) => r.map(formatCell))
      .filter(r => r.some(cell => cell !== ''));
    const maxCols = cleaned.reduce((m, r) => Math.max(m, r.length), 0);
    return cleaned.map(r => {
      const padded = r.slice();
      while (padded.length < maxCols) padded.push('');
      return padded;
    });
  }
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0] ?? '';
    const sep = first.includes(';') && !first.includes(',') ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ',';
    const cleaned = text
      .split(/\r?\n/)
      .filter(l => l.trim())
      .map(l => splitCsvLine(l, sep).map(c => c.trim()))
      .filter(r => r.some(cell => cell !== ''));
    const maxCols = cleaned.reduce((m, r) => Math.max(m, r.length), 0);
    return cleaned.map(r => {
      const padded = r.slice();
      while (padded.length < maxCols) padded.push('');
      return padded;
    });
  }
  throw new Error('Use an .xlsx or .csv file. (An old .xls file: open it in Excel and Save As .xlsx or .csv.)');
}

export interface DocPair { email: string; file: string; }

const IS_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const IS_PHONE = /^\+?[0-9][0-9 ()\-.]{5,}$/;

const PHONE_KEYWORDS = ['phone', 'mobile', 'mob', 'number', 'contact', 'cell', 'tel', 'whatsapp', 'wa', 'ph'];
const EMAIL_KEYWORDS = ['email', 'e-mail', 'mail'];
const NAME_KEYWORDS = ['name', 'full name', 'fullname', 'first name', 'firstname', 'last name', 'lastname', 'student', 'customer', 'client', 'person', 'candidate', 'member', 'user'];
const DOC_KEYWORDS = ['file', 'document', 'doc', 'attachment', 'pdf', 'certificate', 'photo'];

function matchIndices(headers: string[], keywords: string[]): number[] {
  const out: number[] = [];
  headers.forEach((h, i) => {
    const norm = h.toLowerCase().trim();
    if (!norm) return;
    if (keywords.some(k => norm === k || norm.includes(k))) out.push(i);
  });
  return out;
}

/**
 * Reads a "document list": one column with the email and one with the file name to send that person
 * (headers like email / file, document, attachment, pdf). Without headers: first column email, second file name.
 */
export async function importDocList(file: File): Promise<{ pairs: DocPair[]; skipped: number }> {
  const rows = await readRows(file);
  if (!rows.length) return { pairs: [], skipped: 0 };
  const header = rows[0].map(h => h.toLowerCase());
  const find = (...names: string[]) => header.findIndex(h => names.some(n => h === n || h.includes(n)));
  const emailCol = find(...EMAIL_KEYWORDS);
  const fileCol = find(...DOC_KEYWORDS);
  const hasHeader = emailCol >= 0 && fileCol >= 0 && emailCol !== fileCol;
  const pairs: DocPair[] = [];
  let skipped = 0;
  for (const row of hasHeader ? rows.slice(1) : rows) {
    const email = (hasHeader ? row[emailCol] : row[0]) ?? '';
    const name = (hasHeader ? row[fileCol] : row[1]) ?? '';
    if (!email && !name) continue;
    if (!IS_EMAIL.test(email) || !name) { skipped++; continue; }
    pairs.push({ email, file: name });
  }
  return { pairs, skipped };
}

/**
 * Reads ALL columns from an Excel/CSV sheet, detects header rows (skipping optional title rows),
 * extracts every matching phone/email column per row along with name and all extra columns,
 * and returns both formatted lines and structured multi-column rows.
 */
export async function importRecipients(file: File, kind: 'EMAIL' | 'PHONE'): Promise<ImportResult> {
  const rows = await readRows(file);
  if (!rows.length) return { lines: [], skipped: 0, headers: [], rows: [], recipients: [] };

  const valid = (v: string) => (kind === 'EMAIL' ? IS_EMAIL.test(v) : IS_PHONE.test(v));

  // Locate header row within the first 5 non-empty rows (handles optional banner/title rows above the header).
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const candidate = rows[i];
    const hasValueInRow = candidate.some(c => IS_EMAIL.test(c) || IS_PHONE.test(c));
    if (hasValueInRow) break;
    const phoneHits = matchIndices(candidate, PHONE_KEYWORDS);
    const emailHits = matchIndices(candidate, EMAIL_KEYWORDS);
    const nameHits = matchIndices(candidate, NAME_KEYWORDS);
    if ((kind === 'EMAIL' ? emailHits.length : phoneHits.length) > 0 || nameHits.length > 0 || candidate.filter(Boolean).length >= 2) {
      if (i + 1 < rows.length && rows[i + 1].some(c => valid(c))) {
        headerRowIdx = i;
        break;
      }
      if ((kind === 'EMAIL' ? emailHits.length : phoneHits.length) > 0) {
        headerRowIdx = i;
        break;
      }
    }
  }

  const hasHeader = headerRowIdx >= 0;
  const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const headers: string[] = hasHeader
    ? rows[headerRowIdx].map((h, i) => h || `Column ${i + 1}`)
    : Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);

  const lowerHeaders = headers.map(h => h.toLowerCase());
  const phoneCols = hasHeader ? matchIndices(lowerHeaders, PHONE_KEYWORDS) : [];
  const emailCols = hasHeader ? matchIndices(lowerHeaders, EMAIL_KEYWORDS) : [];
  const addrCols = kind === 'EMAIL' ? emailCols : phoneCols;
  const nameCols = hasHeader ? matchIndices(lowerHeaders, NAME_KEYWORDS).filter(i => !addrCols.includes(i)) : [];
  const docCol = kind === 'EMAIL' && hasHeader
    ? lowerHeaders.findIndex((h, i) => !addrCols.includes(i) && !nameCols.includes(i) && DOC_KEYWORDS.some(n => h === n || h.includes(n)))
    : -1;

  const dataRows = hasHeader ? rows.slice(headerRowIdx + 1) : rows;
  const docs: { email: string; file: string }[] = [];
  const lines: string[] = [];
  const parsedRows: Record<string, string>[] = [];
  const recipients: ImportedRecipient[] = [];
  let skipped = 0;

  for (const row of dataRows) {
    if (!row.some(c => c !== '')) continue;

    // Build full record preserving ALL columns from the Excel row
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      record[headers[c]] = (row[c] ?? '').trim();
    }

    // Extract all valid primary addresses (across all matching address columns, or scan all columns if unmapped)
    let addresses: string[] = [];
    if (addrCols.length) {
      addresses = addrCols.map(i => (row[i] ?? '').trim()).filter(v => v && valid(v));
    }
    if (!addresses.length) {
      addresses = row.map(c => c.trim()).filter(v => v && valid(v));
    }

    if (!addresses.length) {
      // Only count as skipped if the row actually had some content in expected address columns or the row itself
      skipped++;
      continue;
    }

    // Deduplicate addresses within the same row while preserving order
    addresses = Array.from(new Set(addresses));

    // Resolve name: combine all name columns (e.g., First Name + Last Name), or pick first non-address text cell
    let name = '';
    if (nameCols.length) {
      name = nameCols.map(i => (row[i] ?? '').trim()).filter(v => v && !valid(v)).join(' ');
    } else if (!hasHeader) {
      const nonAddr = row.map(c => c.trim()).filter(v => v && !IS_PHONE.test(v) && !IS_EMAIL.test(v));
      name = nonAddr[0] ?? '';
    }

    // Also capture cross-channel contact (email in PHONE mode, phone in EMAIL mode) if present
    const rowEmail = emailCols.map(i => (row[i] ?? '').trim()).find(v => IS_EMAIL.test(v))
      ?? row.map(c => c.trim()).find(v => IS_EMAIL.test(v));
    const rowPhone = phoneCols.map(i => (row[i] ?? '').trim()).find(v => IS_PHONE.test(v))
      ?? row.map(c => c.trim()).find(v => IS_PHONE.test(v));

    parsedRows.push(record);

    for (const addr of addresses) {
      lines.push(name && !valid(name) ? `${name.replace(/[,;]/g, ' ')},${addr}` : addr);
      const rec: ImportedRecipient = {
        extra: record,
      };
      if (name) rec.name = name;
      if (kind === 'EMAIL') {
        rec.email = addr;
        if (rowPhone) rec.phoneNumber = rowPhone;
      } else {
        rec.phoneNumber = addr;
        if (rowEmail) rec.email = rowEmail;
      }
      recipients.push(rec);

      if (kind === 'EMAIL' && docCol >= 0) {
        const doc = (row[docCol] ?? '').trim();
        if (doc) docs.push({ email: addr, file: doc });
      }
    }
  }

  return { lines, skipped, docs, headers, rows: parsedRows, recipients };
}
