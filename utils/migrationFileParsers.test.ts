import { describe, expect, it } from 'vitest';
import {
  detectMigrationFileFormat,
  parseDelimitedText,
  parseJsonTables,
  parseSqlDumpTables,
  parseSqliteDatabase,
  parseXmlTables,
} from './migrationFileParsers';

/**
 * Constructs a minimal valid single-page SQLite3 database binary containing
 * one table `products(id, name, price)` with two sample rows for parser testing.
 */
function buildSampleSqliteBytes(): Uint8Array {
  const pageSize = 4096;
  const bytes = new Uint8Array(pageSize);
  const view = new DataView(bytes.buffer);
  const enc = new TextEncoder();

  // Header
  bytes.set(enc.encode('SQLite format 3\0'), 0);
  view.setUint16(16, pageSize, false);
  view.setUint8(18, 1);
  view.setUint8(19, 1);
  view.setUint8(20, 0);

  // Page 1 is sqlite_master leaf table B-tree at offset 100
  // We'll put user table `products` on Page 2, so allocate 2 pages.
  const db = new Uint8Array(pageSize * 2);
  db.set(bytes);
  const v = new DataView(db.buffer);

  const encodeRecord = (vals: Array<string | number | null>): Uint8Array => {
    const headerTypes: number[] = [];
    const bodies: Uint8Array[] = [];
    for (const val of vals) {
      if (val === null) {
        headerTypes.push(0);
      } else if (typeof val === 'number') {
        headerTypes.push(4); // int32
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, val, false);
        bodies.push(b);
      } else {
        const strBytes = enc.encode(val);
        headerTypes.push(strBytes.length * 2 + 13);
        bodies.push(strBytes);
      }
    }
    const headerLen = 1 + headerTypes.length;
    const bodyLen = bodies.reduce((s, b) => s + b.length, 0);
    const out = new Uint8Array(headerLen + bodyLen);
    out[0] = headerLen;
    headerTypes.forEach((t, i) => { out[1 + i] = t; });
    let off = headerLen;
    for (const b of bodies) { out.set(b, off); off += b.length; }
    return out;
  };

  // Helper to write a leaf table B-tree page with given records
  const writeLeafPage = (pageNum: number, records: Uint8Array[]) => {
    const pageOff = (pageNum - 1) * pageSize;
    const hdrStart = pageNum === 1 ? 100 : 0;
    v.setUint8(pageOff + hdrStart, 0x0d); // leaf table
    v.setUint16(pageOff + hdrStart + 3, records.length, false);
    let contentEnd = pageSize;
    records.forEach((rec, idx) => {
      const rowId = idx + 1;
      const cellLen = 2 + rec.length; // assuming payload < 128 bytes (single-byte varints)
      contentEnd -= cellLen;
      const absCell = pageOff + contentEnd;
      db[absCell] = rec.length;
      db[absCell + 1] = rowId;
      db.set(rec, absCell + 2);
      v.setUint16(pageOff + hdrStart + 8 + idx * 2, contentEnd, false);
    });
    v.setUint16(pageOff + hdrStart + 5, contentEnd, false);
  };

  // sqlite_master entry: (type, name, tbl_name, rootpage, sql)
  const masterRec = encodeRecord([
    'table',
    'products',
    'products',
    2,
    'CREATE TABLE products (id INT, name TEXT, price INT)',
  ]);
  writeLeafPage(1, [masterRec]);

  // products rows
  const row1 = encodeRecord([1, 'کیف چرم', 450000]);
  const row2 = encodeRecord([2, 'کفش اداری', 980000]);
  writeLeafPage(2, [row1, row2]);

  return db;
}

describe('migrationFileParsers', () => {
  it('detects common spreadsheet, database, and backup formats', () => {
    expect(detectMigrationFileFormat('items.xlsx')).toBe('xlsx');
    expect(detectMigrationFileFormat('customers.csv')).toBe('csv');
    expect(detectMigrationFileFormat('export.json')).toBe('json');
    expect(detectMigrationFileFormat('data.xml')).toBe('xml');
    expect(detectMigrationFileFormat('dump.sql')).toBe('sql');
    expect(detectMigrationFileFormat('mahak.bak')).toBe('bak');
    expect(detectMigrationFileFormat('sepidar.mdf')).toBe('mdf');
    expect(detectMigrationFileFormat('parsian.mdb')).toBe('mdb');
    expect(detectMigrationFileFormat('unknown.bin', buildSampleSqliteBytes())).toBe('sqlite');
  });

  it('parses delimited CSV/TSV with quotes and auto-detected semicolon delimiter', () => {
    const rows = parseDelimitedText('\uFEFFکد;نام;قیمت\r\n"101";"کیف ""چرم""";250000');
    expect(rows).toEqual([
      ['کد', 'نام', 'قیمت'],
      ['101', 'کیف "چرم"', '250000'],
    ]);
  });

  it('parses JSON arrays and multi-table objects', () => {
    const single = parseJsonTables('[{"name":"علی","mobile":"09120000000"}]');
    expect(single[0].headers).toEqual(['name', 'mobile']);
    expect(single[0].rowCount).toBe(1);

    const multi = parseJsonTables('{"customers":[{"name":"سارا"}],"products":[{"code":"P1"}]}');
    expect(multi.map((t) => t.name)).toEqual(['customers', 'products']);
  });

  it('parses XML table rows', () => {
    const tables = parseXmlTables('<Root><Row><Code>P1</Code><Name>کالا</Name></Row><Row><Code>P2</Code><Name>خدمات</Name></Row></Root>');
    expect(tables.length).toBe(1);
    expect(tables[0].headers).toEqual(['Code', 'Name']);
    expect(tables[0].rowCount).toBe(2);
  });

  it('parses T-SQL CREATE TABLE and multi-row INSERT dumps with N unicode strings', () => {
    const sql = `
      CREATE TABLE [dbo].[Items] (
        [Code] NVARCHAR(50),
        [Title] NVARCHAR(100),
        [Price] DECIMAL(18,2)
      );
      GO
      INSERT INTO [dbo].[Items] ([Code], [Title], [Price]) VALUES
      (N'A1', N'کیف دوشی', 500000),
      (N'A2', N'کمربند ''چرم''', NULL);
      GO
    `;
    const result = parseSqlDumpTables(sql);
    expect(result.warnings).toEqual([]);
    expect(result.tables.length).toBe(1);
    expect(result.tables[0].name).toBe('Items');
    expect(result.tables[0].headers).toEqual(['Code', 'Title', 'Price']);
    expect(result.tables[0].matrix[1]).toEqual(['A1', 'کیف دوشی', '500000']);
    expect(result.tables[0].matrix[2]).toEqual(['A2', "کمربند 'چرم'", '']);
  });

  it('parses binary SQLite3 B-tree databases directly in pure TypeScript', () => {
    const result = parseSqliteDatabase(buildSampleSqliteBytes());
    expect(result.warnings).toEqual([]);
    expect(result.tables.length).toBe(1);
    expect(result.tables[0].name).toBe('products');
    expect(result.tables[0].headers).toEqual(['id', 'name', 'price']);
    expect(result.tables[0].rowCount).toBe(2);
    expect(result.tables[0].matrix[1]).toEqual(['1', 'کیف چرم', '450000']);
    expect(result.tables[0].matrix[2]).toEqual(['2', 'کفش اداری', '980000']);
  });
});
