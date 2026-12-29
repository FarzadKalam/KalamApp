export type MigrationFileFormat =
  | 'xlsx'
  | 'xls'
  | 'csv'
  | 'tsv'
  | 'json'
  | 'xml'
  | 'sql'
  | 'sqlite'
  | 'bak'
  | 'mdf'
  | 'mdb'
  | 'unknown';

export interface ParsedMigrationTable {
  name: string;
  headers: string[];
  matrix: string[][];
  rowCount: number;
}

export interface BinaryBackupNotice {
  format: 'bak' | 'mdf' | 'mdb';
  titleFa: string;
  descriptionFa: string;
  supportsSqlServerExtractor: boolean;
}

export interface ParsedMigrationFile {
  format: MigrationFileFormat;
  fileName: string;
  fileSizeBytes: number;
  tables: ParsedMigrationTable[];
  binaryBackupNotice?: BinaryBackupNotice;
  warnings: string[];
}

const SQLITE_MAGIC = 'SQLite format 3\0';
const MAX_SQLITE_ROWS_PER_TABLE = 100_000;
const MAX_SQL_ROWS_PER_TABLE = 100_000;

export const detectMigrationFileFormat = (fileName: string, bytes?: Uint8Array): MigrationFileFormat => {
  const ext = String(fileName || '').trim().toLowerCase().split('.').pop() || '';
  if (bytes && bytes.length >= 16) {
    const header = new TextDecoder('ascii').decode(bytes.subarray(0, 16));
    if (header === SQLITE_MAGIC) return 'sqlite';
    // SQL Server BAK header typically begins with TAPE
    const tape = new TextDecoder('ascii').decode(bytes.subarray(0, 4));
    if (tape === 'TAPE' && (ext === 'bak' || ext === 'trn' || !ext)) return 'bak';
  }
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'xls') return 'xls';
  if (ext === 'csv') return 'csv';
  if (ext === 'tsv') return 'tsv';
  if (ext === 'json') return 'json';
  if (ext === 'xml') return 'xml';
  if (ext === 'sql') return 'sql';
  if (ext === 'sqlite' || ext === 'sqlite3' || ext === 'db') return 'sqlite';
  if (ext === 'bak' || ext === 'trn') return 'bak';
  if (ext === 'mdf' || ext === 'ldf') return 'mdf';
  if (ext === 'mdb' || ext === 'accdb') return 'mdb';
  return 'unknown';
};

const detectDelimiter = (text: string): string => {
  const firstLine = (text.split(/\r?\n/).find((line) => line.trim().length > 0) || '');
  const counts: Array<[string, number]> = [
    ['\t', (firstLine.match(/\t/g) || []).length],
    [';', (firstLine.match(/;/g) || []).length],
    [',', (firstLine.match(/,/g) || []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
};

export const parseDelimitedText = (text: string, forcedDelimiter?: string): string[][] => {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];
  const delimiter = forcedDelimiter || detectDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
};

const objectsToTable = (name: string, items: Array<Record<string, any>>): ParsedMigrationTable => {
  const headerSet = new Set<string>();
  const sampleLimit = Math.min(items.length, 500);
  for (let i = 0; i < sampleLimit; i += 1) {
    const obj = items[i];
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      Object.keys(obj).forEach((k) => headerSet.add(k));
    }
  }
  const headers = Array.from(headerSet);
  const matrix: string[][] = [headers];
  for (const obj of items) {
    if (!obj || typeof obj !== 'object') continue;
    matrix.push(
      headers.map((key) => {
        const val = obj[key];
        if (val === null || val === undefined) return '';
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val).trim();
      }),
    );
  }
  return { name, headers, matrix, rowCount: Math.max(0, matrix.length - 1) };
};

export const parseJsonTables = (text: string): ParsedMigrationTable[] => {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (Array.isArray(parsed)) {
    return [objectsToTable('Data', parsed)];
  }
  if (parsed && typeof parsed === 'object') {
    const tables: ParsedMigrationTable[] = [];
    for (const [key, val] of Object.entries(parsed)) {
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
        tables.push(objectsToTable(key, val as Array<Record<string, any>>));
      }
    }
    if (tables.length > 0) return tables;
    return [objectsToTable('Data', [parsed])];
  }
  return [];
};

export const parseXmlTables = (text: string): ParsedMigrationTable[] => {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(clean, 'application/xml');
    const parseError = doc.querySelector('parsererror');
    if (parseError) throw new Error('ساختار فایل XML معتبر نیست.');

    const root = doc.documentElement;
    const grouped = new Map<string, Array<Record<string, string>>>();
    const children = Array.from(root.children);
    for (const child of children) {
      const grandChildren = Array.from(child.children);
      if (grandChildren.length === 0) continue;
      // اگر ساختار <Root><Table><Row><Col> باشد
      const looksNested = grandChildren.some((gc) => gc.children.length > 0);
      if (looksNested) {
        const tableRows: Array<Record<string, string>> = [];
        for (const rowNode of grandChildren) {
          const obj: Record<string, string> = {};
          Array.from(rowNode.children).forEach((colNode) => {
            obj[colNode.tagName] = String(colNode.textContent || '').trim();
          });
          Array.from(rowNode.attributes).forEach((attr) => {
            if (!(attr.name in obj)) obj[attr.name] = String(attr.value || '').trim();
          });
          if (Object.keys(obj).length > 0) tableRows.push(obj);
        }
        if (tableRows.length > 0) {
          grouped.set(child.tagName, [...(grouped.get(child.tagName) || []), ...tableRows]);
        }
      } else {
        const obj: Record<string, string> = {};
        grandChildren.forEach((colNode) => {
          obj[colNode.tagName] = String(colNode.textContent || '').trim();
        });
        Array.from(child.attributes).forEach((attr) => {
          if (!(attr.name in obj)) obj[attr.name] = String(attr.value || '').trim();
        });
        if (Object.keys(obj).length > 0) {
          grouped.set(child.tagName, [...(grouped.get(child.tagName) || []), obj]);
        }
      }
    }
    return Array.from(grouped.entries()).map(([name, rows]) => objectsToTable(name, rows));
  }

  return [];
};

const stripSqlIdentifier = (raw: string): string => {
  const parts = raw.trim().split('.');
  const last = parts[parts.length - 1] || raw;
  return last.replace(/^[\["`]|[\]"`]$/g, '').trim();
};

const extractCreateTableColumns = (sql: string): Map<string, string[]> => {
  const colsByTable = new Map<string, string[]>();
  const regex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_.\[\]"`]+)\s*\(([\s\S]*?)\)\s*(?:;|ON\s+\[PRIMARY\]|GO|\n\s*\n|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sql)) !== null) {
    const tableName = stripSqlIdentifier(match[1]);
    const body = match[2];
    const cols: string[] = [];
    let depth = 0;
    let current = '';
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        cols.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    if (current.trim()) cols.push(current.trim());

    const parsedNames = cols
      .map((def) => {
        if (/^(?:CONSTRAINT|PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|INDEX|KEY)\b/i.test(def)) return '';
        const colMatch = def.match(/^(\[[^\]]+\]|"[^"]+"|`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s+/);
        return colMatch ? stripSqlIdentifier(colMatch[1]) : '';
      })
      .filter(Boolean);

    if (parsedNames.length > 0) colsByTable.set(tableName, parsedNames);
  }
  return colsByTable;
};

const parseSqlValueTuples = (valuesText: string): string[][] => {
  const tuples: string[][] = [];
  let i = 0;
  const len = valuesText.length;

  while (i < len) {
    while (i < len && valuesText[i] !== '(') i += 1;
    if (i >= len) break;
    i += 1; // skip '('
    const row: string[] = [];
    let current = '';
    let inString = false;
    let isQuotedValue = false;

    while (i < len) {
      const ch = valuesText[i];
      const next = valuesText[i + 1];

      if (inString) {
        if (ch === "'" && next === "'") {
          current += "'";
          i += 2;
          continue;
        }
        if (ch === '\\' && next === "'") {
          current += "'";
          i += 2;
          continue;
        }
        if (ch === "'") {
          inString = false;
          i += 1;
          continue;
        }
        current += ch;
        i += 1;
        continue;
      }

      // Handle SQL Server N'...' prefix
      if ((ch === 'N' || ch === 'n') && next === "'" && current.trim() === '') {
        current = '';
        inString = true;
        isQuotedValue = true;
        i += 2;
        continue;
      }
      if (ch === "'") {
        if (!isQuotedValue && current.trim() === '') current = '';
        inString = true;
        isQuotedValue = true;
        i += 1;
        continue;
      }
      if (ch === ',') {
        const trimmed = current.trim();
        row.push(!isQuotedValue && /^NULL$/i.test(trimmed) ? '' : (isQuotedValue ? current : trimmed));
        current = '';
        isQuotedValue = false;
        i += 1;
        continue;
      }
      if (ch === ')') {
        const trimmed = current.trim();
        row.push(!isQuotedValue && /^NULL$/i.test(trimmed) ? '' : (isQuotedValue ? current : trimmed));
        tuples.push(row);
        i += 1;
        break;
      }
      current += ch;
      i += 1;
    }
  }
  return tuples;
};

export const parseSqlDumpTables = (text: string): { tables: ParsedMigrationTable[]; warnings: string[] } => {
  const clean = text.replace(/^\uFEFF/, '');
  const warnings: string[] = [];
  const createCols = extractCreateTableColumns(clean);
  const rowsByTable = new Map<string, { headers: string[]; rows: string[][] }>();

  const insertRegex = /INSERT\s+(?:IGNORE\s+)?INTO\s+([A-Za-z0-9_.\[\]"`]+)\s*(?:\(([^)]*)\))?\s*VALUES\s*([\s\S]*?)(?:;|(?=\r?\n\s*(?:GO|INSERT\s|CREATE\s|ALTER\s|SET\s|COMMIT\s))|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = insertRegex.exec(clean)) !== null) {
    const tableName = stripSqlIdentifier(match[1]);
    const rawCols = match[2] ? match[2].split(',').map((c) => stripSqlIdentifier(c)).filter(Boolean) : [];
    const valuesBlock = match[3] || '';
    const tuples = parseSqlValueTuples(valuesBlock);
    if (!tuples.length) continue;

    const existing = rowsByTable.get(tableName);
    const headers = rawCols.length > 0
      ? rawCols
      : createCols.get(tableName)
        || existing?.headers
        || tuples[0].map((_, idx) => `col_${idx + 1}`);

    const entry = existing || { headers, rows: [] };
    for (const tuple of tuples) {
      if (entry.rows.length >= MAX_SQL_ROWS_PER_TABLE) {
        warnings.push(`جدول ${tableName} بیش از ${MAX_SQL_ROWS_PER_TABLE} ردیف دارد و برش داده شد.`);
        break;
      }
      const padded = headers.map((_, idx) => tuple[idx] ?? '');
      entry.rows.push(padded);
    }
    rowsByTable.set(tableName, entry);
  }

  const tables: ParsedMigrationTable[] = Array.from(rowsByTable.entries()).map(([name, data]) => ({
    name,
    headers: data.headers,
    matrix: [data.headers, ...data.rows],
    rowCount: data.rows.length,
  }));

  if (tables.length === 0) {
    warnings.push('هیچ دستور INSERT معتبری در فایل SQL پیدا نشد.');
  }

  return { tables, warnings };
};

// --- Pure TypeScript SQLite3 B-tree Reader (no WASM / external binary) ---
const readVarint = (view: DataView, offset: number): { value: number; length: number } => {
  let result = 0;
  for (let i = 0; i < 9; i += 1) {
    if (offset + i >= view.byteLength) return { value: result, length: i };
    const byte = view.getUint8(offset + i);
    if (i === 8) {
      result = result * 256 + byte;
      return { value: result, length: 9 };
    }
    result = result * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      return { value: result, length: i + 1 };
    }
  }
  return { value: result, length: 9 };
};

const readSqliteRecord = (
  bytes: Uint8Array,
  pageSize: number,
  usableSize: number,
  payloadStart: number,
  totalPayloadSize: number,
  localSize: number,
  overflowPage: number,
): string[] => {
  const payload = new Uint8Array(totalPayloadSize);
  const firstCopy = Math.min(localSize, totalPayloadSize, bytes.length - payloadStart);
  if (firstCopy > 0) payload.set(bytes.subarray(payloadStart, payloadStart + firstCopy), 0);

  let copied = firstCopy;
  let nextOverflow = overflowPage;
  let guard = 0;
  while (copied < totalPayloadSize && nextOverflow > 0 && guard < 1024) {
    guard += 1;
    const ovOffset = (nextOverflow - 1) * pageSize;
    if (ovOffset + 4 > bytes.length) break;
    const ovView = new DataView(bytes.buffer, bytes.byteOffset + ovOffset, Math.min(pageSize, bytes.length - ovOffset));
    nextOverflow = ovView.getUint32(0, false);
    const chunkMax = Math.max(0, usableSize - 4);
    const toCopy = Math.min(chunkMax, totalPayloadSize - copied, bytes.length - (ovOffset + 4));
    if (toCopy <= 0) break;
    payload.set(bytes.subarray(ovOffset + 4, ovOffset + 4 + toCopy), copied);
    copied += toCopy;
  }

  const pView = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const headerInfo = readVarint(pView, 0);
  const headerEnd = Math.min(headerInfo.value, payload.byteLength);
  const serialTypes: number[] = [];
  let hOff = headerInfo.length;
  while (hOff < headerEnd) {
    const st = readVarint(pView, hOff);
    serialTypes.push(st.value);
    hOff += st.length;
  }

  const values: string[] = [];
  let bOff = headerEnd;
  const textDecoder = new TextDecoder('utf-8');
  for (const st of serialTypes) {
    if (st === 0) {
      values.push('');
    } else if (st === 1) {
      values.push(bOff + 1 <= pView.byteLength ? String(pView.getInt8(bOff)) : '');
      bOff += 1;
    } else if (st === 2) {
      values.push(bOff + 2 <= pView.byteLength ? String(pView.getInt16(bOff, false)) : '');
      bOff += 2;
    } else if (st === 3) {
      if (bOff + 3 <= pView.byteLength) {
        const raw = (pView.getUint8(bOff) << 16) | (pView.getUint8(bOff + 1) << 8) | pView.getUint8(bOff + 2);
        values.push(String(raw & 0x800000 ? raw - 0x1000000 : raw));
      } else values.push('');
      bOff += 3;
    } else if (st === 4) {
      values.push(bOff + 4 <= pView.byteLength ? String(pView.getInt32(bOff, false)) : '');
      bOff += 4;
    } else if (st === 5) {
      if (bOff + 6 <= pView.byteLength) {
        const hi = pView.getInt16(bOff, false);
        const lo = pView.getUint32(bOff + 2, false);
        values.push(String(hi * 4294967296 + lo));
      } else values.push('');
      bOff += 6;
    } else if (st === 6) {
      values.push(bOff + 8 <= pView.byteLength ? pView.getBigInt64(bOff, false).toString() : '');
      bOff += 8;
    } else if (st === 7) {
      values.push(bOff + 8 <= pView.byteLength ? String(pView.getFloat64(bOff, false)) : '');
      bOff += 8;
    } else if (st === 8) {
      values.push('0');
    } else if (st === 9) {
      values.push('1');
    } else if (st >= 12 && st % 2 === 0) {
      const len = (st - 12) / 2;
      values.push(`[BLOB ${len}B]`);
      bOff += len;
    } else if (st >= 13 && st % 2 === 1) {
      const len = (st - 13) / 2;
      const end = Math.min(bOff + len, payload.byteLength);
      values.push(textDecoder.decode(payload.subarray(bOff, end)));
      bOff += len;
    } else {
      values.push('');
    }
  }
  return values;
};

const walkSqliteTableBTree = (
  bytes: Uint8Array,
  pageNumber: number,
  pageSize: number,
  usableSize: number,
  outRows: string[][],
  maxRows: number,
  visited = new Set<number>(),
) => {
  if (pageNumber < 1 || visited.has(pageNumber) || outRows.length >= maxRows) return;
  visited.add(pageNumber);

  const pageOffset = (pageNumber - 1) * pageSize;
  if (pageOffset + pageSize > bytes.length && pageOffset >= bytes.length) return;
  const headerStart = pageNumber === 1 ? 100 : 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset + pageOffset, Math.min(pageSize, bytes.length - pageOffset));
  const pageType = view.getUint8(headerStart);
  const cellCount = view.getUint16(headerStart + 3, false);

  if (pageType === 0x05) {
    // Interior table B-tree page
    const pointerArrayStart = headerStart + 12;
    for (let i = 0; i < cellCount; i += 1) {
      if (outRows.length >= maxRows) break;
      const cellOff = view.getUint16(pointerArrayStart + i * 2, false);
      const childPage = view.getUint32(cellOff, false);
      walkSqliteTableBTree(bytes, childPage, pageSize, usableSize, outRows, maxRows, visited);
    }
    const rightMost = view.getUint32(headerStart + 8, false);
    walkSqliteTableBTree(bytes, rightMost, pageSize, usableSize, outRows, maxRows, visited);
    return;
  }

  if (pageType !== 0x0d) return; // Not a leaf table B-tree page
  const pointerArrayStart = headerStart + 8;
  const maxLocal = usableSize - 35;
  const minLocal = Math.floor(((usableSize - 12) * 32) / 255) - 23;

  for (let i = 0; i < cellCount; i += 1) {
    if (outRows.length >= maxRows) break;
    const cellOff = view.getUint16(pointerArrayStart + i * 2, false);
    const pSize = readVarint(view, cellOff);
    const rId = readVarint(view, cellOff + pSize.length);
    const totalPayload = pSize.value;
    const payloadStartAbs = pageOffset + cellOff + pSize.length + rId.length;

    let localSize = totalPayload;
    let overflowPage = 0;
    if (totalPayload > maxLocal) {
      const k = minLocal + ((totalPayload - minLocal) % (usableSize - 4));
      localSize = k <= maxLocal ? k : minLocal;
      const ovPos = cellOff + pSize.length + rId.length + localSize;
      if (ovPos + 4 <= view.byteLength) overflowPage = view.getUint32(ovPos, false);
    }

    const row = readSqliteRecord(bytes, pageSize, usableSize, payloadStartAbs, totalPayload, localSize, overflowPage);
    outRows.push(row);
  }
};

export const parseSqliteDatabase = (bytes: Uint8Array): { tables: ParsedMigrationTable[]; warnings: string[] } => {
  const warnings: string[] = [];
  if (bytes.length < 100) throw new Error('فایل SQLite معتبر نیست.');
  const magic = new TextDecoder('ascii').decode(bytes.subarray(0, 16));
  if (magic !== SQLITE_MAGIC) throw new Error('سربرگ فایل SQLite شناسایی نشد.');

  const headerView = new DataView(bytes.buffer, bytes.byteOffset, 100);
  const rawPageSize = headerView.getUint16(16, false);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  const reservedSpace = headerView.getUint8(20);
  const usableSize = pageSize - reservedSpace;

  const masterRows: string[][] = [];
  walkSqliteTableBTree(bytes, 1, pageSize, usableSize, masterRows, 2000);

  const tables: ParsedMigrationTable[] = [];
  for (const mRow of masterRows) {
    const type = String(mRow[0] || '').toLowerCase();
    const tblName = String(mRow[2] || '').trim();
    const rootPage = Number(mRow[3] || 0);
    const createSql = String(mRow[4] || '');
    if (type !== 'table' || !tblName || tblName.startsWith('sqlite_') || rootPage <= 0) continue;

    const extracted = extractCreateTableColumns(createSql);
    const rows: string[][] = [];
    walkSqliteTableBTree(bytes, rootPage, pageSize, usableSize, rows, MAX_SQLITE_ROWS_PER_TABLE);
    if (rows.length >= MAX_SQLITE_ROWS_PER_TABLE) {
      warnings.push(`جدول ${tblName} بیش از ${MAX_SQLITE_ROWS_PER_TABLE} ردیف دارد و برش داده شد.`);
    }

    const headers = extracted.get(tblName)
      || Array.from(extracted.values())[0]
      || (rows[0] ? rows[0].map((_, idx) => `col_${idx + 1}`) : []);

    if (headers.length === 0 && rows.length === 0) continue;
    const matrix: string[][] = [
      headers,
      ...rows.map((r) => headers.map((_, idx) => r[idx] ?? '')),
    ];
    tables.push({
      name: tblName,
      headers,
      matrix,
      rowCount: rows.length,
    });
  }

  return { tables, warnings };
};

export const parseMigrationFile = async (
  file: File,
  textEncoding: 'utf-8' | 'windows-1256' = 'utf-8',
): Promise<ParsedMigrationFile> => {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = detectMigrationFileFormat(file.name, bytes);
  const warnings: string[] = [];

  if (format === 'bak' || format === 'mdf') {
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables: [],
      warnings: [],
      binaryBackupNotice: {
        format,
        titleFa: format === 'bak' ? 'فایل بکاپ SQL Server (.bak) شناسایی شد' : 'فایل دیتابیس SQL Server (.mdf) شناسایی شد',
        descriptionFa:
          'فایل‌های بکاپ و دیتابیس SQL Server (مورد استفاده در سپیدار، هلو، محک و باران) به‌صورت باینری قفل‌شده ذخیره می‌شوند و مرورگر نمی‌تواند آن‌ها را مستقیم باز کند. برای انتقال امن و بدون تغییر در اطلاعات اصلی، اسکریپت استخراج فقط‌خواندنی (Read-Only) را دانلود و روی سیستم دارای SQL Server اجرا کنید تا خروجی CSV/UTF-8 استاندارد تحویل بگیرید و همین‌جا بارگذاری کنید.',
        supportsSqlServerExtractor: true,
      },
    };
  }

  if (format === 'mdb') {
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables: [],
      warnings: [],
      binaryBackupNotice: {
        format,
        titleFa: 'فایل دیتابیس Access (.mdb / .accdb) شناسایی شد',
        descriptionFa:
          'برای ورود امن فایل‌های Access، ابتدا جداول موردنظر (کالاها، مشتریان، فاکتورها) را از Microsoft Access به فرمت Excel یا CSV (UTF-8) خروجی بگیرید و سپس در همین ویزارد بارگذاری کنید.',
        supportsSqlServerExtractor: false,
      },
    };
  }

  if (format === 'sqlite') {
    const parsed = parseSqliteDatabase(bytes);
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables: parsed.tables,
      warnings: parsed.warnings,
    };
  }

  if (format === 'sql') {
    const text = new TextDecoder(textEncoding).decode(bytes);
    const parsed = parseSqlDumpTables(text);
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables: parsed.tables,
      warnings: parsed.warnings,
    };
  }

  if (format === 'csv' || format === 'tsv') {
    const text = new TextDecoder(textEncoding).decode(bytes);
    const matrix = parseDelimitedText(text, format === 'tsv' ? '\t' : undefined);
    const headers = matrix[0] || [];
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables: [{ name: file.name.replace(/\.[^.]+$/, '') || 'CSV', headers, matrix, rowCount: Math.max(0, matrix.length - 1) }],
      warnings,
    };
  }

  if (format === 'json') {
    const text = new TextDecoder(textEncoding).decode(bytes);
    const tables = parseJsonTables(text);
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables,
      warnings,
    };
  }

  if (format === 'xml') {
    const text = new TextDecoder(textEncoding).decode(bytes);
    const tables = parseXmlTables(text);
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables,
      warnings,
    };
  }

  if (format === 'xlsx' || format === 'xls') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true, raw: false });
    const tables: ParsedMigrationTable[] = workbook.SheetNames.map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      const matrix = (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false }) as any[][])
        .map((row) => row.map((cell) => String(cell ?? '').trim()));
      const headers = matrix[0] || [];
      return {
        name: sheetName,
        headers,
        matrix,
        rowCount: Math.max(0, matrix.length - 1),
      };
    });
    return {
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
      tables,
      warnings,
    };
  }

  throw new Error('فرمت فایل پشتیبانی نمی‌شود. از فایل‌های Excel، CSV، JSON، XML، SQL یا SQLite استفاده کنید.');
};

export const exportTableToUtf8Csv = (table: ParsedMigrationTable, fileName?: string) => {
  const escape = (cell: string) => {
    const str = String(cell ?? '');
    if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const csv = '\uFEFF' + table.matrix.map((row) => row.map(escape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || `${table.name}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
