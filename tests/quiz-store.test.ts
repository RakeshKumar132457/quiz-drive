import { beforeEach, describe, expect, it } from 'vitest';
import {
  addCustomQuestion,
  BUILTIN_QUIZ_PACKS,
  clearCustomQuestions,
  CUSTOM_PACK_ID,
  deleteCustomQuestion,
  encodeSharedDeckHash,
  exportCustomQuestionsJSON,
  getAllQuizPacks,
  getCustomQuestions,
  getQuizPackById,
  getRoadSignSvg,
  importCustomQuestionsJSON,
  importSharedDeckFromHash,
  parseBulkQuizText,
  validateCardImportText,
  validateQuestionDraft,
} from '../src/features/quiz';

describe('Quiz packs & Custom Studio store', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('verifies every built-in question has valid schema and unique IDs', () => {
    const seenIds = new Set<string>();
    expect(BUILTIN_QUIZ_PACKS.length).toBeGreaterThanOrEqual(5);

    for (const pack of BUILTIN_QUIZ_PACKS) {
      expect(pack.questions.length).toBeGreaterThanOrEqual(8);
      for (const q of pack.questions) {
        expect(seenIds.has(q.id)).toBe(false);
        seenIds.add(q.id);

        const expectedOpts = q.type === 'true-false' ? 2 : 3;
        expect(q.options.length).toBe(expectedOpts);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThan(expectedOpts);
        expect(q.text.trim().length).toBeGreaterThanOrEqual(8);
        expect(q.explanation.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('rejects invalid drafts across all boundary conditions', () => {
    // Too short prompt
    expect(
      validateQuestionDraft({
        text: 'Short?',
        type: 'true-false',
        options: ['FALSE', 'TRUE'],
        correctIndex: 1,
        category: 'Test',
        difficulty: 'easy',
        explanation: '',
      }).valid
    ).toBe(false);

    // Duplicate options (case-insensitive)
    expect(
      validateQuestionDraft({
        text: 'Which lane matches the duplicate test case?',
        type: 'multiple-choice',
        options: ['React', 'react', 'Vue'],
        correctIndex: 0,
        category: 'Test',
        difficulty: 'medium',
        explanation: '',
      }).valid
    ).toBe(false);

    // Out-of-bounds correctIndex
    expect(
      validateQuestionDraft({
        text: 'Valid question text for index check?',
        type: 'true-false',
        options: ['FALSE', 'TRUE'],
        correctIndex: 2,
        category: 'Test',
        difficulty: 'easy',
        explanation: '',
      }).valid
    ).toBe(false);

    // Overlong option (>42 chars)
    expect(
      validateQuestionDraft({
        text: 'Valid question text for long option check?',
        type: 'multiple-choice',
        options: ['A'.repeat(45), 'Short B', 'Short C'],
        correctIndex: 1,
        category: 'Test',
        difficulty: 'hard',
        explanation: '',
      }).valid
    ).toBe(false);
  });

  it('adds, lists, deletes, and falls back safely when custom pack is empty', () => {
    // Empty custom pack falls back to default built-in pack
    const fallback = getQuizPackById(CUSTOM_PACK_ID);
    expect(fallback.id).toBe(BUILTIN_QUIZ_PACKS[0].id);

    const added = addCustomQuestion({
      text: 'Which WebGL library powers Quiz Drive 3D graphics?',
      type: 'multiple-choice',
      options: ['Three.js', 'Leaflet', 'D3.js'],
      correctIndex: 0,
      category: 'Graphics',
      difficulty: 'easy',
      explanation: 'Three.js handles our 3D scene and bloom.',
    });

    expect(added.errors).toEqual([]);
    expect(added.question).toBeDefined();
    expect(getCustomQuestions().length).toBe(1);

    const customPack = getQuizPackById(CUSTOM_PACK_ID);
    expect(customPack.id).toBe(CUSTOM_PACK_ID);
    expect(customPack.questions.length).toBe(1);

    expect(deleteCustomQuestion(added.question!.id)).toBe(true);
    expect(deleteCustomQuestion('non-existent')).toBe(false);
    expect(getCustomQuestions().length).toBe(0);
  });

  it('exports and imports JSON safely, handling malformed and partial payloads', () => {
    expect(importCustomQuestionsJSON('not valid json').importedCount).toBe(0);
    expect(importCustomQuestionsJSON('{"not": "an array"}').importedCount).toBe(0);

    const mixedJson = JSON.stringify([
      {
        text: 'Does CSS overscroll-behavior contain modal backdrop scrolling?',
        type: 'true-false',
        options: ['FALSE', 'TRUE'],
        correctIndex: 1,
        category: 'CSS',
        difficulty: 'medium',
        explanation: 'Yes, paired with overflow: hidden on ::backdrop.',
      },
      {
        text: 'Bad',
        type: 'true-false',
        options: ['FALSE', 'TRUE'],
        correctIndex: 1,
      },
    ]);

    const res = importCustomQuestionsJSON(mixedJson);
    expect(res.importedCount).toBe(1);
    expect(res.errors.length).toBe(1);

    const exported = exportCustomQuestionsJSON();
    clearCustomQuestions();
    expect(getCustomQuestions().length).toBe(0);

    const reimported = importCustomQuestionsJSON(exported);
    expect(reimported.importedCount).toBe(1);
    expect(getAllQuizPacks().find((p) => p.id === CUSTOM_PACK_ID)?.questions.length).toBe(1);
  });

  it('parses bulk pasted notes, round-trips #deck= share hashes, and provides SVG signs for Road Rules', () => {
    const bulk = `
      # Comment line ignored
      Which status code means Created? | 200 OK | 201 Created | 204 No Content | 2 | 201 means created.
      A Stack follows LIFO ordering. | TRUE | Last in, first out.
      Bad line
    `;
    const parsed = parseBulkQuizText(bulk);
    expect(parsed.importedCount).toBe(2);
    expect(parsed.errors.length).toBe(1);

    const hash = encodeSharedDeckHash(getCustomQuestions());
    expect(hash.startsWith('#deck=')).toBe(true);
    clearCustomQuestions();

    const loaded = importSharedDeckFromHash(hash);
    expect(loaded.importedCount).toBe(2);

    const roadPack = BUILTIN_QUIZ_PACKS[0];
    expect(roadPack.id).toBe('road-rules');
    for (const q of roadPack.questions) {
      expect(getRoadSignSvg(q.signId)).toContain('<svg');
    }
  });

  it('verifies CSV (quoted commas + headers + letter keys), TSV, and flags duplicate/invalid cards', () => {
    const csv = [
      'Question,Option1,Option2,Option3,Answer,Explanation',
      '"In JS, what does [1, 2].length return?",1,2,3,B,"Array has 2 items"',
      '"In JS, what does [1, 2].length return?",1,2,3,B,"Duplicate should be rejected"',
      '"Short?",A,B,C,1,"Short prompt rejected"',
    ].join('\n');

    const csvReport = validateCardImportText(csv, []);
    expect(csvReport.format).toBe('csv');
    expect(csvReport.validQuestions.length).toBe(1);
    expect(csvReport.validQuestions[0].correctIndex).toBe(1);
    expect(csvReport.duplicateCount).toBe(1);
    expect(csvReport.errorCount).toBe(2);

    const tsv = 'Which protocol uses port 443 by default?\tHTTP\tHTTPS\tSSH\tHTTPS';
    const tsvReport = validateCardImportText(tsv, []);
    expect(tsvReport.format).toBe('tsv');
    expect(tsvReport.validQuestions.length).toBe(1);
    expect(tsvReport.validQuestions[0].correctIndex).toBe(1);
  });
});
