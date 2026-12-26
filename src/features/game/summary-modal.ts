import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { QuizQuestion } from '../quiz/types';
import { DialogHandle, enhanceModalDialog } from '../../shared/ui/dialog-utils';
import { iconSvg } from '../../shared/ui/icons';
import { showToast } from '../../shared/ui/toast';
import { RunSummary } from './game-state';
import { downloadRunCsv } from './run-history';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);

export interface SummaryModalCallbacks {
  onDriveAgain: () => void;
  onRetryMissed: (missedQuestions: QuizQuestion[], sourcePackName: string) => void;
  onReturnLobby: () => void;
}

export class SummaryModal {
  private dialog: HTMLDialogElement;
  private handle: DialogHandle;
  private chart: Chart | null = null;
  private currentSummary: RunSummary | null = null;

  private rankEl!: HTMLElement;
  private headlineEl!: HTMLElement;
  private bestPillEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private accuracyEl!: HTMLElement;
  private streakEl!: HTMLElement;
  private paceEl!: HTMLElement;
  private chartCanvas!: HTMLCanvasElement;
  private reviewListEl!: HTMLElement;
  private retryMissedBtn!: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private callbacks: SummaryModalCallbacks
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'qd-dialog qd-dialog--wide';
    this.dialog.setAttribute('closedby', 'any');
    this.dialog.setAttribute('aria-labelledby', 'qd-summary-title');
    this.dialog.innerHTML = `
      <div class="qd-dialog__header">
        <div class="qd-summary-head">
          <div class="qd-rank-crest" data-slot="rank">A</div>
          <div>
            <div class="qd-summary-title-row">
              <h2 id="qd-summary-title" class="qd-dialog__title" data-slot="headline">Session Complete</h2>
              <span class="qd-best-badge" data-slot="best-pill" hidden>NEW BEST</span>
            </div>
            <p class="qd-modal-sub" data-slot="sub"></p>
          </div>
        </div>
        <button type="button" class="qd-dialog__close" data-action="lobby" aria-label="Close summary">${iconSvg('x', 16)}</button>
      </div>

      <div class="qd-dialog__body qd-summary-body">
        <div class="qd-summary-kpis">
          <div class="qd-kpi">
            <span class="qd-kpi__label">SCORE</span>
            <strong class="qd-kpi__val" data-slot="score">0</strong>
          </div>
          <div class="qd-kpi">
            <span class="qd-kpi__label">ACCURACY</span>
            <strong class="qd-kpi__val" data-slot="accuracy">0%</strong>
          </div>
          <div class="qd-kpi">
            <span class="qd-kpi__label">BEST STREAK</span>
            <strong class="qd-kpi__val" data-slot="streak">0x</strong>
          </div>
          <div class="qd-kpi">
            <span class="qd-kpi__label">AVG PACE</span>
            <strong class="qd-kpi__val" data-slot="pace">0.0s</strong>
          </div>
        </div>

        <section class="qd-chart-card" aria-label="Response speed per question">
          <div class="qd-chart-card__head">
            <span>Response Speed per Gate</span>
            <span class="qd-chart-legend">
              <i class="qd-dot qd-dot--ok"></i> Correct
              <i class="qd-dot qd-dot--miss"></i> Missed
            </span>
          </div>
          <div class="qd-chart-wrap">
            <canvas data-slot="chart"></canvas>
          </div>
        </section>

        <section class="qd-review-section" aria-label="Answer review">
          <h3 class="qd-review-title">Answer Review</h3>
          <div class="qd-review-list" data-slot="review-list"></div>
        </section>
      </div>

      <div class="qd-dialog__footer">
        <button type="button" class="qd-btn qd-btn--sm" data-action="export-csv">
          ${iconSvg('download', 14)} Export CSV
        </button>
        <button type="button" class="qd-btn" data-action="lobby">Menu</button>
        <button type="button" class="qd-btn qd-btn--emerald" data-action="retry-missed" hidden>
          ${iconSvg('rotate-ccw', 14)} <span data-slot="retry-label">Retry Missed</span>
        </button>
        <button type="button" class="qd-btn qd-btn--primary" data-action="drive-again">
          ${iconSvg('play', 14)} Drive Again
        </button>
      </div>
    `;

    parent.appendChild(this.dialog);
    this.handle = enhanceModalDialog(this.dialog, (returnValue) => {
      this.destroyChart();
      if (returnValue === 'drive-again') {
        this.callbacks.onDriveAgain();
      } else if (returnValue === 'retry-missed' && this.currentSummary) {
        const missed = this.currentSummary.answers
          .filter((a) => !a.isCorrect && a.question)
          .map((a) => a.question);
        if (missed.length > 0) {
          this.callbacks.onRetryMissed(missed, this.currentSummary.packName);
          return;
        }
        this.callbacks.onDriveAgain();
      } else {
        this.callbacks.onReturnLobby();
      }
    });

    this.rankEl = this.dialog.querySelector<HTMLElement>('[data-slot="rank"]')!;
    this.headlineEl = this.dialog.querySelector<HTMLElement>('[data-slot="headline"]')!;
    this.bestPillEl = this.dialog.querySelector<HTMLElement>('[data-slot="best-pill"]')!;
    this.scoreEl = this.dialog.querySelector<HTMLElement>('[data-slot="score"]')!;
    this.accuracyEl = this.dialog.querySelector<HTMLElement>('[data-slot="accuracy"]')!;
    this.streakEl = this.dialog.querySelector<HTMLElement>('[data-slot="streak"]')!;
    this.paceEl = this.dialog.querySelector<HTMLElement>('[data-slot="pace"]')!;
    this.chartCanvas = this.dialog.querySelector<HTMLCanvasElement>('[data-slot="chart"]')!;
    this.reviewListEl = this.dialog.querySelector<HTMLElement>('[data-slot="review-list"]')!;
    this.retryMissedBtn = this.dialog.querySelector<HTMLButtonElement>('[data-action="retry-missed"]')!;

    this.dialog.querySelector('[data-action="drive-again"]')?.addEventListener('click', () => {
      this.handle.close('drive-again');
    });

    this.retryMissedBtn.addEventListener('click', () => {
      this.handle.close('retry-missed');
    });

    this.dialog.querySelectorAll('[data-action="lobby"]').forEach((el) => {
      el.addEventListener('click', () => this.handle.close('lobby'));
    });

    this.dialog.querySelector('[data-action="export-csv"]')?.addEventListener('click', () => {
      if (!this.currentSummary) return;
      downloadRunCsv(this.currentSummary);
      showToast('Downloaded run report CSV', 'success');
    });
  }

  public show(summary: RunSummary, isNewBest: boolean): void {
    this.currentSummary = summary;

    this.rankEl.textContent = summary.rank;
    this.rankEl.dataset.rank = summary.rank;
    this.headlineEl.textContent =
      summary.finishReason === 'completed' ? 'Session Complete' : 'Out of Lives';

    const sub = this.dialog.querySelector<HTMLElement>('[data-slot="sub"]');
    if (sub) {
      sub.textContent = `${summary.packName} · ${summary.correctCount} of ${summary.answers.length} correct`;
    }

    this.bestPillEl.hidden = !isNewBest;
    this.scoreEl.textContent = summary.score.toLocaleString();
    this.accuracyEl.textContent = `${summary.accuracy}%`;
    this.streakEl.textContent = `${summary.bestStreak}x`;
    this.paceEl.textContent = `${(summary.avgResponseTimeMs / 1000).toFixed(1)}s`;

    const missedCount = summary.answers.filter((a) => !a.isCorrect && a.question).length;
    this.retryMissedBtn.hidden = missedCount === 0;
    const retryLabel = this.retryMissedBtn.querySelector('[data-slot="retry-label"]');
    if (retryLabel) {
      retryLabel.textContent = `Retry ${missedCount} Missed`;
    }

    this.renderReview(summary);
    this.handle.open();
    this.renderChart(summary);
  }

  private renderReview(summary: RunSummary): void {
    this.reviewListEl.textContent = '';
    for (const [idx, entry] of summary.answers.entries()) {
      const card = document.createElement('article');
      card.className = `qd-review-item ${entry.isCorrect ? 'qd-review-item--ok' : 'qd-review-item--miss'}`;

      const top = document.createElement('div');
      top.className = 'qd-review-item__top';
      const badge = document.createElement('span');
      badge.className = 'qd-review-badge';
      badge.textContent = entry.isCorrect ? `Q${idx + 1} OK` : `Q${idx + 1} MISS`;
      const prompt = document.createElement('span');
      prompt.className = 'qd-review-q';
      prompt.textContent = entry.questionText;
      top.append(badge, prompt);

      const ansLine = document.createElement('div');
      ansLine.className = 'qd-review-ans';
      const chosen = entry.options[entry.chosenIndex] ?? '—';
      const correct = entry.options[entry.correctIndex] ?? '—';
      ansLine.textContent = entry.isCorrect
        ? `Your lane: ${chosen} (+${entry.pointsEarned} pts)`
        : `You chose: ${chosen} · Correct: ${correct}`;

      card.append(top, ansLine);

      if (entry.explanation) {
        const exp = document.createElement('p');
        exp.className = 'qd-review-exp';
        exp.textContent = entry.explanation;
        card.appendChild(exp);
      }

      this.reviewListEl.appendChild(card);
    }
  }

  private renderChart(summary: RunSummary): void {
    this.destroyChart();
    const ctx = this.chartCanvas.getContext('2d');
    if (!ctx || summary.answers.length === 0) return;

    const labels = summary.answers.map((_, i) => `Q${i + 1}`);
    const dataSec = summary.answers.map((a) => Number((a.responseTimeMs / 1000).toFixed(2)));
    const colors = summary.answers.map((a) => (a.isCorrect ? '#10b981' : '#f43f5e'));

    this.chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Seconds',
            data: dataSec,
            backgroundColor: colors,
            borderRadius: 6,
            maxBarThickness: 30,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => {
                const entry = summary.answers[item.dataIndex];
                const status = entry?.isCorrect ? 'Correct' : 'Missed';
                return `${item.formattedValue}s (${status})`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#cbd5e1', font: { size: 11 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(255, 255, 255, 0.08)' },
            ticks: {
              color: '#8b95a7',
              font: { size: 11 },
              callback: (v) => `${v}s`,
            },
          },
        },
      },
    });
  }

  private destroyChart(): void {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  public destroy(): void {
    this.destroyChart();
    this.handle.destroy();
    this.dialog.remove();
  }
}
