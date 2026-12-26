import { readStorage, writeStorage } from '../../shared/utils/storage';
import { BUILTIN_QUIZ_PACKS } from './questions';
import { Difficulty, QuestionDraft, QuestionType, QuizPack, QuizQuestion, ValidationResult } from './types';

const CUSTOM_QUESTIONS_KEY = 'quiz-drive:custom-questions:v1';
const SELECTED_PACK_KEY = 'quiz-drive:selected-pack:v2';

export const CUSTOM_PACK_ID = 'custom-deck';

export function validateQuestionDraft(draft: QuestionDraft): ValidationResult {
  const errors: string[] = [];
  const text = draft.text.trim();

  if (text.length < 8) {
    errors.push('Question text must be at least 8 characters long.');
  }
  if (text.length > 220) {
    errors.push('Question text must be 220 characters or fewer for readable 3D HUD display.');
  }

  const expectedCount = draft.type === 'true-false' ? 2 : 3;
  if (draft.options.length !== expectedCount) {
    errors.push(`Expected exactly ${expectedCount} options for ${draft.type}.`);
  }

  const cleanedOptions = draft.options.map((opt) => opt.trim());
  if (cleanedOptions.some((opt) => opt.length === 0)) {
    errors.push('All answer options must be non-empty.');
  }
  if (cleanedOptions.some((opt) => opt.length > 42)) {
    errors.push('Each lane answer option must be 42 characters or fewer so it fits cleanly on 3D highway gates.');
  }

  const uniqueLower = new Set(cleanedOptions.map((o) => o.toLowerCase()));
  if (uniqueLower.size !== cleanedOptions.length) {
    errors.push('Answer options must be distinct.');
  }

  if (
    !Number.isInteger(draft.correctIndex) ||
    draft.correctIndex < 0 ||
    draft.correctIndex >= expectedCount
  ) {
    errors.push('Please select a valid correct answer.');
  }

  return { valid: errors.length === 0, errors };
}

function isStoredQuestionValid(item: unknown): item is QuizQuestion {
  if (!item || typeof item !== 'object') return false;
  const q = item as Record<string, unknown>;
  if (typeof q.id !== 'string' || typeof q.text !== 'string') return false;
  if (q.type !== 'true-false' && q.type !== 'multiple-choice') return false;
  if (!Array.isArray(q.options)) return false;
  const expectedLen = q.type === 'true-false' ? 2 : 3;
  if (q.options.length !== expectedLen) return false;
  if (!q.options.every((o) => typeof o === 'string' && o.trim().length > 0)) return false;
  if (typeof q.correctIndex !== 'number' || q.correctIndex < 0 || q.correctIndex >= expectedLen) {
    return false;
  }
  return true;
}

export function getCustomQuestions(): QuizQuestion[] {
  const raw = readStorage<unknown[]>(CUSTOM_QUESTIONS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isStoredQuestionValid).map((q) => ({
    ...q,
    category: q.category || 'Custom',
    difficulty: (['easy', 'medium', 'hard'].includes(q.difficulty) ? q.difficulty : 'medium') as Difficulty,
    explanation: q.explanation || '',
    isCustom: true,
  }));
}

function saveCustomQuestions(list: QuizQuestion[]): void {
  writeStorage(CUSTOM_QUESTIONS_KEY, list);
}

export function addCustomQuestion(draft: QuestionDraft): { question?: QuizQuestion; errors: string[] } {
  const check = validateQuestionDraft(draft);
  if (!check.valid) {
    return { errors: check.errors };
  }

  const trimmedOptions = draft.options.map((o) => o.trim());
  const options = (
    draft.type === 'true-false'
      ? [trimmedOptions[0], trimmedOptions[1]]
      : [trimmedOptions[0], trimmedOptions[1], trimmedOptions[2]]
  ) as [string, string] | [string, string, string];

  const question: QuizQuestion = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text: draft.text.trim(),
    type: draft.type,
    options,
    correctIndex: draft.correctIndex,
    category: draft.category.trim() || 'Custom',
    difficulty: draft.difficulty,
    explanation: draft.explanation.trim(),
    isCustom: true,
  };

  const current = getCustomQuestions();
  saveCustomQuestions([question, ...current]);
  return { question, errors: [] };
}

export function deleteCustomQuestion(id: string): boolean {
  const current = getCustomQuestions();
  const next = current.filter((q) => q.id !== id);
  if (next.length === current.length) return false;
  saveCustomQuestions(next);
  return true;
}

export function clearCustomQuestions(): void {
  saveCustomQuestions([]);
}

export function exportCustomQuestionsJSON(): string {
  return JSON.stringify(getCustomQuestions(), null, 2);
}

export function importCustomQuestionsJSON(jsonText: string): { importedCount: number; errors: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { importedCount: 0, errors: ['Invalid JSON syntax. Please provide a JSON array of questions.'] };
  }

  if (!Array.isArray(parsed)) {
    return { importedCount: 0, errors: ['JSON root must be an array of question objects.'] };
  }

  const validToAdd: QuizQuestion[] = [];
  const errors: string[] = [];

  parsed.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`Item #${idx + 1}: must be an object.`);
      return;
    }
    const obj = entry as Record<string, unknown>;
    const type: QuestionType = obj.type === 'true-false' ? 'true-false' : 'multiple-choice';
    const rawOptions = Array.isArray(obj.options)
      ? obj.options.map((o) => String(o ?? ''))
      : type === 'true-false'
        ? ['FALSE', 'TRUE']
        : [];
    const draft: QuestionDraft = {
      text: String(obj.text ?? ''),
      type,
      options: rawOptions,
      correctIndex: Number(obj.correctIndex ?? -1),
      category: String(obj.category ?? 'Custom'),
      difficulty: (['easy', 'medium', 'hard'].includes(String(obj.difficulty))
        ? String(obj.difficulty)
        : 'medium') as Difficulty,
      explanation: String(obj.explanation ?? ''),
    };

    const res = validateQuestionDraft(draft);
    if (!res.valid) {
      errors.push(`Item #${idx + 1}: ${res.errors[0]}`);
      return;
    }

    const opts = draft.options.map((o) => o.trim());
    validToAdd.push({
      id: `custom-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      text: draft.text.trim(),
      type: draft.type,
      options: (draft.type === 'true-false' ? [opts[0], opts[1]] : [opts[0], opts[1], opts[2]]) as
        | [string, string]
        | [string, string, string],
      correctIndex: draft.correctIndex,
      category: draft.category.trim() || 'Custom',
      difficulty: draft.difficulty,
      explanation: draft.explanation.trim(),
      isCustom: true,
    });
  });

  if (validToAdd.length > 0) {
    const existing = getCustomQuestions();
    saveCustomQuestions([...validToAdd, ...existing]);
  }

  return { importedCount: validToAdd.length, errors };
}

export function getAllQuizPacks(): QuizPack[] {
  const custom = getCustomQuestions();
  const customPack: QuizPack = {
    id: CUSTOM_PACK_ID,
    name: 'Custom Study Deck',
    shortName: 'Custom Deck',
    description:
      custom.length > 0
        ? `Your custom deck (${custom.length} question${custom.length === 1 ? '' : 's'}).`
        : 'Paste notes, build cards, or share a deck link.',
    accentColor: '#ff4d1c',
    icon: 'layers',
    questions: custom,
    isCustomPack: true,
  };

  return [...BUILTIN_QUIZ_PACKS, customPack];
}

export function getQuizPackById(packId: string): QuizPack {
  const packs = getAllQuizPacks();
  const found = packs.find((p) => p.id === packId);
  if (found && found.questions.length > 0) {
    return found;
  }
  return BUILTIN_QUIZ_PACKS[0];
}

export function getSelectedPackId(): string {
  return readStorage<string>(SELECTED_PACK_KEY, BUILTIN_QUIZ_PACKS[0].id);
}

export function setSelectedPackId(packId: string): void {
  writeStorage(SELECTED_PACK_KEY, packId);
}

export interface ImportValidationItem {
  lineNumber: number;
  valid: boolean;
  question?: QuizQuestion;
  rawPreview: string;
  reason?: string;
}

export interface ImportValidationReport {
  format: 'json' | 'csv' | 'tsv' | 'pipe';
  validQuestions: QuizQuestion[];
  items: ImportValidationItem[];
  duplicateCount: number;
  errorCount: number;
}

/**
 * RFC-4180 compliant single-line CSV parser supporting quoted fields with embedded commas.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Resolves flexible answer keys ("1"-"3", "A"-"C", "TRUE"/"FALSE", or exact option text).
 */
function resolveCorrectIndex(token: string, options: string[]): number {
  const clean = token.trim();
  if (!clean) return -1;

  // Numeric 1-based ("1", "2", "3")
  if (/^[1-3]$/.test(clean)) {
    const idx = Number(clean) - 1;
    return idx < options.length ? idx : -1;
  }

  // Letter key ("A", "B", "C")
  const upper = clean.toUpperCase();
  if (upper === 'A' && options.length >= 1) return 0;
  if (upper === 'B' && options.length >= 2) return 1;
  if (upper === 'C' && options.length >= 3) return 2;

  // Exact option text match (case-insensitive, e.g., "TRUE", "FALSE", "201 Created")
  const matchIdx = options.findIndex((o) => o.trim().toLowerCase() === clean.toLowerCase());
  return matchIdx;
}

function sanitizeCardText(value: string): string {
  // Strip ASCII control characters and collapse runs of whitespace
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Auto-detects JSON, CSV, TSV (Sheets/Anki), or Pipe-separated lines and validates every card
 * across 6 rules (schema, prompt length, 3D signboard option length, distinct options,
 * valid answer key, and duplicate guard) without mutating storage yet.
 */
export function validateCardImportText(
  rawText: string,
  existingQuestions: readonly QuizQuestion[] = getCustomQuestions()
): ImportValidationReport {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { format: 'pipe', validQuestions: [], items: [], duplicateCount: 0, errorCount: 0 };
  }

  const seenPrompts = new Set(existingQuestions.map((q) => q.text.trim().toLowerCase()));
  const validQuestions: QuizQuestion[] = [];
  const items: ImportValidationItem[] = [];
  let duplicateCount = 0;
  let errorCount = 0;

  const pushDraft = (lineNumber: number, draft: QuestionDraft | null, rawPreview: string, parseErr?: string) => {
    if (!draft) {
      errorCount += 1;
      items.push({
        lineNumber,
        valid: false,
        rawPreview: rawPreview.slice(0, 72),
        reason: parseErr ?? 'Use "Question | A | B | C | 1-3" or CSV/TSV/JSON.',
      });
      return;
    }

    const cleanDraft: QuestionDraft = {
      ...draft,
      text: sanitizeCardText(draft.text),
      options: draft.options.map(sanitizeCardText),
      category: sanitizeCardText(draft.category || 'Custom') || 'Custom',
      explanation: sanitizeCardText(draft.explanation || ''),
    };

    const check = validateQuestionDraft(cleanDraft);
    if (!check.valid) {
      errorCount += 1;
      items.push({
        lineNumber,
        valid: false,
        rawPreview: cleanDraft.text.slice(0, 72) || rawPreview.slice(0, 72),
        reason: check.errors[0],
      });
      return;
    }

    const promptKey = cleanDraft.text.toLowerCase();
    if (seenPrompts.has(promptKey)) {
      duplicateCount += 1;
      errorCount += 1;
      items.push({
        lineNumber,
        valid: false,
        rawPreview: cleanDraft.text.slice(0, 72),
        reason: 'Duplicate card (already in deck or repeated in this import).',
      });
      return;
    }

    seenPrompts.add(promptKey);
    const opts = cleanDraft.options;
    const question: QuizQuestion = {
      id: `custom-${Date.now()}-${lineNumber}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleanDraft.text,
      type: cleanDraft.type,
      options: (cleanDraft.type === 'true-false' ? [opts[0], opts[1]] : [opts[0], opts[1], opts[2]]) as
        | [string, string]
        | [string, string, string],
      correctIndex: cleanDraft.correctIndex,
      category: cleanDraft.category,
      difficulty: cleanDraft.difficulty,
      explanation: cleanDraft.explanation,
      isCustom: true,
    };

    validQuestions.push(question);
    items.push({
      lineNumber,
      valid: true,
      question,
      rawPreview: question.text.slice(0, 72),
    });
  };

  // 1. JSON array format
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(parsed)) {
        return {
          format: 'json',
          validQuestions: [],
          items: [{ lineNumber: 1, valid: false, rawPreview: 'JSON root', reason: 'JSON root must be an array.' }],
          duplicateCount: 0,
          errorCount: 1,
        };
      }
      parsed.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') {
          pushDraft(idx + 1, null, String(entry), 'Item must be a JSON object.');
          return;
        }
        const obj = entry as Record<string, unknown>;
        const type: QuestionType = obj.type === 'true-false' ? 'true-false' : 'multiple-choice';
        const rawOptions = Array.isArray(obj.options)
          ? obj.options.map((o) => String(o ?? ''))
          : type === 'true-false'
            ? ['FALSE', 'TRUE']
            : [];
        pushDraft(
          idx + 1,
          {
            text: String(obj.text ?? ''),
            type,
            options: rawOptions,
            correctIndex: Number(obj.correctIndex ?? -1),
            category: String(obj.category ?? 'Custom'),
            difficulty: (['easy', 'medium', 'hard'].includes(String(obj.difficulty))
              ? String(obj.difficulty)
              : 'medium') as Difficulty,
            explanation: String(obj.explanation ?? ''),
          },
          String(obj.text ?? `Item #${idx + 1}`)
        );
      });
      return { format: 'json', validQuestions, items, duplicateCount, errorCount };
    } catch {
      return {
        format: 'json',
        validQuestions: [],
        items: [{ lineNumber: 1, valid: false, rawPreview: 'JSON', reason: 'Invalid JSON syntax.' }],
        duplicateCount: 0,
        errorCount: 1,
      };
    }
  }

  // 2. Line-based delimited formats: Pipe (|), TSV (\t), or CSV (,)
  const rawLines = rawText.split(/\r?\n/);
  const nonEmptyLines = rawLines
    .map((line, i) => ({ line: line.trim(), lineNumber: i + 1 }))
    .filter(({ line }) => line.length > 0 && !line.startsWith('#'));

  const sample = nonEmptyLines[0]?.line ?? '';
  const format: 'pipe' | 'tsv' | 'csv' = sample.includes('|')
    ? 'pipe'
    : sample.includes('\t')
      ? 'tsv'
      : 'csv';

  nonEmptyLines.forEach(({ line, lineNumber }, idx) => {
    const parts =
      format === 'pipe'
        ? line.split('|').map((p) => p.trim())
        : format === 'tsv'
          ? line.split('\t').map((p) => p.trim())
          : parseCsvLine(line);

    // Skip standard spreadsheet header row automatically (e.g. "Question,Option1,Option2,...")
    if (
      idx === 0 &&
      parts.length >= 2 &&
      /^(question|prompt|statement)$/i.test(parts[0])
    ) {
      return;
    }

    let draft: QuestionDraft | null = null;
    if (parts.length === 2 || parts.length === 3) {
      const tfToken = parts[1].toUpperCase();
      if (tfToken === 'TRUE' || tfToken === 'FALSE') {
        draft = {
          text: parts[0],
          type: 'true-false',
          options: ['FALSE', 'TRUE'],
          correctIndex: tfToken === 'TRUE' ? 1 : 0,
          category: 'Custom',
          difficulty: 'medium',
          explanation: parts[2] ?? '',
        };
      }
    } else if (parts.length === 4) {
      const options = [parts[1], parts[2]];
      draft = {
        text: parts[0],
        type: 'true-false',
        options,
        correctIndex: resolveCorrectIndex(parts[3], options),
        category: 'Custom',
        difficulty: 'medium',
        explanation: '',
      };
    } else if (parts.length >= 5) {
      const options = [parts[1], parts[2], parts[3]];
      draft = {
        text: parts[0],
        type: 'multiple-choice',
        options,
        correctIndex: resolveCorrectIndex(parts[4], options),
        category: 'Custom',
        difficulty: 'medium',
        explanation: parts[5] ?? '',
      };
    }

    pushDraft(lineNumber, draft, line);
  });

  return { format, validQuestions, items, duplicateCount, errorCount };
}

export function commitValidatedQuestions(questions: readonly QuizQuestion[]): number {
  if (questions.length === 0) return 0;
  const existing = getCustomQuestions();
  saveCustomQuestions([...questions, ...existing]);
  return questions.length;
}

/**
 * Parses quick pipe-separated / CSV / TSV / JSON study notes and saves valid cards.
 */
export function parseBulkQuizText(rawText: string): {
  importedCount: number;
  errors: string[];
} {
  const report = validateCardImportText(rawText);
  if (report.validQuestions.length > 0) {
    commitValidatedQuestions(report.validQuestions);
  }
  const errors = report.items
    .filter((i) => !i.valid)
    .map((i) => `Line ${i.lineNumber}: ${i.reason ?? 'Invalid card.'}`);
  if (report.items.length === 0 && errors.length === 0) {
    errors.push('Paste at least one question line first.');
  }
  return { importedCount: report.validQuestions.length, errors };
}

/**
 * Encodes a custom deck into a compact URL hash (#deck=...) for zero-backend sharing.
 */
export function encodeSharedDeckHash(questions: readonly QuizQuestion[]): string {
  const compact = questions.slice(0, 25).map((q) => ({
    t: q.text,
    y: q.type === 'true-false' ? 0 : 1,
    o: q.options,
    c: q.correctIndex,
    e: q.explanation || undefined,
  }));
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  const base64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#deck=${base64url}`;
}

/**
 * Decodes and validates a shared #deck=... URL hash, importing valid cards if present.
 */
export function importSharedDeckFromHash(hash: string): { importedCount: number } {
  if (!hash.startsWith('#deck=')) return { importedCount: 0 };
  const payload = hash.slice('#deck='.length).trim();
  if (!payload || payload.length > 16000) return { importedCount: 0 };

  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((payload.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (!Array.isArray(parsed)) return { importedCount: 0 };

    const normalized = parsed.map((item) => {
      const rec = item as Record<string, unknown>;
      return {
        text: String(rec.t ?? ''),
        type: rec.y === 0 ? 'true-false' : 'multiple-choice',
        options: Array.isArray(rec.o) ? rec.o : [],
        correctIndex: Number(rec.c ?? -1),
        category: 'Shared',
        difficulty: 'medium',
        explanation: String(rec.e ?? ''),
      };
    });

    const result = importCustomQuestionsJSON(JSON.stringify(normalized));
    return { importedCount: result.importedCount };
  } catch {
    return { importedCount: 0 };
  }
}

/**
 * Fisher-Yates shuffle returning a new array without mutating input.
 */
export function shuffleQuestions<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
