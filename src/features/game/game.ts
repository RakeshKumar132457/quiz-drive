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
import { clamp } from '../../shared/utils/animation';
import { readStorage, writeStorage } from '../../shared/utils/storage';
import { CustomDeckModal } from './custom-deck-modal';
import { GameEngine } from './game-engine';
import {
  ActiveGateWave,
  AnswerFeedbackEvent,
  CameraViewMode,
  DrivePace,
  GameSnapshot,
  GameState,
  LANE_COLORS,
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

const CAMERA_STORAGE_KEY = 'quiz-drive:camera-preset:v3';
const PACE_STORAGE_KEY = 'quiz-drive:drive-pace:v1';

/** Simulation runs at a fixed 60 Hz so game speed is identical on slow and fast devices. */
const FIXED_STEP_SEC = 1 / 60;
const MAX_FRAME_SEC = 0.25;

const CAMERA_ORDER: CameraViewMode[] = ['chase', 'orbit'];
const CAMERA_LABELS: Record<CameraViewMode, string> = {
  chase: 'Chase',
  orbit: 'Orbit',
};

function getSavedCameraMode(): CameraViewMode {
  return readStorage<string>(CAMERA_STORAGE_KEY, 'chase') === 'orbit' ? 'orbit' : 'chase';
}

function getSavedPace(): DrivePace {
  const saved = readStorage<string>(PACE_STORAGE_KEY, 'normal');
  return saved === 'relaxed' || saved === 'turbo' ? saved : 'normal';
}

export class Game {
  private root: HTMLElement;
  private stageEl!: HTMLElement;
  private canvasMount!: HTMLElement;

  // Top HUD
  private topHudEl!: HTMLElement;
  private pauseBtn!: HTMLButtonElement;
  private cameraBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private hudProgressEl!: HTMLElement;
  private hudScoreEl!: HTMLElement;
  private hudStreakEl!: HTMLElement;
  private hudLivesEl!: HTMLElement;

  // Question card (question only; answers live on the road)
  private visorEl!: HTMLElement;
  private visorSignEl!: HTMLElement;
  private visorCatEl!: HTMLElement;
  private visorQuestionEl!: HTMLElement;
  private visorProgressFill!: HTMLElement;

  // Bottom thumb-zone lane selector dock (synced with 3D highway lanes)
  private lanePadEl!: HTMLElement;
  private lanePadBtns: HTMLButtonElement[] = [];
  private padWaveId = -1;
  private padResolvedWaveId = -1;
  private lastHighlightedLane = -1;

  private feedbackBannerEl!: HTMLElement;
  private feedbackRemainingSec = 0;
  private flashEl!: HTMLElement;

  // Bottom driving dock
  private driveDockEl!: HTMLElement;
  private dockSpeedValEl!: HTMLElement;
  private speedPodEl!: HTMLElement;
  private gasBtn!: HTMLButtonElement;

  // Lobby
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

  // Engines & state
  private engine: GameEngine;
  private audio: AudioEngine;
  private renderer: QuizDriveRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private stepAccumulator = 0;

  private selectedPackId: string;
  private selectedVehicleId: string;
  private selectedThemeId: HighwayThemeId;
  private cameraMode: CameraViewMode;
  private pace: DrivePace;
  private gasKeyDown = false;
  private gasPointerDown = false;

  private lastRenderedWaveId = -1;
  private pausedFrameDrawn = false;
  private disposed = false;

  constructor(private container: HTMLElement) {
    // Auto-import a shared quiz deck if opened via a #deck=... URL hash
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
    this.syncCameraButton();
    this.startLoop();
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div class="qd-canvas-mount" data-slot="canvas-mount"></div>
      <div class="qd-flash" data-slot="flash" aria-hidden="true"></div>

      <header class="qd-topbar" data-slot="topbar" hidden>
        <div class="qd-pill-cluster">
          <button
            type="button"
            class="qd-icon-pill qd-icon-pill--pause"
            data-action="pause"
            aria-label="Pause"
            title="Pause (P or Esc)"
          >${iconSvg('pause', 14)} <span>Pause</span></button>
          <button
            type="button"
            class="qd-icon-pill"
            data-action="cycle-camera"
            aria-label="Switch camera view"
            title="Switch camera (C) · drag the scene to look around"
          ></button>
          <button
            type="button"
            class="qd-icon-pill qd-icon-pill--square"
            data-action="toggle-mute"
            aria-label="Toggle sound"
            title="Toggle sound (M)"
          >${iconSvg('volume-on', 15)}</button>
        </div>

        <div class="qd-pill-cluster qd-pill-cluster--stats">
          <span class="qd-telemetry-chip" data-slot="hud-progress">Q 01/10</span>
          <span class="qd-telemetry-chip qd-telemetry-chip--score" data-slot="hud-score">0 PTS</span>
          <span class="qd-telemetry-chip qd-telemetry-chip--streak" data-slot="hud-streak" hidden></span>
          <div class="qd-lives" data-slot="hud-lives" role="img" aria-label="Lives remaining"></div>
        </div>
      </header>

      <section class="qd-visor" data-slot="visor" aria-live="polite" hidden>
        <div class="qd-visor__body">
          <div class="qd-visor__sign" data-slot="visor-sign" hidden></div>
          <div class="qd-visor__text">
            <span class="qd-visor__cat" data-slot="visor-cat"></span>
            <h2 class="qd-visor__prompt" data-slot="visor-prompt"></h2>
          </div>
        </div>
        <div class="qd-visor__bar" aria-hidden="true">
          <div class="qd-visor__bar-fill" data-slot="visor-fill"></div>
        </div>
      </section>

      <div class="qd-feedback-banner" data-slot="feedback-banner" role="status" aria-live="polite" hidden></div>

      <div class="qd-drive-dock" data-slot="drive-dock" hidden>
        <div class="qd-speed-pod" data-slot="speed-pod">
          <strong data-slot="dock-speed">120</strong>
          <span>KM/H</span>
        </div>

        <div class="qd-lane-pad" data-slot="lane-pad" role="group" aria-label="Choose lane"></div>

        <button
          type="button"
          class="qd-gas-btn"
          data-action="gas"
          aria-label="Hold to speed up"
          title="Hold W, Up Arrow, or Space to boost through the gate (+20 bonus)"
        >
          ${iconSvg('zap', 16)}
          <span class="qd-gas-btn__copy">
            <strong>Hold Gas</strong>
            <small>W / ↑ / Space · +20</small>
          </span>
        </button>
      </div>

      <div class="qd-lobby" data-slot="lobby">
        <aside class="qd-sidebar">
          <div class="qd-sidebar__head">
            <div>
              <h1 class="qd-wordmark">QUIZ <span>DRIVE</span></h1>
              <p class="qd-tagline">Steer into the right answer before the gate.</p>
            </div>
            <button
              type="button"
              class="qd-icon-pill qd-icon-pill--square"
              data-action="lobby-mute"
              aria-label="Toggle sound"
              title="Toggle sound (M)"
            >${iconSvg('volume-on', 15)}</button>
          </div>

          <div class="qd-sidebar__section qd-sidebar__section--decks">
            <span class="qd-micro-label">STUDY DECKS</span>
            <div class="qd-deck-list" data-slot="deck-list" role="radiogroup" aria-label="Choose study deck"></div>
          </div>

          <div class="qd-sidebar__section">
            <span class="qd-micro-label">DRIVING PACE</span>
            <div class="qd-segmented" data-slot="pace-row" role="radiogroup" aria-label="Select driving pace"></div>
          </div>

          <div class="qd-sidebar__footer">
            <button type="button" class="qd-btn qd-btn--full" data-action="open-custom">
              ${iconSvg('clipboard', 15)} Import / Build a Deck
            </button>
            <button type="button" class="qd-btn qd-btn--primary qd-btn--full qd-btn--lg" data-action="start">
              ${iconSvg('play', 15)} Start Drive
            </button>
          </div>
        </aside>

        <div class="qd-showcase-bar">
          <span class="qd-orbit-hint">${iconSvg('orbit', 14)} Drag to rotate · Scroll to zoom</span>
          <div class="qd-showcase-divider" aria-hidden="true"></div>
          <div class="qd-paint-dots" data-slot="vehicle-grid" role="radiogroup" aria-label="Paint colour"></div>
          <div class="qd-showcase-divider" aria-hidden="true"></div>
          <div class="qd-theme-icons" data-slot="lobby-theme-row" role="radiogroup" aria-label="Scenery"></div>
        </div>
      </div>

      <dialog class="qd-dialog qd-pause-dialog" data-slot="pause-dialog" closedby="any" aria-labelledby="qd-pause-title">
        <div class="qd-dialog__header">
          <h2 id="qd-pause-title" class="qd-dialog__title">Paused</h2>
          <button type="button" class="qd-dialog__close" data-action="resume" aria-label="Resume">${iconSvg('x', 16)}</button>
        </div>
        <div class="qd-dialog__body">
          <p class="qd-pause-copy">Your score, streak, and the upcoming gate are held right where you left them.</p>
          <div class="qd-pause-actions">
            <button type="button" class="qd-btn qd-btn--primary" data-action="resume">${iconSvg('play', 14)} Resume</button>
            <button type="button" class="qd-btn" data-action="restart">${iconSvg('rotate-ccw', 14)} Restart Deck</button>
            <button type="button" class="qd-btn qd-btn--danger" data-action="quit-lobby">Exit to Menu</button>
          </div>
        </div>
      </dialog>
    `;

    const q = <T extends HTMLElement>(selector: string): T => this.root.querySelector<T>(selector)!;

    this.stageEl = this.root;
    this.canvasMount = q('[data-slot="canvas-mount"]');
    this.flashEl = q('[data-slot="flash"]');
    this.topHudEl = q('[data-slot="topbar"]');
    this.pauseBtn = q('[data-action="pause"]');
    this.cameraBtn = q('[data-action="cycle-camera"]');
    this.muteBtn = q('[data-action="toggle-mute"]');
    this.hudProgressEl = q('[data-slot="hud-progress"]');
    this.hudScoreEl = q('[data-slot="hud-score"]');
    this.hudStreakEl = q('[data-slot="hud-streak"]');
    this.hudLivesEl = q('[data-slot="hud-lives"]');

    this.visorEl = q('[data-slot="visor"]');
    this.visorSignEl = q('[data-slot="visor-sign"]');
    this.visorCatEl = q('[data-slot="visor-cat"]');
    this.visorQuestionEl = q('[data-slot="visor-prompt"]');
    this.visorProgressFill = q('[data-slot="visor-fill"]');
    this.feedbackBannerEl = q('[data-slot="feedback-banner"]');

    this.driveDockEl = q('[data-slot="drive-dock"]');
    this.dockSpeedValEl = q('[data-slot="dock-speed"]');
    this.speedPodEl = q('[data-slot="speed-pod"]');
    this.lanePadEl = q('[data-slot="lane-pad"]');
    this.gasBtn = q('[data-action="gas"]');

    this.lobbyEl = q('[data-slot="lobby"]');
    this.deckListEl = q('[data-slot="deck-list"]');
    this.paceRowEl = q('[data-slot="pace-row"]');
    this.lobbyThemeRowEl = q('[data-slot="lobby-theme-row"]');
    this.vehicleGridEl = q('[data-slot="vehicle-grid"]');
    this.startBtn = q('[data-action="start"]');

    this.pauseDialog = q('[data-slot="pause-dialog"]');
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

    this.startBtn.addEventListener('click', () => this.launchRun());
    q('[data-action="open-custom"]').addEventListener('click', () => this.customDeckModal.open());

    const lobbyMute = q<HTMLButtonElement>('[data-action="lobby-mute"]');
    const toggleAudio = (): void => {
      const markup = iconSvg(this.audio.toggleMute() ? 'volume-off' : 'volume-on', 15);
      this.muteBtn.innerHTML = markup;
      lobbyMute.innerHTML = markup;
    };
    this.muteBtn.addEventListener('click', toggleAudio);
    lobbyMute.addEventListener('click', toggleAudio);

    this.pauseBtn.addEventListener('click', () => this.openPauseMenu());
    this.cameraBtn.addEventListener('click', () => this.cycleCameraMode());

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
          this.pausedFrameDrawn = false;
        }
      });
      this.resizeObserver.observe(this.stageEl);
    }
  }

  private isAnyModalOpen(): boolean {
    return Boolean(this.root.querySelector('dialog[open]'));
  }

  private isDriving(): boolean {
    const state = this.engine.getState();
    return state === GameState.PLAYING || state === GameState.PAUSED;
  }

  private syncGasInput(): void {
    const active = this.gasKeyDown || this.gasPointerDown;
    this.engine.setSpeedUp(active);
    this.gasBtn.classList.toggle('is-pressed', active && this.engine.getState() === GameState.PLAYING);
  }

  private releaseGas(): void {
    this.gasKeyDown = false;
    this.gasPointerDown = false;
    this.syncGasInput();
  }

  private cycleCameraMode(): void {
    if (!this.isDriving()) return;
    const idx = CAMERA_ORDER.indexOf(this.cameraMode);
    this.cameraMode = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    writeStorage(CAMERA_STORAGE_KEY, this.cameraMode);
    this.renderer?.setCameraPreset(this.cameraMode);
    this.syncCameraButton();
  }

  private syncCameraButton(): void {
    const icon = this.cameraMode === 'orbit' ? 'orbit' : 'camera';
    this.cameraBtn.innerHTML = `${iconSvg(icon, 14)} <span>${CAMERA_LABELS[this.cameraMode]}</span>`;
  }

  private setTheme(themeId: HighwayThemeId): void {
    this.selectedThemeId = themeId;
    setSelectedThemeId(themeId);
    this.renderer?.setTheme(getThemeById(themeId));
    this.refreshLobbyUI();
  }

  private cycleTheme(): void {
    const idx = HIGHWAY_THEMES.findIndex((t) => t.id === this.selectedThemeId);
    this.setTheme(HIGHWAY_THEMES[(idx + 1) % HIGHWAY_THEMES.length].id);
  }

  private bindInputs(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  private handleWindowBlur = (): void => {
    this.releaseGas();
    if (this.engine.getState() === GameState.PLAYING) {
      this.openPauseMenu();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (this.isAnyModalOpen()) return;

    if (event.code === 'KeyM') {
      this.muteBtn.click();
      return;
    }
    if (event.code === 'KeyC') {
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
          <strong></strong>
          <small></small>
        </span>
      `;
      btn.querySelector('strong')!.textContent = pack.name;
      btn.querySelector('small')!.textContent = isEmptyCustom
        ? 'Empty · tap to import'
        : `${pack.questions.length} cards${best > 0 ? ` · Best ${best}` : ''}`;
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

    this.vehicleGridEl.textContent = '';
    VEHICLES.forEach((v: VehicleSpec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = v.id === this.selectedVehicleId;
      btn.className = `qd-paint-dot ${active ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-label', `${v.name} (${v.subtitle})`);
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

    this.lobbyThemeRowEl.textContent = '';
    HIGHWAY_THEMES.forEach((theme: HighwayTheme) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = theme.id === this.selectedThemeId;
      btn.className = `qd-theme-dot ${active ? 'is-selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-label', theme.name);
      btn.title = `${theme.name} (T)`;
      btn.innerHTML = iconSvg(theme.icon, 15);
      btn.addEventListener('click', () => this.setTheme(theme.id));
      this.lobbyThemeRowEl.appendChild(btn);
    });
  }

  private prepareRun(): void {
    this.releaseGas();
    this.lastRenderedWaveId = -1;
    this.padWaveId = -1;
    this.padResolvedWaveId = -1;
    this.lastHighlightedLane = -1;
    this.pausedFrameDrawn = false;
    this.hideFeedbackBanner();
    this.renderer?.setCameraPreset(this.cameraMode);
    this.syncCameraButton();
    this.audio.startDrivingAudio();
  }

  private launchRun(): void {
    const pack = getQuizPackById(this.selectedPackId);
    if (pack.questions.length === 0) {
      showToast('Add at least one card to drive this deck', 'warning');
      return;
    }
    this.prepareRun();
    this.engine.startRun(pack, getVehicleById(this.selectedVehicleId), Math.random, this.pace);
  }

  private launchMissedDrill(missed: QuizQuestion[], sourcePackName: string): void {
    this.prepareRun();
    this.engine.startWithQuestions(
      `${this.selectedPackId}-review`,
      `${sourcePackName} · Missed Drill`,
      missed,
      getVehicleById(this.selectedVehicleId),
      Math.random,
      this.pace
    );
  }

  private openPauseMenu(): void {
    if (this.engine.getState() !== GameState.PLAYING) return;
    this.releaseGas();
    this.engine.pause();
    this.pauseHandle.open();
  }

  private handleStateChange(state: GameState): void {
    const isLobby = state === GameState.LOBBY;
    const isPlaying = state === GameState.PLAYING;
    const isPaused = state === GameState.PAUSED;

    this.lobbyEl.hidden = !isLobby;
    this.topHudEl.hidden = !(isPlaying || isPaused);
    this.visorEl.hidden = !(isPlaying || isPaused);
    this.driveDockEl.hidden = !isPlaying;
    this.pausedFrameDrawn = false;

    if (isLobby) {
      this.releaseGas();
      this.audio.stopDrivingAudio();
      this.hideFeedbackBanner();
      this.renderer?.setCameraPreset('showcase');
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

    this.flashEl.classList.remove('is-ok', 'is-miss');
    // Force a reflow so the flash animation restarts on back-to-back gates.
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add(event.isCorrect ? 'is-ok' : 'is-miss');

    const correctOption = event.question.options[event.correctIndex] ?? '';
    const lead = event.isCorrect ? `+${event.pointsEarned} pts` : `Correct: ${correctOption}`;
    const detail = event.question.explanation ? ` — ${event.question.explanation}` : '';

    this.feedbackBannerEl.innerHTML = `${iconSvg(event.isCorrect ? 'check' : 'x', 15)} <span></span>`;
    this.feedbackBannerEl.querySelector('span')!.textContent = `${lead}${detail}`;
    this.feedbackBannerEl.className = `qd-feedback-banner ${
      event.isCorrect ? 'qd-feedback-banner--ok' : 'qd-feedback-banner--miss'
    }`;
    this.feedbackBannerEl.hidden = false;
    this.feedbackRemainingSec = 3.4;
  }

  private hideFeedbackBanner(): void {
    this.feedbackRemainingSec = 0;
    this.feedbackBannerEl.hidden = true;
  }

  private handleRunFinished(summary: RunSummary): void {
    this.releaseGas();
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

    const livesKey = `${snap.lives}/${snap.maxLives}`;
    if (this.hudLivesEl.dataset.lives !== livesKey) {
      this.hudLivesEl.dataset.lives = livesKey;
      this.hudLivesEl.setAttribute('aria-label', `${snap.lives} of ${snap.maxLives} lives remaining`);
      let hearts = '';
      for (let i = 0; i < snap.maxLives; i++) {
        const full = i < snap.lives;
        hearts += `<span class="qd-heart ${full ? 'is-full' : 'is-empty'}">${iconSvg(
          full ? 'heart' : 'heart-empty',
          14
        )}</span>`;
      }
      this.hudLivesEl.innerHTML = hearts;
    }

    const gate = snap.activeGate;
    if (gate && !gate.resolved) {
      if (gate.waveId !== this.lastRenderedWaveId) {
        this.lastRenderedWaveId = gate.waveId;
        this.renderQuestionCard(gate.question);
      }
      const progress = clamp((gate.z - gate.spawnZ) / (gate.resolveZ - gate.spawnZ), 0, 1);
      this.visorProgressFill.style.transform = `scaleX(${progress.toFixed(3)})`;
    }
  }

  private renderQuestionCard(question: QuizQuestion): void {
    this.visorCatEl.textContent = question.category.toUpperCase();
    this.visorQuestionEl.textContent = question.text;

    const signSvg = getRoadSignSvg(question.signId);
    this.visorSignEl.hidden = !signSvg;
    if (signSvg) {
      this.visorSignEl.innerHTML = signSvg;
    } else {
      this.visorSignEl.textContent = '';
    }
  }

  /** Builds one bottom-dock lane button per highway lane for the active gate. */
  private buildLanePad(gate: ActiveGateWave): void {
    this.padWaveId = gate.waveId;
    this.padResolvedWaveId = -1;
    this.lastHighlightedLane = -1;
    this.lanePadEl.textContent = '';
    this.lanePadBtns = [];

    gate.question.options.forEach((option, idx) => {
      const color = LANE_COLORS[idx % LANE_COLORS.length];
      const padBtn = document.createElement('button');
      padBtn.type = 'button';
      padBtn.className = 'qd-lane-pad__btn';
      padBtn.style.setProperty('--lane', color);
      padBtn.innerHTML = '<kbd></kbd><span></span>';
      padBtn.querySelector('kbd')!.textContent = String(idx + 1);
      padBtn.querySelector('span')!.textContent = option;
      padBtn.setAttribute('aria-label', `Lane ${idx + 1}: ${option}`);
      padBtn.addEventListener('click', () => this.engine.setLane(idx));
      this.lanePadEl.appendChild(padBtn);
      this.lanePadBtns.push(padBtn);
    });
  }

  private syncLanePad(snap: GameSnapshot): void {
    const gate = snap.activeGate;
    if (!gate || (snap.state !== GameState.PLAYING && snap.state !== GameState.PAUSED)) {
      return;
    }

    if (gate.waveId !== this.padWaveId) {
      this.buildLanePad(gate);
    }

    if (gate.resolved) {
      if (this.padResolvedWaveId !== gate.waveId) {
        this.padResolvedWaveId = gate.waveId;
        this.lanePadBtns.forEach((btn, idx) => {
          btn.classList.remove('is-active');
          if (idx === gate.question.correctIndex) btn.classList.add('is-correct');
          else if (idx === gate.chosenLane) btn.classList.add('is-wrong');
          btn.disabled = true;
        });
      }
      return;
    }

    if (snap.currentLane !== this.lastHighlightedLane) {
      this.lastHighlightedLane = snap.currentLane;
      this.lanePadBtns.forEach((btn, idx) => {
        const active = idx === snap.currentLane;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }
  }

  private startLoop(): void {
    this.lastFrameTs = performance.now();
    const tick = (now: number): void => {
      if (this.disposed) return;
      const frameDt = Math.min(MAX_FRAME_SEC, Math.max(0, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;

      const modalOpen = this.isAnyModalOpen();
      if (modalOpen && this.pausedFrameDrawn) {
        // Freeze 3D redraws while a modal dialog is open so UI stays 120fps and battery-quiet.
        this.rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (!modalOpen) {
        this.stepAccumulator += frameDt;
        while (this.stepAccumulator >= FIXED_STEP_SEC) {
          this.engine.update(FIXED_STEP_SEC);
          if (this.feedbackRemainingSec > 0 && this.engine.getState() === GameState.PLAYING) {
            this.feedbackRemainingSec -= FIXED_STEP_SEC;
            if (this.feedbackRemainingSec <= 0) {
              this.hideFeedbackBanner();
            }
          }
          this.stepAccumulator -= FIXED_STEP_SEC;
        }
      }

      const snap = this.engine.getSnapshot();
      if (snap.state === GameState.PLAYING && !modalOpen) {
        this.audio.updateEngine(snap.speedKmh, snap.isSpeedingUp || snap.turboSurge > 0.2, false);
      }

      this.syncHUD(snap);
      this.syncLanePad(snap);

      this.renderer?.render(
        {
          carX: snap.carX,
          carRoll: snap.carRoll,
          speedKmh: snap.speedKmh,
          isSpeedingUp: snap.isSpeedingUp,
          turboSurge: snap.turboSurge,
          laneCount: snap.laneCount,
          currentLane: snap.currentLane,
          laneXs: snap.laneXs,
          activeGate: snap.activeGate,
          distanceTraveled: snap.distanceTraveled,
          isPlaying: snap.state === GameState.PLAYING,
          isPaused: snap.state === GameState.PAUSED || modalOpen,
        },
        frameDt
      );

      this.pausedFrameDrawn = modalOpen;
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
