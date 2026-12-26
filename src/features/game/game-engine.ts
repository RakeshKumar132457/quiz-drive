import { shuffleQuestions } from '../quiz/quiz-store';
import { QuizPack, QuizQuestion } from '../quiz/types';
import { clamp, damp } from '../../shared/utils/animation';
import {
  ActiveGateWave,
  AnswerFeedbackEvent,
  AnswerLogEntry,
  computeRank,
  DrivePace,
  GameSnapshot,
  GameState,
  getLaneCenters,
  RunSummary,
} from './game-state';
import { VehicleSpec } from './vehicles';

export interface GameEngineCallbacks {
  onStateChange?: (state: GameState) => void;
  onLaneShift?: (laneIndex: number) => void;
  onAnswerResolved?: (event: AnswerFeedbackEvent, carX: number) => void;
  onRunFinished?: (summary: RunSummary) => void;
}

export const GATE_RESOLVE_Z = 0.6;
export const GATE_DESPAWN_Z = 18;
/** Gates never spawn beyond the rendered road / fog range, nor so close they feel sudden. */
export const GATE_MIN_DISTANCE = 62;
export const GATE_MAX_DISTANCE = 132;
const MAX_LIVES = 3;
const PACE_BASE_SPEED: Record<DrivePace, number> = {
  relaxed: 15.0, // ~78 km/h — calm study speed with plenty of reading time
  normal: 20.5, // ~107 km/h — crisp balanced driving pace
  turbo: 27.5, // ~143 km/h — fast reflex challenge
};
const PACE_READ_MULTIPLIER: Record<DrivePace, number> = {
  relaxed: 1.5,
  normal: 1.0,
  turbo: 0.7,
};

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Seconds a player needs to read the prompt and every lane option at a comfortable pace
 * (~230 wpm plus a decision buffer), scaled by the chosen driving pace.
 */
export function computeReadTimeSec(question: QuizQuestion, pace: DrivePace): number {
  const promptWords = countWords(question.text);
  const optionWords = question.options.reduce((sum, opt) => sum + countWords(opt), 0);
  const base = clamp(
    2.0 + promptWords * 0.26 + optionWords * 0.2 + question.options.length * 0.3,
    4,
    11
  );
  return clamp(base * PACE_READ_MULTIPLIER[pace], 3, 16);
}

/**
 * Distance at which a gate spawns so that, at the pace's base cruise speed, it arrives
 * after roughly its read time (clamped to the visible road range).
 */
export function computeGateSpawnDistance(question: QuizQuestion, pace: DrivePace): number {
  const distance = computeReadTimeSec(question, pace) * PACE_BASE_SPEED[pace];
  return clamp(distance, GATE_MIN_DISTANCE, GATE_MAX_DISTANCE);
}
const STREAK_SPEED_STEP = 1.2;
const GAS_BOOST_SPEED_BONUS = 24;
const TURBO_SURGE_BONUS = 9;
const INTER_WAVE_GAP_SEC = 1.05;

export class GameEngine {
  private state: GameState = GameState.LOBBY;
  private packId = 'road-rules';
  private packName = 'Road Rules & Signs';
  private vehicle: VehicleSpec | null = null;
  private pace: DrivePace = 'normal';

  private questionQueue: QuizQuestion[] = [];
  private currentQuestionIndex = 0;
  private totalQuestions = 0;

  private score = 0;
  private lives = MAX_LIVES;
  private streak = 0;
  private bestStreak = 0;
  private correctCount = 0;
  private wrongCount = 0;
  private answers: AnswerLogEntry[] = [];

  private worldSpeed = PACE_BASE_SPEED.normal;
  private isSpeedingUp = false;
  private turboSurge = 0;
  private distanceTraveled = 0;

  private laneCount: 2 | 3 = 3;
  private currentLane = 1;
  private carX = 0;
  private carVelocityX = 0;
  private carRoll = 0;

  private activeGate: ActiveGateWave | null = null;
  private waveCounter = 0;
  private nextWaveDelay = 0;
  private gateShownAtMs = 0;
  private elapsedPlayMs = 0;

  constructor(private callbacks: GameEngineCallbacks = {}) {}

  public getState(): GameState {
    return this.state;
  }

  public startRun(
    pack: QuizPack,
    vehicle: VehicleSpec,
    rng: () => number = Math.random,
    pace: DrivePace = 'normal'
  ): void {
    this.startWithQuestions(pack.id, pack.name, pack.questions, vehicle, rng, pace);
  }

  /**
   * Starts a focused run with an explicit question subset (used by "Retry Missed Only").
   */
  public startWithQuestions(
    packId: string,
    packName: string,
    questions: readonly QuizQuestion[],
    vehicle: VehicleSpec,
    rng: () => number = Math.random,
    pace: DrivePace = 'normal'
  ): void {
    if (questions.length === 0) return;

    this.packId = packId;
    this.packName = packName;
    this.vehicle = vehicle;
    this.pace = pace;
    this.questionQueue = shuffleQuestions(questions, rng);
    this.totalQuestions = this.questionQueue.length;
    this.currentQuestionIndex = 0;

    this.score = 0;
    this.lives = MAX_LIVES;
    this.streak = 0;
    this.bestStreak = 0;
    this.correctCount = 0;
    this.wrongCount = 0;
    this.answers = [];

    this.worldSpeed = PACE_BASE_SPEED[pace];
    this.isSpeedingUp = false;
    this.turboSurge = 0;
    this.distanceTraveled = 0;
    this.activeGate = null;
    this.waveCounter = 0;
    this.elapsedPlayMs = 0;

    const first = this.questionQueue[0];
    this.laneCount = first.type === 'true-false' ? 2 : 3;
    this.currentLane = 1;
    const lanes = getLaneCenters(this.laneCount);
    this.carX = lanes[this.currentLane];
    this.carVelocityX = 0;
    this.carRoll = 0;

    this.setState(GameState.PLAYING);
    this.spawnNextGate();
  }

  public returnToLobby(): void {
    this.activeGate = null;
    this.isSpeedingUp = false;
    this.turboSurge = 0;
    this.worldSpeed = 14;
    this.laneCount = 3;
    this.currentLane = 1;
    this.carX = 0;
    this.carVelocityX = 0;
    this.carRoll = 0;
    this.setState(GameState.LOBBY);
  }

  public pause(): void {
    if (this.state === GameState.PLAYING) {
      this.isSpeedingUp = false;
      this.setState(GameState.PAUSED);
    }
  }

  public resume(): void {
    if (this.state === GameState.PAUSED) {
      this.setState(GameState.PLAYING);
    }
  }

  public setSpeedUp(active: boolean): void {
    if (this.state !== GameState.PLAYING) {
      this.isSpeedingUp = false;
      return;
    }
    this.isSpeedingUp = active;
  }

  public shiftLane(delta: -1 | 1): void {
    if (this.state !== GameState.PLAYING) return;
    const next = clamp(this.currentLane + delta, 0, this.laneCount - 1);
    if (next !== this.currentLane) {
      this.currentLane = next;
      this.callbacks.onLaneShift?.(next);
    }
  }

  public setLane(laneIndex: number): void {
    if (this.state !== GameState.PLAYING) return;
    const next = clamp(laneIndex, 0, this.laneCount - 1);
    if (next !== this.currentLane) {
      this.currentLane = next;
      this.callbacks.onLaneShift?.(next);
    }
  }

  public update(rawDt: number): void {
    const dt = clamp(rawDt, 0, 0.05);

    if (this.state === GameState.LOBBY || this.state === GameState.FINISHED) {
      this.worldSpeed = damp(this.worldSpeed, 14, 3, dt);
      this.distanceTraveled += this.worldSpeed * dt;
      this.carX = damp(this.carX, 0, 6, dt);
      this.carVelocityX = 0;
      this.carRoll = damp(this.carRoll, 0, 8, dt);
      return;
    }

    if (this.state === GameState.PAUSED) {
      return;
    }

    this.elapsedPlayMs += dt * 1000;
    this.turboSurge = Math.max(0, this.turboSurge - dt * 1.15);

    const baseCruise = PACE_BASE_SPEED[this.pace];
    const maxCruise = baseCruise + 9;
    const targetCruise = Math.min(maxCruise, baseCruise + this.streak * STREAK_SPEED_STEP);
    const gasBonus = this.isSpeedingUp ? GAS_BOOST_SPEED_BONUS : 0;
    const targetSpeed = targetCruise + gasBonus + this.turboSurge * TURBO_SURGE_BONUS;
    this.worldSpeed = damp(this.worldSpeed, targetSpeed, this.isSpeedingUp ? 9.5 : 5.5, dt);
    this.distanceTraveled += this.worldSpeed * dt;

    const lanes = getLaneCenters(this.laneCount);
    const targetX = lanes[clamp(this.currentLane, 0, lanes.length - 1)];
    const prevX = this.carX;
    const lambda = this.vehicle?.handlingLambda ?? 14.0;
    this.carX = damp(this.carX, targetX, lambda, dt);
    this.carVelocityX = dt > 0.0001 ? (this.carX - prevX) / dt : 0;
    const targetRoll = clamp(-this.carVelocityX * 0.016, -0.22, 0.22);
    this.carRoll = damp(this.carRoll, targetRoll, 12, dt);

    if (this.activeGate) {
      this.activeGate.z += this.worldSpeed * dt;

      if (!this.activeGate.resolved && this.activeGate.z >= this.activeGate.resolveZ) {
        this.resolveActiveGate();
      }

      if (this.activeGate && this.activeGate.z >= GATE_DESPAWN_Z) {
        this.activeGate = null;
        if (this.state === GameState.PLAYING) {
          this.nextWaveDelay = INTER_WAVE_GAP_SEC;
          this.prepareNextLaneCount();
        }
      }
    } else if (this.state === GameState.PLAYING) {
      this.nextWaveDelay -= dt;
      if (this.nextWaveDelay <= 0) {
        this.spawnNextGate();
      }
    }
  }

  public getSnapshot(): GameSnapshot {
    const laneXs = getLaneCenters(this.laneCount);
    const upcomingQuestion =
      this.activeGate?.question ?? this.questionQueue[this.currentQuestionIndex] ?? null;

    return {
      state: this.state,
      score: Math.round(this.score),
      lives: this.lives,
      maxLives: MAX_LIVES,
      streak: this.streak,
      bestStreak: this.bestStreak,
      speedKmh: Math.round(this.worldSpeed * 5.2),
      isSpeedingUp: this.isSpeedingUp,
      turboSurge: this.turboSurge,
      carX: this.carX,
      carVelocityX: this.carVelocityX,
      carRoll: this.carRoll,
      currentLane: this.currentLane,
      laneCount: this.laneCount,
      laneXs,
      distanceTraveled: this.distanceTraveled,
      questionIndex: Math.min(
        this.currentQuestionIndex + (this.activeGate && !this.activeGate.resolved ? 1 : 0),
        this.totalQuestions
      ),
      totalQuestions: this.totalQuestions,
      activeGate: this.activeGate,
      upcomingQuestion,
    };
  }

  private prepareNextLaneCount(): void {
    const nextQ = this.questionQueue[this.currentQuestionIndex];
    if (!nextQ) return;
    const nextLaneCount: 2 | 3 = nextQ.type === 'true-false' ? 2 : 3;
    if (nextLaneCount !== this.laneCount) {
      this.laneCount = nextLaneCount;
      this.currentLane = this.carX >= 0 ? nextLaneCount - 1 : 0;
    }
  }

  private spawnNextGate(): void {
    const nextQ = this.questionQueue[this.currentQuestionIndex];
    if (!nextQ) {
      this.finishRun('completed');
      return;
    }

    const nextLaneCount: 2 | 3 = nextQ.type === 'true-false' ? 2 : 3;
    if (nextLaneCount !== this.laneCount) {
      this.laneCount = nextLaneCount;
      this.currentLane = clamp(this.currentLane, 0, nextLaneCount - 1);
    }

    const laneXs = getLaneCenters(this.laneCount);
    const spawnZ = -computeGateSpawnDistance(nextQ, this.pace);
    this.waveCounter += 1;
    this.gateShownAtMs = this.elapsedPlayMs;
    this.activeGate = {
      waveId: this.waveCounter,
      question: nextQ,
      laneCount: this.laneCount,
      laneXs,
      z: spawnZ,
      spawnZ,
      resolveZ: GATE_RESOLVE_Z,
      resolved: false,
      chosenLane: null,
      wasCorrect: null,
    };
  }

  private resolveActiveGate(): void {
    const gate = this.activeGate;
    if (!gate || gate.resolved) return;

    let chosenLane = 0;
    let bestDist = Infinity;
    gate.laneXs.forEach((lx, idx) => {
      const d = Math.abs(this.carX - lx);
      if (d < bestDist) {
        bestDist = d;
        chosenLane = idx;
      }
    });

    const isCorrect = chosenLane === gate.question.correctIndex;
    const responseTimeMs = Math.max(350, Math.round(this.elapsedPlayMs - this.gateShownAtMs));

    gate.resolved = true;
    gate.chosenLane = chosenLane;
    gate.wasCorrect = isCorrect;

    let pointsEarned = 0;
    if (isCorrect) {
      this.correctCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      const speedBonus = this.isSpeedingUp ? 20 : 0;
      pointsEarned = 100 + Math.min(4, this.streak - 1) * 25 + speedBonus;
      this.score += pointsEarned;
      this.turboSurge = 1;
    } else {
      this.wrongCount += 1;
      this.streak = 0;
      this.lives = Math.max(0, this.lives - 1);
      this.worldSpeed = Math.max(PACE_BASE_SPEED[this.pace] * 0.72, this.worldSpeed - 6);
    }

    this.answers.push({
      questionId: gate.question.id,
      question: gate.question,
      questionText: gate.question.text,
      category: gate.question.category,
      options: gate.question.options,
      chosenIndex: chosenLane,
      correctIndex: gate.question.correctIndex,
      isCorrect,
      responseTimeMs,
      pointsEarned,
      explanation: gate.question.explanation,
    });

    this.currentQuestionIndex += 1;

    this.callbacks.onAnswerResolved?.(
      {
        question: gate.question,
        chosenIndex: chosenLane,
        correctIndex: gate.question.correctIndex,
        isCorrect,
        pointsEarned,
        streak: this.streak,
      },
      this.carX
    );

    if (this.lives <= 0) {
      this.finishRun('out-of-lives');
    } else if (this.currentQuestionIndex >= this.totalQuestions) {
      this.finishRun('completed');
    }
  }

  private finishRun(reason: 'completed' | 'out-of-lives'): void {
    const answered = this.correctCount + this.wrongCount;
    const accuracy = answered > 0 ? Math.round((this.correctCount / answered) * 100) : 0;
    const avgResponseTimeMs =
      this.answers.length > 0
        ? Math.round(
            this.answers.reduce((sum, a) => sum + a.responseTimeMs, 0) /
              this.answers.length
          )
        : 0;

    const summary: RunSummary = {
      id: `run-${Date.now()}`,
      timestamp: new Date().toISOString(),
      packId: this.packId,
      packName: this.packName,
      vehicleId: this.vehicle?.id ?? 'rosso-corsa',
      score: Math.round(this.score),
      correctCount: this.correctCount,
      wrongCount: this.wrongCount,
      totalQuestions: this.totalQuestions,
      accuracy,
      bestStreak: this.bestStreak,
      avgResponseTimeMs,
      rank: computeRank(accuracy, reason === 'completed'),
      finishReason: reason,
      answers: [...this.answers],
    };

    this.setState(GameState.FINISHED);
    this.callbacks.onRunFinished?.(summary);
  }

  private setState(next: GameState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onStateChange?.(next);
  }
}
