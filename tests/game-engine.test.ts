import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeGateSpawnDistance,
  computeReadTimeSec,
  GameEngine,
  GATE_MAX_DISTANCE,
  GATE_MIN_DISTANCE,
  GATE_RESOLVE_Z,
} from '../src/features/game/game-engine';
import { computeRank, GameState, getLaneCenters, RunSummary } from '../src/features/game/game-state';
import {
  buildRunCsv,
  escapeCsvField,
  getBestScoreForPack,
  saveRunSummary,
} from '../src/features/game/run-history';
import { VEHICLES } from '../src/features/game/vehicles';
import { QuizPack } from '../src/features/quiz/types';

const TEST_PACK: QuizPack = {
  id: 'test-pack',
  name: 'Test Sprint',
  shortName: 'Test',
  description: 'Deterministic unit-test quiz pack',
  accentColor: '#ff4d1c',
  icon: 'code',
  questions: [
    {
      id: 'q1',
      text: 'Which lane is correct for question one?',
      type: 'multiple-choice',
      options: ['Lane A', 'Lane B', 'Lane C'],
      correctIndex: 0,
      category: 'Test',
      difficulty: 'easy',
      explanation: 'Lane A is index 0.',
    },
    {
      id: 'q2',
      text: 'True or false test question number two?',
      type: 'true-false',
      options: ['FALSE', 'TRUE'],
      correctIndex: 1,
      category: 'Test',
      difficulty: 'easy',
      explanation: 'TRUE is index 1.',
    },
    {
      id: 'q3',
      text: 'Final question in the three-question test pack?',
      type: 'multiple-choice',
      options: ['Alpha', 'Beta', 'Gamma'],
      correctIndex: 2,
      category: 'Test',
      difficulty: 'medium',
      explanation: 'Gamma is index 2.',
    },
  ],
};

// Identity shuffle rng so Fisher-Yates stays predictable
const FIXED_RNG = () => 0.99;

function stepUntilGateResolves(engine: GameEngine, maxSteps = 500): void {
  const initialWaveId = engine.getSnapshot().activeGate?.waveId;
  for (let i = 0; i < maxSteps; i++) {
    engine.update(0.05);
    const snap = engine.getSnapshot();
    if (snap.state === GameState.FINISHED) return;
    if (!snap.activeGate || snap.activeGate.waveId !== initialWaveId || snap.activeGate.resolved) {
      return;
    }
  }
}

function stepUntilNextGateSpawns(engine: GameEngine, prevWaveId: number, maxSteps = 200): void {
  for (let i = 0; i < maxSteps; i++) {
    engine.update(0.05);
    const snap = engine.getSnapshot();
    if (snap.state === GameState.FINISHED) return;
    if (snap.activeGate && snap.activeGate.waveId !== prevWaveId) return;
  }
}

describe('GameEngine focused quiz-racer mechanics', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('launches straight into PLAYING with an active gate and freezes cleanly on pause()', () => {
    const engine = new GameEngine();
    expect(engine.getState()).toBe(GameState.LOBBY);

    engine.startRun(TEST_PACK, VEHICLES[0], FIXED_RNG);
    expect(engine.getState()).toBe(GameState.PLAYING);
    const startSnap = engine.getSnapshot();
    expect(startSnap.activeGate).not.toBeNull();
    expect(startSnap.totalQuestions).toBe(3);

    engine.update(0.05);
    const zBeforePause = engine.getSnapshot().activeGate!.z;
    const distBeforePause = engine.getSnapshot().distanceTraveled;

    engine.pause();
    expect(engine.getState()).toBe(GameState.PAUSED);

    engine.update(0.05);
    engine.update(0.05);
    expect(engine.getSnapshot().activeGate!.z).toBe(zBeforePause);
    expect(engine.getSnapshot().distanceTraveled).toBe(distBeforePause);

    engine.resume();
    expect(engine.getState()).toBe(GameState.PLAYING);
    engine.update(0.05);
    expect(engine.getSnapshot().activeGate!.z).toBeGreaterThan(zBeforePause);
  });

  it('accelerates when holding Gas (setSpeedUp), grants +20 speed bonus, and clears gas on pause', () => {
    const onAnswerResolved = vi.fn();
    const engine = new GameEngine({ onAnswerResolved });
    engine.startRun(TEST_PACK, VEHICLES[0], FIXED_RNG);

    const cruiseSpeed = engine.getSnapshot().speedKmh;
    const gate = engine.getSnapshot().activeGate!;
    engine.setLane(gate.question.correctIndex);
    engine.setSpeedUp(true);

    for (let i = 0; i < 12; i++) engine.update(0.05);
    expect(engine.getSnapshot().isSpeedingUp).toBe(true);
    expect(engine.getSnapshot().speedKmh).toBeGreaterThan(cruiseSpeed + 60);

    stepUntilGateResolves(engine);
    expect(onAnswerResolved).toHaveBeenCalledTimes(1);
    expect(onAnswerResolved.mock.calls[0][0].pointsEarned).toBe(120); // 100 base + 20 speed bonus

    engine.pause();
    expect(engine.getSnapshot().isSpeedingUp).toBe(false);
  });

  it('clamps lane shifting, rewards streaks & turboSurge, and finishes with S rank on 100% accuracy', () => {
    const onRunFinished = vi.fn();
    const engine = new GameEngine({ onRunFinished });
    engine.startRun(TEST_PACK, VEHICLES[0], FIXED_RNG);

    // Clamp checks
    engine.shiftLane(-1);
    engine.shiftLane(-1);
    expect(engine.getSnapshot().currentLane).toBe(0);

    for (let q = 0; q < TEST_PACK.questions.length; q++) {
      const gate = engine.getSnapshot().activeGate!;
      expect(gate).not.toBeNull();
      engine.setLane(gate.question.correctIndex);

      // Let steering converge before reaching resolveZ
      for (let s = 0; s < 16; s++) engine.update(0.04);
      stepUntilGateResolves(engine);

      if (q < TEST_PACK.questions.length - 1) {
        expect(engine.getSnapshot().turboSurge).toBeGreaterThan(0.5);
        stepUntilNextGateSpawns(engine, gate.waveId);
      }
    }

    expect(engine.getState()).toBe(GameState.FINISHED);
    expect(onRunFinished).toHaveBeenCalledTimes(1);

    const summary: RunSummary = onRunFinished.mock.calls[0][0];
    expect(summary.finishReason).toBe('completed');
    expect(summary.correctCount).toBe(3);
    expect(summary.wrongCount).toBe(0);
    expect(summary.accuracy).toBe(100);
    expect(summary.bestStreak).toBe(3);
    expect(summary.rank).toBe('S');
    expect(summary.score).toBe(100 + 125 + 150);
  });

  it('deducts lives on wrong gates and ends with out-of-lives after 3 misses', () => {
    const onRunFinished = vi.fn();
    const engine = new GameEngine({ onRunFinished });
    engine.startRun(TEST_PACK, VEHICLES[1], FIXED_RNG);

    for (let q = 0; q < 3; q++) {
      const gate = engine.getSnapshot().activeGate!;
      const wrongLane = (gate.question.correctIndex + 1) % gate.laneCount;
      engine.setLane(wrongLane);
      for (let s = 0; s < 16; s++) engine.update(0.04);
      stepUntilGateResolves(engine);

      if (q < 2) {
        stepUntilNextGateSpawns(engine, gate.waveId);
      }
    }

    expect(engine.getState()).toBe(GameState.FINISHED);
    const summary: RunSummary = onRunFinished.mock.calls[0][0];
    expect(summary.finishReason).toBe('out-of-lives');
    expect(summary.wrongCount).toBe(3);
    expect(summary.score).toBe(0);
    expect(summary.rank).toBe('C');
    expect(GATE_RESOLVE_Z).toBeGreaterThan(0);
  });

  it('supports Relaxed vs Turbo pace and focused Retry-Missed custom subsets', () => {
    const relaxedEngine = new GameEngine();
    relaxedEngine.startRun(TEST_PACK, VEHICLES[0], FIXED_RNG, 'relaxed');
    const turboEngine = new GameEngine();
    turboEngine.startRun(TEST_PACK, VEHICLES[0], FIXED_RNG, 'turbo');

    expect(turboEngine.getSnapshot().speedKmh).toBeGreaterThan(
      relaxedEngine.getSnapshot().speedKmh + 50
    );

    const drillEngine = new GameEngine();
    drillEngine.startWithQuestions(
      'drill',
      'Missed Drill',
      [TEST_PACK.questions[1]],
      VEHICLES[0],
      FIXED_RNG,
      'relaxed'
    );
    expect(drillEngine.getSnapshot().totalQuestions).toBe(1);
    expect(drillEngine.getSnapshot().laneCount).toBe(2);
  });

  it('gives longer questions and Relaxed pace more reading time, within the visible road', () => {
    const short = TEST_PACK.questions[1];
    const long = {
      ...TEST_PACK.questions[0],
      text: 'When two vehicles reach an uncontrolled four-way intersection at exactly the same time, which driver should normally yield to the other?',
      options: ['The driver on the left', 'The driver on the right', 'Whoever is driving faster'] as [string, string, string],
    };

    expect(computeReadTimeSec(long, 'normal')).toBeGreaterThan(computeReadTimeSec(short, 'normal') + 2);
    expect(computeReadTimeSec(short, 'relaxed')).toBeGreaterThan(computeReadTimeSec(short, 'normal'));
    expect(computeReadTimeSec(short, 'turbo')).toBeLessThan(computeReadTimeSec(short, 'normal'));

    for (const pace of ['relaxed', 'normal', 'turbo'] as const) {
      for (const q of [short, long]) {
        const d = computeGateSpawnDistance(q, pace);
        expect(d).toBeGreaterThanOrEqual(GATE_MIN_DISTANCE);
        expect(d).toBeLessThanOrEqual(GATE_MAX_DISTANCE);
      }
    }

    const engine = new GameEngine();
    engine.startWithQuestions('t', 'T', [long], VEHICLES[0], FIXED_RNG, 'normal');
    const gate = engine.getSnapshot().activeGate!;
    expect(gate.spawnZ).toBeCloseTo(-computeGateSpawnDistance(long, 'normal'), 5);
  });

  it('computes symmetric lane centers, ranks, personal bests, and safe RFC-4180 CSV exports', () => {
    expect(getLaneCenters(2)).toEqual([-2.75, 2.75]);
    expect(getLaneCenters(3)).toEqual([-3.55, 0, 3.55]);
    expect(computeRank(95, true)).toBe('S');
    expect(computeRank(95, false)).toBe('A');
    expect(computeRank(78, true)).toBe('A');
    expect(computeRank(60, true)).toBe('B');
    expect(computeRank(40, true)).toBe('C');

    // Formula-injection neutralization & comma/quote quoting
    expect(escapeCsvField('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvField('Hello, "World"')).toBe('"Hello, ""World"""');

    const mockSummary: RunSummary = {
      id: 'run-1',
      timestamp: '2026-12-26T00:00:00.000Z',
      packId: 'web-turbo',
      packName: 'Web & JS Turbo',
      vehicleId: 'solaris-gt',
      score: 450,
      correctCount: 4,
      wrongCount: 1,
      totalQuestions: 5,
      accuracy: 80,
      bestStreak: 3,
      avgResponseTimeMs: 2100,
      rank: 'A',
      finishReason: 'completed',
      answers: [
        {
          questionId: 'q1',
          question: TEST_PACK.questions[0],
          questionText: 'What does typeof null return?',
          category: 'Web & JS',
          options: ['"null"', '"object"', '"undefined"'],
          chosenIndex: 1,
          correctIndex: 1,
          isCorrect: true,
          responseTimeMs: 1800,
          pointsEarned: 100,
          explanation: 'typeof null returns "object".',
        },
      ],
    };

    expect(saveRunSummary(mockSummary).isNewBest).toBe(true);
    expect(getBestScoreForPack('web-turbo')).toBe(450);
    expect(saveRunSummary({ ...mockSummary, id: 'run-2', score: 300 }).isNewBest).toBe(false);

    const csv = buildRunCsv(mockSummary);
    expect(csv).toContain('Question #,Category,Question');
    expect(csv).toContain('""object""');
  });
});
