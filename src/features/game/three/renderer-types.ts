import { ActiveGateWave, CameraViewMode } from '../game-state';
import { HighwayTheme } from '../themes';
import { VehicleSpec } from '../vehicles';

export interface RenderFrameState {
  carX: number;
  carRoll: number;
  speedKmh: number;
  isSpeedingUp: boolean;
  turboSurge: number;
  laneCount: 2 | 3;
  currentLane: number;
  laneXs: number[];
  activeGate: ActiveGateWave | null;
  distanceTraveled: number;
  isPlaying: boolean;
  isPaused: boolean;
}

/** 'showcase' is the lobby turntable angle; driving uses one of the CameraViewModes. */
export type CameraPreset = CameraViewMode | 'showcase';

export interface QuizDriveRenderer {
  setVehicle: (vehicle: VehicleSpec) => void;
  setTheme: (theme: HighwayTheme) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  triggerFeedback: (isCorrect: boolean, carX: number) => void;
  render: (state: RenderFrameState, dt: number) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}
