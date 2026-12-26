import { QuizQuestion } from '../quiz/types';

export enum GameState {
  LOBBY = 'LOBBY',
  PLAYING = 'PLAYING',
  PAUSED = 'PAUSED',
  FINISHED = 'FINISHED',
}

export type RankGrade = 'S' | 'A' | 'B' | 'C';
export type CameraViewMode = 'orbit' | 'chase';
export type DrivePace = 'relaxed' | 'normal' | 'turbo';

export interface ActiveGateWave {
  waveId: number;
  question: QuizQuestion;
  laneCount: 2 | 3;
  laneXs: number[];
  z: number;
  spawnZ: number;
  resolveZ: number;
  resolved: boolean;
  chosenLane: number | null;
  wasCorrect: boolean | null;
}

export interface AnswerLogEntry {
  questionId: string;
  question: QuizQuestion;
  questionText: string;
  category: string;
  options: readonly string[];
  chosenIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  responseTimeMs: number;
  pointsEarned: number;
  explanation: string;
}

export interface AnswerFeedbackEvent {
  question: QuizQuestion;
  chosenIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  pointsEarned: number;
  streak: number;
}

export interface RunSummary {
  id: string;
  timestamp: string;
  packId: string;
  packName: string;
  vehicleId: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  totalQuestions: number;
  accuracy: number;
  bestStreak: number;
  avgResponseTimeMs: number;
  rank: RankGrade;
  finishReason: 'completed' | 'out-of-lives';
  answers: AnswerLogEntry[];
}

export interface GameSnapshot {
  state: GameState;
  score: number;
  lives: number;
  maxLives: number;
  streak: number;
  bestStreak: number;
  speedKmh: number;
  isSpeedingUp: boolean;
  turboSurge: number;
  carX: number;
  carVelocityX: number;
  carRoll: number;
  currentLane: number;
  laneCount: 2 | 3;
  laneXs: number[];
  distanceTraveled: number;
  questionIndex: number;
  totalQuestions: number;
  activeGate: ActiveGateWave | null;
  upcomingQuestion: QuizQuestion | null;
}

export function getLaneCenters(laneCount: 2 | 3): number[] {
  return laneCount === 2 ? [-2.75, 2.75] : [-3.55, 0, 3.55];
}

/**
 * Lane identity colours shared by the 3D gantry plates, HTML answer labels, and touch pad.
 * Deliberately never green/red, which are reserved for right/wrong feedback.
 */
export const LANE_COLORS: readonly string[] = ['#3b82f6', '#a855f7', '#f59e0b'];

export function computeRank(accuracy: number, completed: boolean): RankGrade {
  if (completed && accuracy >= 90) return 'S';
  if (accuracy >= 75) return 'A';
  if (accuracy >= 55) return 'B';
  return 'C';
}
