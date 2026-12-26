import { readStorage, writeStorage } from '../../shared/utils/storage';
import { RunSummary } from './game-state';

const HISTORY_KEY = 'quiz-drive:run-history:v2';
const MAX_STORED_RUNS = 25;

export function getRunHistory(): RunSummary[] {
  const raw = readStorage<unknown[]>(HISTORY_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is RunSummary =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as RunSummary).id === 'string' &&
      typeof (entry as RunSummary).score === 'number'
  );
}

export function getBestScoreForPack(packId: string): number {
  return getRunHistory()
    .filter((run) => run.packId === packId)
    .reduce((best, run) => Math.max(best, run.score), 0);
}

export function saveRunSummary(summary: RunSummary): { isNewBest: boolean } {
  const history = getRunHistory();
  const prevBest = history
    .filter((r) => r.packId === summary.packId)
    .reduce((best, r) => Math.max(best, r.score), 0);

  const next = [summary, ...history].slice(0, MAX_STORED_RUNS);
  writeStorage(HISTORY_KEY, next);
  return { isNewBest: summary.score > 0 && summary.score > prevBest };
}

/**
 * RFC-4180 CSV field escaper with spreadsheet formula-injection neutralization.
 */
export function escapeCsvField(value: string | number | boolean): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildRunCsv(summary: RunSummary): string {
  const headers = [
    'Question #',
    'Category',
    'Question',
    'Chosen Answer',
    'Correct Answer',
    'Result',
    'Response Time (ms)',
    'Points',
  ];

  const rows = summary.answers.map((ans, idx) => [
    idx + 1,
    ans.category,
    ans.questionText,
    ans.options[ans.chosenIndex] ?? '',
    ans.options[ans.correctIndex] ?? '',
    ans.isCorrect ? 'Correct' : 'Missed',
    ans.responseTimeMs,
    ans.pointsEarned,
  ]);

  return [headers, ...rows]
    .map((cols) => cols.map(escapeCsvField).join(','))
    .join('\r\n');
}

export function downloadRunCsv(summary: RunSummary): void {
  const csv = buildRunCsv(summary);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safePack = summary.packId.replace(/[^a-z0-9-_]/gi, '-');
  a.href = url;
  a.download = `quiz-drive-${safePack}-${summary.score}pts.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
