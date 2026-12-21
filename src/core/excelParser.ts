import * as XLSX from 'xlsx';
import { normalizeArabic, toEnglishDigits } from './logic';
import type { EtlImportRow, StudentRecord } from './types';

export interface ParsedWorkbookSheet {
  name: string;
  rows: Array<Record<string, string>>;
}

export interface ParsedWorkbookResult {
  fileName: string;
  sheets: ParsedWorkbookSheet[];
}

export function parseExcelWorkbook(buffer: ArrayBuffer, fileName: string): ParsedWorkbookResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheets: ParsedWorkbookSheet[] = wb.SheetNames.map((sheetName) => {
    const ws = wb.Sheets[sheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    const rows = jsonRows.map((row) => {
      const normalized: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        normalized[k.trim()] = String(v ?? '').trim();
      }
      return normalized;
    });
    return { name: sheetName, rows };
  });
  return { fileName, sheets };
}

function findColumnValue(row: Record<string, string>, aliases: string[]): string {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = normalizeArabic(alias).toLowerCase();
    const match = entries.find(([k]) => normalizeArabic(k).toLowerCase().includes(target));
    if (match) return match[1];
  }
  return '';
}

function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(normalizeArabic(a).split(/\s+/).filter(Boolean));
  const tb = new Set(normalizeArabic(b).split(/\s+/).filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let common = 0;
  for (const tok of ta) {
    if (tb.has(tok)) common++;
  }
  return common / Math.max(ta.size, tb.size);
}

export function mapSheetRowsToEtl(
  rawRows: Array<Record<string, string>>,
  students: StudentRecord[]
): EtlImportRow[] {
  const out: EtlImportRow[] = [];
  rawRows.forEach((row, idx) => {
    const rawName = findColumnValue(row, ['اسم الطالب', 'الاسم الكامل', 'الاسم', 'student', 'name']);
    if (!rawName) return;

    const scoreRaw = findColumnValue(row, ['الدرجة', 'درجة', 'المجموع', 'score', 'grade', 'mark']);
    const absentRaw = findColumnValue(row, ['الغياب', 'غياب', 'ايام الغياب', 'absent', 'absence']);
    const booksRaw = findColumnValue(row, ['الكتب', 'كتب', 'عهدة', 'books', 'book']);

    const normRaw = normalizeArabic(rawName);
    const exactMatch = students.find((s) => normalizeArabic(s.name) === normRaw);
    let matchStatus: EtlImportRow['matchStatus'] = 'missing';
    let matchedStudentId = '';

    if (exactMatch) {
      matchStatus = 'matched';
      matchedStudentId = exactMatch.id;
    } else {
      let bestScore = 0;
      let bestId = '';
      for (const s of students) {
        const sim = tokenSimilarity(rawName, s.name);
        if (sim > bestScore) {
          bestScore = sim;
          bestId = s.id;
        }
      }
      if (bestScore >= 0.5 && bestId) {
        matchStatus = 'fuzzy';
        matchedStudentId = '';
      }
    }

    const score = toEnglishDigits(scoreRaw || '0');
    const absent = toEnglishDigits(absentRaw || '0');
    const books =
      booksRaw === '1' || booksRaw.toLowerCase() === 'true' || booksRaw === 'نعم' || booksRaw === 'مستلم'
        ? 'true'
        : booksRaw === '0' || booksRaw.toLowerCase() === 'false' || booksRaw === 'لا' || booksRaw.includes('لم')
          ? 'لم يسلم'
          : booksRaw || 'true';

    out.push({
      id: idx + 1,
      rawName,
      matchStatus,
      matchedStudentId,
      score,
      absent,
      books,
      missingAction: 'pending',
    });
  });
  return out;
}
