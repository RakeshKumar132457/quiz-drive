import {
  CUSTOM_PACK_ID,
  getAllQuizPacks,
  getQuizPackById,
  getSelectedPackId,
  importSharedDeckFromHash,
  setSelectedPackId,
} from '../quiz/quiz-store';
import { getRoadSignSvg } from '../quiz/road-signs';
import { QuizPack, QuizQuestion } from '../quiz/types';
import { DialogHandle, enhanceModalDialog } from '../../shared/ui/dialog-utils';
import { iconSvg } from '../../shared/ui/icons';
import { showToast } from '../../shared/ui/toast';
import { readStorage, writeStorage } from '../../shared/utils/storage';
import { CustomDeckModal } from './custom-deck-modal';
import { GameEngine } from './game-engine';
import {
  AnswerFeedbackEvent,
  CameraViewMode,
  DrivePace,
  GameSnapshot,
  GameState,
  RunSummary,
} from './game-state';
import { getBestScoreForPack, saveRunSummary } from './run-history';
import { SummaryModal } from './summary-modal';
import {
  getSelectedThemeId,
  getThemeById,
  HIGHWAY_THEMES,
  HighwayTheme,
  HighwayThemeId,
  setSelectedThemeId,
} from './themes';
import { AudioEngine } from './three/audio-engine';
import { FallbackCanvasRenderer } from './three/fallback-renderer';
import { QuizDriveRenderer } from './three/renderer-types';
import { SceneRenderer } from './three/scene-renderer';
import {
  getSelectedVehicleId,
  getVehicleById,
  setSelectedVehicleId,
  VEHICLES,
  VehicleSpec,
} from './vehicles';
import './styles.css';

const CAMERA_STORAGE_KEY = 'quiz-drive:camera-preset:v2';
const PACE_STORAGE_KEY = 'quiz-drive:drive-pace:v1';

const CAMERA_ORDER: CameraViewMode[] = ['orbit', 'chase', 'hood'];
const CAMERA_LABELS: Record<CameraViewMode, string> = {
  orbit: 'Orbit 3/4',
  chase: 'Chase',
  hood: 'Hood View',
};

function getSavedCameraMode(): CameraViewMode {
  const saved = readStorage<string>(CAMERA_STORAGE_KEY, 'orbit');
  return saved === 'chase' || saved === 'hood' ? saved : 'orbit';
}

function getSavedPace(): DrivePace {
  const saved = readStorage<string>(PACE_STORAGE_KEY, 'normal');
  return saved === 'relaxed' || saved === 'turbo' ? saved : 'normal';
}

export class Game {
  private root: HTMLElement;
  private stageEl!: HTMLElement;
  private canvasMount!: HTMLElement;

  // Top Minimal HUD
  private topHudEl!: HTMLElement;
  private pauseBtn!: HTMLButtonElement;
  private cameraBtn!: HTMLButtonElement;
  private themeBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private hudProgressEl!: HTMLElement;
  private hudScoreEl!: HTMLElement;
  private hudStreakEl!: HTMLElement;
  private hudLivesEl!: HTMLElement;

  // Question visor & feedback banner
  private visorEl!: HTMLElement;
  private visorSignEl!: HTMLElement;
  private visorCatEl!: HTMLElement;
  private visorQuestionEl!: HTMLElement;
  private visorProgressFill!: HTMLElement;
  private visorLanesEl!: HTMLElement;
  private feedbackBannerEl!: HTMLElement;

  // Bottom Driving Dock
  private driveDockEl!: HTMLElement;
  private dockSpeedValEl!: HTMLElement;
  private speedPodEl!: HTMLElement;
  private gasBtn!: HTMLButtonElement;

  // Minimal Left Lobby Sidebar + Bottom-Right Showcase Controls
  private lobbyEl!: HTMLElement;
  private deckListEl!: HTMLElement;
  private paceRowEl!: HTMLElement;
  private lobbyThemeRowEl!: HTMLElement;
  private vehicleGridEl!: HTMLElement;
  private startBtn!: HTMLButtonElement;

  // Dialogs
  private pauseDialog!: HTMLDialogElement;
  private pauseHandle!: DialogHandle;
  private customDeckModal!: CustomDeckModal;
  private summaryModal!: SummaryModal;

  // Engines & State
  private engine: GameEngine;
  private audio: AudioEngine;
  private renderer: QuizDriveRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private lastFrameTs = 0;

  private selectedPackId: string;
  private selectedVehicleId: string;
  private selectedThemeId: HighwayThemeId;
  private cameraMode: CameraViewMode;
  private pace: DrivePace;
  private gasKeyDown = false;
  private gasPointerDown = false;

  private lastRenderedWaveId = -1;
  private lastHighlightedLane = -1;
  private feedbackTimer: number | null = null;
  private disposed = false;

  constructor(private container: HTMLElement) {
    // Auto-import shared quiz deck if opened via #deck=... URL hash
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#deck=')) {
      const imported = importSharedDeckFromHash(window.location.hash);
      if (imported.importedCount > 0) {
        setSelectedPackId(CUSTOM_PACK_ID);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        window.setTimeout(() => {
          showToast(`Loaded shared deck (${imported.importedCount} questions)`, 'success');
        }, 250);
      }
    }

    this.selectedPackId = getSelectedPackId();
    this.selectedVehicleId = getSelectedVehicleId();
    this.selectedThemeId = getSelectedThemeId();
    this.cameraMode = getSavedCameraMode();
    this.pace = getSavedPace();

    this.audio = new AudioEngine();
    this.engine = new GameEngine({
      onStateChange: (state) => this.handleStateChange(state),
      onLaneShift: () => this.audio.playLaneShift(),
      onAnswerResolved: (event, carX) => this.handleAnswerResolved(event, carX),
      onRunFinished: (summary) => this.handleRunFinished(summary),
    });

    this.root = document.createElement('div');
    this.root.className = 'qd-stage';
    this.container.appendChild(this.root);

    this.buildDOM();
    this.initRenderer();
    this.bindInputs();
    this.refreshLobbyUI();
    this.syncCameraAndThemeButtons();
    this.startLoop();
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div class="qd-canvas-mount" data-slot="canvas-mount"></div>

      <!-- Minimal Top Driving HUD (Pause first on top-left, zero clutter) -->
      <header class="qd-topbar" data-slot="topbar" hidden>
        <div class="qd-pill-cluster">
          <button
            type="button"
            class="qd-icon-pill qd-icon-pill--pause"
            data-action="pause"
            aria-label="Pause session"
            title="Pause (P or Esc)"
          >${iconSvg('pause', 14)} <span>Pause</span></button>
          <button
            type="button"
            class="qd-icon-pill"
            data-action="cycle-camera"
            aria-label="Switch camera view"
            title="Switch camera preset (C) · Drag canvas to orbit"
          >${iconSvg('orbit', 14)} <span>Orbit 3/4</span></button>
          <button
            type="button"
            class="qd-icon-pill"
            data-action="cycle-theme"
            aria-label="Switch environment theme"
            title="Switch theme (T)"
          >${iconSvg('sun', 14)} <span>Sunset</span></button>
          <button
            type="button"
            class="qd-icon-pill qd-icon-pill--square"
            data-action="toggle-mute"
            aria-label="Toggle audio"
            title="Toggle sound (M)"
          >${iconSvg('volume-on', 15)}</button>
        </div>

        <div class="qd-pill-cluster">
          <span class="qd-telemetry-chip" data-slot="hud-progress">Q 01/10</span>
          <span class="qd-telemetry-chip qd-telemetry-chip--score" data-slot="hud-score">0 PTS</span>
          <span class="qd-telemetry-chip qd-telemetry-chip--streak" data-slot="hud-streak" hidden></span>
          <div class="qd-lives" data-slot="hud-lives" aria-label="Lives remaining"></div>
        </div>
      </header>

      <!-- Clean Frosted-Glass Question Card with Real Vector Road Sign Slot -->
      <section class="qd-visor" data-slot="visor" aria-live="polite" hidden>
        <div class="qd-visor__body">
          <div class="qd-visor__sign" data-slot="visor-sign" hidden></div>
          <div class="qd-visor__text">
            <span class="qd-visor__cat" data-slot="visor-cat">ROAD SIGNS</span>
            <h2 class="qd-visor__prompt" data-slot="visor-prompt"></h2>
          </div>
        </div>
        <div class="qd-visor__lanes" data-slot="visor-lanes" role="group" aria-label="Select answer lane"></div>
        <div class="qd-visor__bar" aria-hidden="true">
          <div class="qd-visor__bar-fill" data-slot="visor-fill"></div>
        </div>
      </section>

      <!-- Concise Post-Gate Explanation Banner -->
      <div class="qd-feedback-banner" data-slot="feedback-banner" role="status" aria-live="polite" hidden></div>

      <!-- Minimal Bottom Driving Dock (Speedometer Left + Hold Gas Pedal Right) -->
      <div class="qd-drive-dock" data-slot="drive-dock" hidden>
        <div class="qd-speed-pod" data-slot="speed-pod">
          <div class="qd-speed-readout">
            <strong data-slot="dock-speed">120</strong>
            <span>KM/H</span>
          </div>
          <div class="qd-steer-pad">
            <button type="button" class="qd-steer-btn" data-action="steer-left" aria-label="Steer left">${iconSvg('chevron-left', 16)}</button>
            <button type="button" class="qd-steer-btn" data-action="steer-right" aria-label="Steer right">${iconSvg('chevron-right', 16)}</button>
          </div>
        </div>

        <button
          type="button"
          class="qd-gas-btn"
          data-action="gas"
          aria-label="Hold gas to speed up"
          title="Hold W, Up Arrow, or Space to boost through the gate (+20 bonus)"
        >
          ${iconSvg('zap', 16)}
          <span class="qd-gas-btn__copy">
            <strong>Hold Gas</strong>
            <small>W / ↑ / Space · +20 bonus</small>
          </span>
        </button>
      </div>

      <!-- Uncluttered Split Lobby: Slim Left Glass Dock + 70% Open 360° Orbit Stage -->
      <div class="qd-lobby" data-slot="lobby">
        <aside class="qd-sidebar">
          <div class="qd-sidebar__head">
            <div>
              <h1 class="qd-wordmark">QUIZ <span>DRIVE</span></h1>
              <p class="qd-tagline">Visual road-sign &amp; rapid-recall simulator</p>
            </div>
            <button
              type="button"
              class="qd-icon-pill qd-icon-pill--square"
              data-action="lobby-mute"
              aria-label="Toggle audio"
              title="Toggle sound (M)"
            >${iconSvg('volume-on', 15)}</button>
          </div>

          <div class="qd-sidebar__section">
            <span class="qd-micro-label">STUDY DECKS</span>
            <div class="qd-deck-list" data-slot="deck-list" role="radiogroup" aria-label="Choose study deck"></div>
          </div>

          <div class="qd-sidebar__section">
            <span class="qd-micro-label">DRIVING PACE</span>
            <div class="qd-segmented" data-slot="pace-row" role="radiogroup" aria-label="Select cruise speed"></div>
          </div>

          <div class="qd-sidebar__footer">
            <button type="button" class="qd-btn qd-btn--full" data-action="open-custom">
              ${iconSvg('clipboard', 15)} Paste Notes / Deck Builder
            </button>
            <button type="button" class="qd-btn qd-btn--primary qd-btn--full qd-btn--lg" data-action="start">
              ${iconSvg('play', 15)} Start Drive
            </button>
          </div>
        </aside>

        <!-- Minimal Bottom-Right Showcase Controls (Orbit hint, Paint dots, Theme) -->
        <div class="qd-showcase-bar">
          <span class="qd-orbit-hint">${iconSvg('orbit', 14)} Drag to rotate · Scroll to zoom</span>
          <div class="qd-showcase-divider" aria-hidden="true"></div>
          <div class="qd-paint-dots" data-slot="vehicle-grid" role="radiogroup" aria-label="Ferrari paint finish"></div>
          <div class="qd-showcase-divider" aria-hidden="true"></div>
          <div class="qd-theme-icons" data-slot="lobby-theme-row" role="radiogroup" aria-label="Highway atmosphere"></div>
        </div>
      </div>

      <!-- Native Pause Modal Dialog -->
      <dialog class="qd-dialog qd-pause-dialog" data-slot="pause-dialog" closedby="any" aria-labelledby="qd-pause-title">
        <div class="qd-dialog__header">
          <h2 id="qd-pause-title" class="qd-dialog__title">Session Paused</h2>
          <button type="button" class="qd-dialog__close" data-action="resume" aria-label="Resume drive">${iconSvg('x', 16)}</button>
        </div>
        <div class="qd-dialog__body">
          <p class="qd-pause-copy">Your score, streak, and upcoming gate are held right where you left them.</p>
          <div class="qd-pause-actions">
            <button type="button" class="qd-btn qd-btn--primary" data-action="resume">${iconSvg('play', 14)} Resume Drive</button>
            <button type="button" class="qd-btn" data-action="restart">${iconSvg('rotate-ccw', 14)} Restart Deck</button>
            <button type="button" class="qd-btn qd-btn--danger" data-action="quit-lobby">Exit to Menu</button>
          </div>
        </div>
      </dialog>
    `;

    this.stageEl = this.root;
    this.canvasMount = this.root.querySelector<HTMLElement>('[data-slot="canvas-mount"]')!;
    this.topHudEl = this.root.querySelector<HTMLElement>('[data-slot="topbar"]')!;
    this.pauseBtn = this.root.querySelector<HTMLButtonElement>('[data-action="pause"]')!;
    this.cameraBtn = this.root.querySelector<HTMLButtonElement>('[data-action="cycle-camera"]')!;
    this.themeBtn = this.root.querySelector<HTMLButtonElement>('[data-action="cycle-theme"]')!;
    this.muteBtn = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-mute"]')!;
    this.hudProgressEl = this.root.querySelector<HTMLElement>('[data-slot="hud-progress"]')!;
    this.hudScoreEl = this.root.querySelector<HTMLElement>('[data-slot="hud-score"]')!;
    this.hudStreakEl = this.root.querySelector<HTMLElement>('[data-slot="hud-streak"]')!;
    this.hudLivesEl = this.root.querySelector<HTMLElement>('[data-slot="hud-lives"]')!;

    this.visorEl = this.root.querySelector<HTMLElement>('[data-slot="visor"]')!;
    this.visorSignEl = this.root.querySelector<HTMLElement>('[data-slot="visor-sign"]')!;
    this.visorCatEl = this.root.querySelector<HTMLElement>('[data-slot="visor-cat"]')!;
    this.visorQuestionEl = this.root.querySelector<HTMLElement>('[data-slot="visor-prompt"]')!;
    this.visorProgressFill = this.root.querySelector<HTMLElement>('[data-slot="visor-fill"]')!;
    this.visorLanesEl = this.root.querySelector<HTMLElement>('[data-slot="visor-lanes"]')!;
    this.feedbackBannerEl = this.root.querySelector<HTMLElement>('[data-slot="feedback-banner"]')!;

    this.driveDockEl = this.root.querySelector<HTMLElement>('[data-slot="drive-dock"]')!;
    this.dockSpeedValEl = this.root.querySelector<HTMLElement>('[data-slot="dock-speed"]')!;
    this.speedPodEl = this.root.querySelector<HTMLElement>('[data-slot="speed-pod"]')!;
    this.gasBtn = this.root.querySelector<HTMLButtonElement>('[data-action="gas"]')!;

    this.lobbyEl = this.root.querySelector<HTMLElement>('[data-slot="lobby"]')!;
    this.deckListEl = this.root.querySelector<HTMLElement>('[data-slot="deck-list"]')!;
    this.paceRowEl = this.root.querySelector<HTMLElement>('[data-slot="pace-row"]')!;
    this.lobbyThemeRowEl = this.root.querySelector<HTMLElement>('[data-slot="lobby-theme-row"]')!;
    this.vehicleGridEl = this.root.querySelector<HTMLElement>('[data-slot="vehicle-grid"]')!;
    this.startBtn = this.root.querySelector<HTMLButtonElement>('[data-action="start"]')!;

    this.pauseDialog = this.root.querySelector<HTMLDialogElement>('[data-slot="pause-dialog"]')!;
    this.pauseHandle = enhanceModalDialog(this.pauseDialog, (returnValue) => {
      if (returnValue === 'restart') {
        this.launchRun();
      } else if (returnValue === 'lobby') {
        this.engine.returnToLobby();
      } else if (this.engine.getState() === GameState.PAUSED) {
        this.engine.resume();
      }
    });

    this.customDeckModal = new CustomDeckModal(this.root, {
      onDeckChanged: () => this.refreshLobbyUI(),
      onDriveCustomDeck: (packId) => {
        this.selectedPackId = packId;
        setSelectedPackId(packId);
        this.refreshLobbyUI();
        this.launchRun();
      },
    });

    this.summaryModal = new SummaryModal(this.root, {
      onDriveAgain: () => this.launchRun(),
      onRetryMissed: (missed, sourcePackName) => this.launchMissedDrill(missed, sourcePackName),
      onReturnLobby: () => {
        this.engine.returnToLobby();
        this.refreshLobbyUI();
      },
    });

    // Actions
    this.startBtn.addEventListener('click', () => this.launchRun());
    this.root.querySelector('[data-action="open-custom"]')?.addEventListener('click', () => {
      this.customDeckModal.open();
    });

    const toggleAudio = (): void => {
      const muted = this.audio.toggleMute();
      const markup = iconSvg(muted ? 'volume-off' : 'volume-on', 15);
      this.muteBtn.innerHTML = markup;
      const lobbyMute = this.root.querySelector<HTMLButtonElement>('[data-action="lobby-mute"]');
      if (lobbyMute) lobbyMute.innerHTML = markup;
    };
    this.muteBtn.addEventListener('click', toggleAudio);
    this.root.querySelector('[data-action="lobby-mute"]')?.addEventListener('click', toggleAudio);

    this.pauseBtn.addEventListener('click', () => this.openPauseMenu());
    this.cameraBtn.addEventListener('click', () => this.cycleCameraMode());
    this.themeBtn.addEventListener('click', () => this.cycleTheme());

    this.root.querySelector('[data-action="steer-left"]')?.addEventListener('click', () => {
      this.engine.shiftLane(-1);
    });
    this.root.querySelector('[data-action="steer-right"]')?.addEventListener('click', () => {
      this.engine.shiftLane(1);
    });

    const startGasPointer = (e: PointerEvent): void => {
      e.preventDefault();
      this.gasPointerDown = true;
      this.syncGasInput();
    };
    const endGasPointer = (): void => {
      this.gasPointerDown = false;
      this.syncGasInput();
    };
    this.gasBtn.addEventListener('pointerdown', startGasPointer);
    this.gasBtn.addEventListener('pointerup', endGasPointer);
    this.gasBtn.addEventListener('pointerleave', endGasPointer);
    this.gasBtn.addEventListener('pointercancel', endGasPointer);

    this.pauseDialog.querySelectorAll('[data-action="resume"]').forEach((el) => {
      el.addEventListener('click', () => this.pauseHandle.close('resume'));
    });
    this.pauseDialog.querySelector('[data-action="restart"]')?.addEventListener('click', () => {
      this.pauseHandle.close('restart');
    });
    this.pauseDialog.querySelector('[data-action="quit-lobby"]')?.addEventListener('click', () => {
      this.pauseHandle.close('lobby');
    });
  }

  private initRenderer(): void {
    const vehicle = getVehicleById(this.selectedVehicleId);
    const theme = getThemeById(this.selectedThemeId);
    try {
      this.renderer = new SceneRenderer(this.canvasMount, vehicle, theme);
    } catch {
      this.renderer = new FallbackCanvasRenderer(this.canvasMount, vehicle, theme);
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && rect.width > 0 && rect.height > 0) {
          this.renderer?.resize(rect.width, rect.height);
        }
      });
      this.resizeObserver.observe(this.stageEl);
    }
  }

  private isAnyModalOpen(): boolean {
    return Boolean(this.root.querySelector('dialog[open]'));
  }

  private syncGasInput(): void {
    const active = this.gasKeyDown || this.gasPointerDown;
    this.engine.setSpeedUp(active);
    this.gasBtn.classList.toggle('is-pressed', active && this.engine.getState() === GameState.PLAYING);
  }

  private setCameraMode(mode: CameraViewMode): void {
    this.cameraMode = mode;
    writeStorage(CAMERA_STORAGE_KEY, mode);
    this.renderer?.setCameraPreset(mode);
    this.syncCameraAndThemeButtons();
  }

  private cycleCameraMode(): void {
    const idx = CAMERA_ORDER.indexOf(this.cameraMode);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.setCameraMode(next);
  }

  private setTheme(themeId: HighwayThemeId): void {
    this.selectedThemeId = themeId;
    setSelectedThemeId(themeId);
    this.renderer?.setTheme(getThemeById(themeId));
    this.syncCameraAndThemeButtons();
    this.refreshLobbyUI();
  }

  private cycleTheme(): void {
    const idx = HIGHWAY_THEMES.findIndex((t) => t.id === this.selectedThemeId);
    const next = HIGHWAY_THEMES[(idx + 1) % HIGHWAY_THEMES.length];
    this.setTheme(next.id);
  }

  private syncCameraAndThemeButtons(): void {
    const theme = getThemeById(this.selectedThemeId);
    const camIcon = this.cameraMode === 'orbit' ? 'orbit' : 'camera';
    this.cameraBtn.innerHTML = `${iconSvg(camIcon, 14)} <span>${CAMERA_LABELS[this.cameraMode]}</span>`;
    this.themeBtn.innerHTML = `${iconSvg(theme.icon, 14)} <span>${theme.shortName}</span>`;
  }

  private bindInputs(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  private handleWindowBlur = (): void => {
    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.syncGasInput();
    if (this.engine.getState() === GameState.PLAYING) {
      this.openPauseMenu();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }

    if (this.isAnyModalOpen()) return;

    if (event.code === 'KeyM') {
      this.muteBtn.click();
      return;
    }
    if (event.code === 'KeyC' || event.code === 'KeyV') {
      this.cycleCameraMode();
      return;
    }
    if (event.code === 'KeyT') {
      this.cycleTheme();
      return;
    }

    if (this.engine.getState() !== GameState.PLAYING) return;

    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault();
      this.engine.shiftLane(-1);
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault();
      this.engine.shiftLane(1);
    } else if (event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'Space') {
      event.preventDefault();
      if (!this.gasKeyDown) {
        this.gasKeyDown = true;
        this.syncGasInput();
      }
    } else if (event.code === 'Digit1' || event.code === 'Numpad1') {
      this.engine.setLane(0);
    } else if (event.code === 'Digit2' || event.code === 'Numpad2') {
      this.engine.setLane(1);
    } else if (event.code === 'Digit3' || event.code === 'Numpad3') {
      this.engine.setLane(2);
    } else if (event.code === 'KeyP' || event.code === 'Escape') {
      event.preventDefault();
      this.openPauseMenu();
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'Space') {
      this.gasKeyDown = false;
      this.syncGasInput();
    }
  };

  private refreshLobbyUI(): void {
    const packs = getAllQuizPacks();
    if (!packs.some((p) => p.id === this.selectedPackId && p.questions.length > 0)) {
      this.selectedPackId = packs[0].id;
    }

    // Clean vertical Deck List
    this.deckListEl.textContent = '';
    packs.forEach((pack: QuizPack) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = pack.id === this.selectedPackId;
      const isEmptyCustom = pack.id === CUSTOM_PACK_ID && pack.questions.length === 0;
      const best = getBestScoreForPack(pack.id);

      btn.className = `qd-deck-row ${isSelected ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(isSelected));
      btn.innerHTML = `
        <span class="qd-deck-row__icon">${iconSvg(pack.icon, 16)}</span>
        <span class="qd-deck-row__meta">
          <strong>${pack.name}</strong>
          <small>${pack.questions.length} cards${best > 0 ? ` · Best ${best}` : ''}</small>
        </span>
      `;
      btn.addEventListener('click', () => {
        if (isEmptyCustom) {
          this.customDeckModal.open();
          return;
        }
        this.selectedPackId = pack.id;
        setSelectedPackId(pack.id);
        this.refreshLobbyUI();
      });
      this.deckListEl.appendChild(btn);
    });

    // Driving Pace segmented control
    const paces: Array<{ id: DrivePace; label: string }> = [
      { id: 'relaxed', label: 'Relaxed' },
      { id: 'normal', label: 'Normal' },
      { id: 'turbo', label: 'Turbo' },
    ];
    this.paceRowEl.textContent = '';
    paces.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = p.id === this.pace;
      btn.className = `qd-seg-btn ${active ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        this.pace = p.id;
        writeStorage(PACE_STORAGE_KEY, p.id);
        this.refreshLobbyUI();
      });
      this.paceRowEl.appendChild(btn);
    });

    // Paint Swatch Dots
    this.vehicleGridEl.textContent = '';
    VEHICLES.forEach((v: VehicleSpec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = v.id === this.selectedVehicleId;
      btn.className = `qd-paint-dot ${active ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-label', `${v.name} — ${v.subtitle}`);
      btn.title = `${v.name} (${v.subtitle})`;
      btn.style.background = v.bodyColor;
      btn.addEventListener('click', () => {
        this.selectedVehicleId = v.id;
        setSelectedVehicleId(v.id);
        this.renderer?.setVehicle(v);
        this.refreshLobbyUI();
      });
      this.vehicleGridEl.appendChild(btn);
    });

    // Theme icon toggles
    this.lobbyThemeRowEl.textContent = '';
    HIGHWAY_THEMES.forEach((theme: HighwayTheme) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = theme.id === this.selectedThemeId;
      btn.className = `qd-theme-dot ${active ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-label', theme.name);
      btn.title = theme.name;
      btn.innerHTML = iconSvg(theme.icon, 15);
      btn.addEventListener('click', () => this.setTheme(theme.id));
      this.lobbyThemeRowEl.appendChild(btn);
    });
  }

  private launchRun(): void {
    const pack = getQuizPackById(this.selectedPackId);
    const vehicle = getVehicleById(this.selectedVehicleId);
    if (pack.questions.length === 0) {
      showToast('Add at least one card to drive this deck', 'warning');
      return;
    }

    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.lastRenderedWaveId = -1;
    this.lastHighlightedLane = -1;
    this.hideFeedbackBanner();

    // Swing camera to clean driving angle (still freely rotatable with mouse drag in Orbit/Chase!)
    this.renderer?.setCameraPreset(this.cameraMode);
    this.audio.startDrivingAudio();
    this.engine.startRun(pack, vehicle, Math.random, this.pace);
    this.syncGasInput();
  }

  private launchMissedDrill(missed: QuizQuestion[], sourcePackName: string): void {
    const vehicle = getVehicleById(this.selectedVehicleId);
    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.lastRenderedWaveId = -1;
    this.lastHighlightedLane = -1;
    this.hideFeedbackBanner();

    this.renderer?.setCameraPreset(this.cameraMode);
    this.audio.startDrivingAudio();
    this.engine.startWithQuestions(
      `${this.selectedPackId}-review`,
      `${sourcePackName} · Missed Drill`,
      missed,
      vehicle,
      Math.random,
      this.pace
    );
    this.syncGasInput();
  }

  private openPauseMenu(): void {
    if (this.engine.getState() !== GameState.PLAYING) return;
    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.syncGasInput();
    this.engine.pause();
    this.pauseHandle.open();
  }

  private handleStateChange(state: GameState): void {
    const isLobby = state === GameState.LOBBY;
    const isPlaying = state === GameState.PLAYING;
    const isPaused = state === GameState.PAUSED;

    this.lobbyEl.hidden = !isLobby;
    this.topHudEl.hidden = !(isPlaying || isPaused);
    this.visorEl.hidden = !isPlaying;
    this.driveDockEl.hidden = !isPlaying;

    if (isLobby) {
      this.gasKeyDown = false;
      this.gasPointerDown = false;
      this.audio.stopDrivingAudio();
      this.hideFeedbackBanner();
      this.refreshLobbyUI();
    } else if (isPaused) {
      this.audio.suspend();
    } else if (isPlaying) {
      this.audio.unlock();
    }
  }

  private handleAnswerResolved(event: AnswerFeedbackEvent, carX: number): void {
    this.renderer?.triggerFeedback(event.isCorrect, carX);
    if (event.isCorrect) {
      this.audio.playGateCorrect(event.streak, event.streak >= 4);
    } else {
      this.audio.playGateWrong();
    }

    const correctOption = event.question.options[event.correctIndex] ?? '';
    const lead = event.isCorrect
      ? `+${event.pointsEarned} pts`
      : `Correct: ${correctOption}`;
    const detail = event.question.explanation ? ` — ${event.question.explanation}` : '';

    this.feedbackBannerEl.innerHTML = `${iconSvg(event.isCorrect ? 'check' : 'x', 15)} <span></span>`;
    this.feedbackBannerEl.querySelector('span')!.textContent = `${lead}${detail}`;
    this.feedbackBannerEl.className = `qd-feedback-banner ${
      event.isCorrect ? 'qd-feedback-banner--ok' : 'qd-feedback-banner--miss'
    }`;
    this.feedbackBannerEl.hidden = false;

    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.feedbackTimer = window.setTimeout(() => {
      this.hideFeedbackBanner();
    }, 2800);
  }

  private hideFeedbackBanner(): void {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    this.feedbackBannerEl.hidden = true;
  }

  private handleRunFinished(summary: RunSummary): void {
    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.audio.stopDrivingAudio();
    this.audio.playFinishFanfare(summary.rank);
    const { isNewBest } = saveRunSummary(summary);
    this.summaryModal.show(summary, isNewBest);
  }

  private syncHUD(snap: GameSnapshot): void {
    if (snap.state !== GameState.PLAYING && snap.state !== GameState.PAUSED) return;

    const qNum = String(Math.max(1, snap.questionIndex)).padStart(2, '0');
    const qTot = String(snap.totalQuestions).padStart(2, '0');
    this.hudProgressEl.textContent = `Q ${qNum}/${qTot}`;
    this.hudScoreEl.textContent = `${snap.score.toLocaleString()} PTS`;
    this.dockSpeedValEl.textContent = String(snap.speedKmh);
    this.speedPodEl.classList.toggle('is-boosting', snap.isSpeedingUp || snap.turboSurge > 0.25);

    if (snap.streak >= 2) {
      this.hudStreakEl.hidden = false;
      this.hudStreakEl.innerHTML = `${iconSvg('flame', 13)} ${snap.streak}x`;
    } else {
      this.hudStreakEl.hidden = true;
    }

    let hearts = '';
    for (let i = 0; i < snap.maxLives; i++) {
      hearts += `<span class="qd-heart ${i < snap.lives ? 'is-full' : 'is-empty'}">${iconSvg(
        i < snap.lives ? 'heart' : 'heart-empty',
        14
      )}</span>`;
    }
    this.hudLivesEl.innerHTML = hearts;

    const gate = snap.activeGate;
    if (gate && !gate.resolved) {
      this.visorEl.hidden = snap.state !== GameState.PLAYING;
      if (gate.waveId !== this.lastRenderedWaveId) {
        this.lastRenderedWaveId = gate.waveId;
        this.lastHighlightedLane = -1;
        this.renderVisorQuestion(gate.question);
      }

      const progress = Math.max(
        0,
        Math.min(1, (gate.z - gate.spawnZ) / (gate.resolveZ - gate.spawnZ))
      );
      this.visorProgressFill.style.transform = `scaleX(${progress.toFixed(3)})`;

      if (snap.currentLane !== this.lastHighlightedLane) {
        this.lastHighlightedLane = snap.currentLane;
        const laneBtns = this.visorLanesEl.querySelectorAll<HTMLButtonElement>('.qd-lane-btn');
        laneBtns.forEach((btn, idx) => {
          btn.classList.toggle('is-active', idx === snap.currentLane);
          btn.setAttribute('aria-pressed', String(idx === snap.currentLane));
        });
      }
    } else if (snap.state === GameState.PLAYING) {
      this.visorProgressFill.style.transform = 'scaleX(1)';
    }
  }

  private renderVisorQuestion(question: QuizQuestion): void {
    this.visorCatEl.textContent = question.category.toUpperCase();
    this.visorQuestionEl.textContent = question.text;

    const signSvg = getRoadSignSvg(question.signId);
    if (signSvg) {
      this.visorSignEl.innerHTML = signSvg;
      this.visorSignEl.hidden = false;
    } else {
      this.visorSignEl.textContent = '';
      this.visorSignEl.hidden = true;
    }

    this.visorLanesEl.textContent = '';
    this.visorLanesEl.dataset.lanes = String(question.options.length);

    question.options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qd-lane-btn';
      btn.innerHTML = `<kbd>${idx + 1}</kbd><span></span>`;
      btn.querySelector('span')!.textContent = opt;
      btn.addEventListener('click', () => {
        this.engine.setLane(idx);
      });
      this.visorLanesEl.appendChild(btn);
    });
  }

  private startLoop(): void {
    this.lastFrameTs = performance.now();
    const tick = (now: number): void => {
      if (this.disposed) return;
      const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;

      this.engine.update(dt);
      const snap = this.engine.getSnapshot();

      if (snap.state === GameState.PLAYING) {
        this.audio.updateEngine(
          snap.speedKmh,
          snap.isSpeedingUp || snap.turboSurge > 0.2,
          false
        );
      }

      this.syncHUD(snap);

      this.renderer?.render(
        {
          carX: snap.carX,
          carRoll: snap.carRoll,
          speedKmh: snap.speedKmh,
          isSpeedingUp: snap.isSpeedingUp,
          turboSurge: snap.turboSurge,
          cameraMode: this.cameraMode,
          laneCount: snap.laneCount,
          currentLane: snap.currentLane,
          laneXs: snap.laneXs,
          activeGate: snap.activeGate,
          distanceTraveled: snap.distanceTraveled,
          isPlaying: snap.state === GameState.PLAYING,
          isPaused: snap.state === GameState.PAUSED,
        },
        dt
      );

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  public destroy(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.hideFeedbackBanner();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.resizeObserver?.disconnect();
    this.audio.dispose();
    this.renderer?.dispose();
    this.pauseHandle.destroy();
    this.customDeckModal.destroy();
    this.summaryModal.destroy();
    this.root.remove();
  }
}
