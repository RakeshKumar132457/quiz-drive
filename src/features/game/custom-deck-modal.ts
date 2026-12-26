import {
  addCustomQuestion,
  commitValidatedQuestions,
  CUSTOM_PACK_ID,
  deleteCustomQuestion,
  encodeSharedDeckHash,
  exportCustomQuestionsJSON,
  getCustomQuestions,
  validateCardImportText,
} from '../quiz/quiz-store';
import { Difficulty, QuestionType } from '../quiz/types';
import { DialogHandle, enhanceModalDialog } from '../../shared/ui/dialog-utils';
import { attachAccessibleValidation } from '../../shared/ui/form-validation';
import { iconSvg } from '../../shared/ui/icons';
import { showToast } from '../../shared/ui/toast';

export interface CustomDeckModalCallbacks {
  onDeckChanged: () => void;
  onDriveCustomDeck: (packId: string) => void;
}

const SAMPLE_BULK_NOTES = `Which HTTP status means Created? | 200 OK | 201 Created | 204 No Content | 2 | 201 confirms a new resource was created.
A binary heap supports O(log n) insert and extract-min. | TRUE | Heaps keep min/max at the root in O(1) peek and O(log n) pop.
Which CSS property runs purely on the GPU compositor? | width | transform | margin | 2 | transform and opacity skip layout and paint.`;

export class CustomDeckModal {
  private dialog: HTMLDialogElement;
  private handle: DialogHandle;
  private cleanupValidation: (() => void) | null = null;
  private form!: HTMLFormElement;
  private bulkTextarea!: HTMLTextAreaElement;
  private importPreviewEl!: HTMLElement;
  private importBulkBtn!: HTMLButtonElement;
  private bulkPanel!: HTMLElement;
  private singlePanel!: HTMLElement;
  private listEl!: HTMLElement;
  private countBadgeEl!: HTMLElement;
  private driveBtn!: HTMLButtonElement;
  private shareBtn!: HTMLButtonElement;
  private opt3Row!: HTMLElement;
  private opt1Input!: HTMLInputElement;
  private opt2Input!: HTMLInputElement;
  private opt3Input!: HTMLInputElement;
  private correctSelect!: HTMLSelectElement;
  private typeSelect!: HTMLSelectElement;

  constructor(
    parent: HTMLElement,
    private callbacks: CustomDeckModalCallbacks
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'qd-dialog qd-dialog--wide';
    this.dialog.setAttribute('closedby', 'any');
    this.dialog.setAttribute('aria-labelledby', 'qd-custom-deck-title');
    this.dialog.innerHTML = `
      <div class="qd-dialog__header">
        <div>
          <h2 id="qd-custom-deck-title" class="qd-dialog__title">Deck Builder &amp; Quick Paste</h2>
          <p class="qd-modal-sub">Paste study notes, add single cards, or share a zero-backend quiz link.</p>
        </div>
        <button type="button" class="qd-dialog__close" data-action="close" aria-label="Close deck builder">${iconSvg('x', 16)}</button>
      </div>

      <div class="qd-dialog__body qd-custom-body">
        <div class="qd-tabs" role="tablist">
          <button type="button" class="qd-tab is-active" role="tab" aria-selected="true" data-tab="bulk">
            ${iconSvg('clipboard', 14)} Quick Paste Notes
          </button>
          <button type="button" class="qd-tab" role="tab" aria-selected="false" data-tab="single">
            ${iconSvg('plus', 14)} Add Single Card
          </button>
        </div>

        <!-- Tab 1: Bulk Paste / CSV / TSV / JSON Import with Live Card Verification -->
        <div data-panel="bulk">
          <div class="qd-field">
            <label for="qd-bulk-input">Paste notes, CSV, TSV (Sheets/Anki), or JSON</label>
            <span class="qd-hint">
              3-lane: <code>Question | Opt 1 | Opt 2 | Opt 3 | 1-3</code> &nbsp;·&nbsp; True/False: <code>Statement | TRUE</code> &nbsp;·&nbsp; or upload <code>.csv / .tsv / .json</code>
            </span>
            <textarea
              id="qd-bulk-input"
              class="qd-textarea"
              placeholder="Which HTTP status means Created? | 200 | 201 | 404 | 2&#10;A Stack uses FIFO ordering. | FALSE"
            ></textarea>
          </div>
          <div class="qd-import-preview" data-slot="import-preview" hidden></div>
          <div class="qd-form-actions">
            <button type="button" class="qd-btn qd-btn--emerald" data-action="import-bulk" disabled>
              ${iconSvg('plus', 15)} Add Verified Cards
            </button>
            <button type="button" class="qd-btn qd-btn--sm" data-action="load-sample">
              Load Sample
            </button>
            <label class="qd-btn qd-btn--sm qd-file-btn">
              ${iconSvg('upload', 14)} Import CSV / JSON
              <input type="file" accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/tab-separated-values" data-action="import-file" hidden />
            </label>
            <button type="button" class="qd-btn qd-btn--sm" data-action="export-json">
              ${iconSvg('download', 14)} Export JSON
            </button>
          </div>
        </div>

        <!-- Tab 2: Structured Single Card Form -->
        <div data-panel="single" hidden>
          <form id="qd-custom-form" novalidate>
            <div class="qd-field">
              <label for="qd-q-text">Question Prompt</label>
              <span id="qd-q-text-hint" class="qd-hint">8–220 characters shown on the overhead visor.</span>
              <input
                id="qd-q-text"
                name="text"
                class="qd-input"
                type="text"
                required
                minlength="8"
                maxlength="220"
                placeholder="e.g., Which HTTP status code indicates Created?"
                aria-describedby="qd-q-text-hint"
                data-error="qd-q-text-err"
              />
              <div id="qd-q-text-err" class="qd-error-msg">
                <span role="img" aria-label="Error">Error:</span> Enter a question between 8 and 220 characters.
              </div>
            </div>

            <div class="qd-form-row">
              <div class="qd-field">
                <label for="qd-q-type">Lane Format</label>
                <select id="qd-q-type" name="type" class="qd-select">
                  <option value="multiple-choice">3 Lanes (Multiple Choice)</option>
                  <option value="true-false">2 Lanes (True / False)</option>
                </select>
              </div>
              <div class="qd-field">
                <label for="qd-q-correct">Correct Lane</label>
                <select id="qd-q-correct" name="correctIndex" class="qd-select">
                  <option value="0">Lane 1</option>
                  <option value="1">Lane 2</option>
                  <option value="2">Lane 3</option>
                </select>
              </div>
            </div>

            <div class="qd-form-row qd-form-row--lanes">
              <div class="qd-field">
                <label for="qd-opt-0">Lane 1 Sign</label>
                <span id="qd-opt-0-hint" class="qd-hint">Max 42 chars.</span>
                <input
                  id="qd-opt-0"
                  name="opt0"
                  class="qd-input"
                  type="text"
                  required
                  maxlength="42"
                  placeholder="200 OK"
                  aria-describedby="qd-opt-0-hint"
                  data-error="qd-opt-0-err"
                />
                <div id="qd-opt-0-err" class="qd-error-msg">
                  <span role="img" aria-label="Error">Error:</span> Enter Lane 1 text.
                </div>
              </div>

              <div class="qd-field">
                <label for="qd-opt-1">Lane 2 Sign</label>
                <span id="qd-opt-1-hint" class="qd-hint">Max 42 chars.</span>
                <input
                  id="qd-opt-1"
                  name="opt1"
                  class="qd-input"
                  type="text"
                  required
                  maxlength="42"
                  placeholder="201 Created"
                  aria-describedby="qd-opt-1-hint"
                  data-error="qd-opt-1-err"
                />
                <div id="qd-opt-1-err" class="qd-error-msg">
                  <span role="img" aria-label="Error">Error:</span> Enter Lane 2 text.
                </div>
              </div>

              <div class="qd-field" data-slot="opt-2-wrap">
                <label for="qd-opt-2">Lane 3 Sign</label>
                <span id="qd-opt-2-hint" class="qd-hint">Max 42 chars.</span>
                <input
                  id="qd-opt-2"
                  name="opt2"
                  class="qd-input"
                  type="text"
                  required
                  maxlength="42"
                  placeholder="204 No Content"
                  aria-describedby="qd-opt-2-hint"
                  data-error="qd-opt-2-err"
                />
                <div id="qd-opt-2-err" class="qd-error-msg">
                  <span role="img" aria-label="Error">Error:</span> Enter Lane 3 text.
                </div>
              </div>
            </div>

            <div class="qd-field">
              <label for="qd-q-explanation">Explanation (optional)</label>
              <input
                id="qd-q-explanation"
                name="explanation"
                class="qd-input"
                type="text"
                maxlength="180"
                placeholder="Shown after crossing the gate and in post-run review."
              />
            </div>

            <div class="qd-form-actions">
              <button type="submit" class="qd-btn qd-btn--emerald">${iconSvg('plus', 15)} Add Card</button>
            </div>
          </form>
        </div>

        <div class="qd-saved-section">
          <div class="qd-saved-header">
            <h3>Saved Cards <span class="qd-pill-count" data-slot="count">0</span></h3>
            <button type="button" class="qd-btn qd-btn--sm" data-action="copy-share">
              ${iconSvg('share', 14)} Copy Share Link
            </button>
          </div>
          <div class="qd-saved-list" data-slot="list"></div>
        </div>
      </div>

      <div class="qd-dialog__footer">
        <button type="button" class="qd-btn" data-action="close">Close</button>
        <button type="button" class="qd-btn qd-btn--primary" data-action="drive-custom">
          ${iconSvg('play', 14)} Drive Custom Deck
        </button>
      </div>
    `;

    parent.appendChild(this.dialog);
    this.handle = enhanceModalDialog(this.dialog);

    this.form = this.dialog.querySelector<HTMLFormElement>('#qd-custom-form')!;
    this.bulkTextarea = this.dialog.querySelector<HTMLTextAreaElement>('#qd-bulk-input')!;
    this.importPreviewEl = this.dialog.querySelector<HTMLElement>('[data-slot="import-preview"]')!;
    this.importBulkBtn = this.dialog.querySelector<HTMLButtonElement>('[data-action="import-bulk"]')!;
    this.bulkPanel = this.dialog.querySelector<HTMLElement>('[data-panel="bulk"]')!;
    this.singlePanel = this.dialog.querySelector<HTMLElement>('[data-panel="single"]')!;
    this.listEl = this.dialog.querySelector<HTMLElement>('[data-slot="list"]')!;
    this.countBadgeEl = this.dialog.querySelector<HTMLElement>('[data-slot="count"]')!;
    this.driveBtn = this.dialog.querySelector<HTMLButtonElement>('[data-action="drive-custom"]')!;
    this.shareBtn = this.dialog.querySelector<HTMLButtonElement>('[data-action="copy-share"]')!;
    this.opt3Row = this.dialog.querySelector<HTMLElement>('[data-slot="opt-2-wrap"]')!;
    this.opt1Input = this.dialog.querySelector<HTMLInputElement>('#qd-opt-0')!;
    this.opt2Input = this.dialog.querySelector<HTMLInputElement>('#qd-opt-1')!;
    this.opt3Input = this.dialog.querySelector<HTMLInputElement>('#qd-opt-2')!;
    this.correctSelect = this.dialog.querySelector<HTMLSelectElement>('#qd-q-correct')!;
    this.typeSelect = this.dialog.querySelector<HTMLSelectElement>('#qd-q-type')!;

    this.cleanupValidation = attachAccessibleValidation(this.form);
    this.bindEvents();
    this.refreshList();
  }

  private bindEvents(): void {
    this.dialog.querySelectorAll('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => this.close());
    });

    // Tab switcher
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const tab = tabBtn.dataset.tab;
        this.dialog.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
          const active = b.dataset.tab === tab;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        this.bulkPanel.hidden = tab !== 'bulk';
        this.singlePanel.hidden = tab !== 'single';
      });
    });

    this.bulkTextarea.addEventListener('input', () => this.renderImportPreview());

    this.dialog.querySelector('[data-action="load-sample"]')?.addEventListener('click', () => {
      this.bulkTextarea.value = SAMPLE_BULK_NOTES;
      this.renderImportPreview();
      this.bulkTextarea.focus();
    });

    this.importBulkBtn.addEventListener('click', () => {
      const report = validateCardImportText(this.bulkTextarea.value);
      if (report.validQuestions.length > 0) {
        const added = commitValidatedQuestions(report.validQuestions);
        this.bulkTextarea.value = '';
        this.renderImportPreview();
        this.refreshList();
        this.callbacks.onDeckChanged();
        const extra = report.errorCount > 0 ? ` (${report.errorCount} invalid skipped)` : '';
        showToast(`Verified & added ${added} card(s)${extra}`, 'success');
      } else {
        showToast(report.items[0]?.reason ?? 'No valid cards found to import.', 'warning');
      }
    });

    this.shareBtn.addEventListener('click', async () => {
      const items = getCustomQuestions();
      if (items.length === 0) return;
      const hash = encodeSharedDeckHash(items);
      const url = `${window.location.origin}${window.location.pathname}${hash}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast('Shareable deck link copied to clipboard', 'success');
      } catch {
        window.location.hash = hash;
        showToast('Share URL added to address bar — copy to share', 'info');
      }
    });

    this.typeSelect.addEventListener('change', () => this.syncLaneFormat());

    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.form.checkValidity()) {
        const firstInvalid = this.form.querySelector<HTMLElement>(':invalid');
        firstInvalid?.focus();
        return;
      }

      const fd = new FormData(this.form);
      const type = (
        String(fd.get('type')) === 'true-false' ? 'true-false' : 'multiple-choice'
      ) as QuestionType;
      const options =
        type === 'true-false'
          ? [String(fd.get('opt0') ?? ''), String(fd.get('opt1') ?? '')]
          : [String(fd.get('opt0') ?? ''), String(fd.get('opt1') ?? ''), String(fd.get('opt2') ?? '')];

      const res = addCustomQuestion({
        text: String(fd.get('text') ?? ''),
        type,
        options,
        correctIndex: Number(fd.get('correctIndex') ?? 0),
        category: 'Custom',
        difficulty: 'medium' as Difficulty,
        explanation: String(fd.get('explanation') ?? ''),
      });

      if (res.errors.length > 0) {
        showToast(res.errors[0], 'warning');
        return;
      }

      this.form.reset();
      this.syncLaneFormat();
      this.refreshList();
      this.callbacks.onDeckChanged();
      showToast('Added card to Custom Deck', 'success');
    });

    this.dialog.querySelector('[data-action="export-json"]')?.addEventListener('click', () => {
      const json = exportCustomQuestionsJSON();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'quiz-drive-custom-deck.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Exported Custom Deck JSON', 'info');
    });

    const importInput = this.dialog.querySelector<HTMLInputElement>('[data-action="import-file"]');
    importInput?.addEventListener('change', () => {
      const file = importInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this.bulkTextarea.value = String(reader.result ?? '');
        this.renderImportPreview();
        const report = validateCardImportText(this.bulkTextarea.value);
        if (report.validQuestions.length > 0 && report.errorCount === 0) {
          showToast(`Verified ${report.validQuestions.length} ${report.format.toUpperCase()} card(s) — click Add Verified Cards`, 'success');
        } else if (report.validQuestions.length > 0) {
          showToast(`${report.validQuestions.length} valid, ${report.errorCount} flagged — review preview below`, 'warning');
        } else {
          showToast(report.items[0]?.reason ?? 'No valid cards found in file.', 'danger');
        }
        importInput.value = '';
      };
      reader.readAsText(file);
    });

    this.driveBtn.addEventListener('click', () => {
      if (getCustomQuestions().length === 0) return;
      this.close();
      this.callbacks.onDriveCustomDeck(CUSTOM_PACK_ID);
    });
  }

  private renderImportPreview(): void {
    const raw = this.bulkTextarea.value;
    if (!raw.trim()) {
      this.importPreviewEl.hidden = true;
      this.importPreviewEl.textContent = '';
      this.importBulkBtn.disabled = true;
      this.importBulkBtn.innerHTML = `${iconSvg('plus', 15)} Add Verified Cards`;
      return;
    }

    const report = validateCardImportText(raw);
    this.importBulkBtn.disabled = report.validQuestions.length === 0;
    this.importBulkBtn.innerHTML =
      report.validQuestions.length > 0
        ? `${iconSvg('check', 15)} Add ${report.validQuestions.length} Verified Card${report.validQuestions.length === 1 ? '' : 's'}`
        : `${iconSvg('plus', 15)} Add Verified Cards`;

    this.importPreviewEl.hidden = false;
    this.importPreviewEl.textContent = '';

    const summary = document.createElement('div');
    summary.className = 'qd-preview-summary';
    const formatBadge = document.createElement('span');
    formatBadge.className = 'qd-preview-format';
    formatBadge.textContent = report.format.toUpperCase();
    const counts = document.createElement('span');
    counts.textContent = `${report.validQuestions.length} valid · ${report.errorCount} rejected`;
    summary.append(formatBadge, counts);
    this.importPreviewEl.appendChild(summary);

    const invalidItems = report.items.filter((i) => !i.valid).slice(0, 4);
    for (const item of invalidItems) {
      const errRow = document.createElement('div');
      errRow.className = 'qd-preview-err';
      errRow.textContent = `Line ${item.lineNumber}: ${item.reason ?? 'Invalid card'}`;
      this.importPreviewEl.appendChild(errRow);
    }
  }

  private syncLaneFormat(): void {
    const isTF = this.typeSelect.value === 'true-false';
    this.opt3Row.hidden = isTF;
    this.opt3Input.required = !isTF;
    if (isTF) {
      if (!this.opt1Input.value.trim()) this.opt1Input.value = 'FALSE';
      if (!this.opt2Input.value.trim()) this.opt2Input.value = 'TRUE';
      this.opt3Input.value = '';
    }

    const opt3Choice = this.correctSelect.querySelector<HTMLOptionElement>('option[value="2"]');
    if (opt3Choice) {
      opt3Choice.hidden = isTF;
      opt3Choice.disabled = isTF;
      if (isTF && this.correctSelect.value === '2') {
        this.correctSelect.value = '1';
      }
    }
  }

  private refreshList(): void {
    const items = getCustomQuestions();
    this.countBadgeEl.textContent = String(items.length);
    this.driveBtn.disabled = items.length === 0;
    this.shareBtn.disabled = items.length === 0;

    this.listEl.textContent = '';
    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'qd-empty-note';
      empty.textContent = 'No custom cards yet — paste notes above or click Load Sample to try.';
      this.listEl.appendChild(empty);
      return;
    }

    for (const q of items) {
      const row = document.createElement('div');
      row.className = 'qd-saved-item';

      const meta = document.createElement('div');
      meta.className = 'qd-saved-item__meta';

      const prompt = document.createElement('strong');
      prompt.textContent = q.text;
      meta.appendChild(prompt);

      const opts = document.createElement('div');
      opts.className = 'qd-saved-item__opts';
      q.options.forEach((opt, idx) => {
        const tag = document.createElement('span');
        tag.className = idx === q.correctIndex ? 'qd-opt-chip qd-opt-chip--correct' : 'qd-opt-chip';
        tag.textContent = `${idx + 1}: ${opt}`;
        opts.appendChild(tag);
      });
      meta.appendChild(opts);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'qd-btn qd-btn--danger qd-btn--sm';
      delBtn.setAttribute('aria-label', 'Delete question');
      delBtn.innerHTML = iconSvg('trash', 14);
      delBtn.addEventListener('click', () => {
        deleteCustomQuestion(q.id);
        this.refreshList();
        this.callbacks.onDeckChanged();
      });

      row.append(meta, delBtn);
      this.listEl.appendChild(row);
    }
  }

  public open(): void {
    this.refreshList();
    this.handle.open();
  }

  public close(): void {
    this.handle.close();
  }

  public destroy(): void {
    this.cleanupValidation?.();
    this.handle.destroy();
    this.dialog.remove();
  }
}
