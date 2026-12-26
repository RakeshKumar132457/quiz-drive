import { HighwayTheme } from '../themes';
import { VehicleSpec } from '../vehicles';
import { QuizDriveRenderer, RenderFrameState } from './renderer-types';

/**
 * Lightweight 2D Canvas fallback renderer supporting all 3 themes & Front/Chase views.
 */
export class FallbackCanvasRenderer implements QuizDriveRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private vehicle: VehicleSpec;
  private theme: HighwayTheme;

  constructor(
    container: HTMLElement,
    initialVehicle: VehicleSpec,
    initialTheme: HighwayTheme
  ) {
    this.vehicle = initialVehicle;
    this.theme = initialTheme;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'qd-webgl-canvas';
    this.ctx = this.canvas.getContext('2d');
    container.appendChild(this.canvas);
    this.resize(container.clientWidth || 960, container.clientHeight || 600);
  }

  public setVehicle(vehicle: VehicleSpec): void {
    this.vehicle = vehicle;
  }

  public setTheme(theme: HighwayTheme): void {
    this.theme = theme;
  }

  public setCameraPreset(): void {
    // Fallback renderer adapts automatically to state.cameraMode
  }

  public triggerFeedback(_isCorrect: boolean, _carX: number): void {
    // Visual feedback shown via HUD banner
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(320, width) * dpr;
    this.canvas.height = Math.max(240, height) * dpr;
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(state: RenderFrameState, _dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const w = this.canvas.clientWidth || 960;
    const h = this.canvas.clientHeight || 600;
    const horizonY = h * 0.42;

    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, this.theme.skyZenith);
    sky.addColorStop(0.55, this.theme.skyMid);
    sky.addColorStop(0.85, this.theme.skyCoral);
    sky.addColorStop(1, this.theme.skyHorizon);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    ctx.fillStyle = this.theme.sunTint;
    ctx.beginPath();
    ctx.arc(w / 2, horizonY - 12, Math.min(w, h) * 0.085, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = this.theme.groundColor;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    const shift = state.cameraMode === 'hood' ? -(state.carX / 5.5) * (w * 0.16) : 0;
    const roadTopW = w * 0.14;
    const roadBotW = Math.min(w * 0.82, 760);
    ctx.fillStyle = this.theme.asphaltCenter;
    ctx.beginPath();
    ctx.moveTo(w / 2 - roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + shift + roadBotW / 2, h);
    ctx.lineTo(w / 2 + shift - roadBotW / 2, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = this.theme.shoulderColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2 - roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + shift - roadBotW / 2, h);
    ctx.moveTo(w / 2 + roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + shift + roadBotW / 2, h);
    ctx.stroke();

    if (state.activeGate) {
      const t = Math.max(
        0,
        Math.min(
          1,
          (state.activeGate.z - state.activeGate.spawnZ) /
            (state.activeGate.resolveZ - state.activeGate.spawnZ)
        )
      );
      const y = horizonY + Math.pow(t, 1.7) * (h - horizonY - 115);
      const span = roadTopW + Math.pow(t, 1.7) * (roadBotW - roadTopW);
      const cx = w / 2 + shift * Math.pow(t, 1.7);
      const laneW = span / state.activeGate.laneCount;

      state.activeGate.question.options.forEach((opt, idx) => {
        const bx = cx - span / 2 + idx * laneW + 4;
        ctx.fillStyle =
          idx === state.currentLane ? 'rgba(255, 183, 3, 0.35)' : 'rgba(18, 21, 38, 0.88)';
        ctx.fillRect(bx, y - 34, laneW - 8, 34);
        ctx.fillStyle = '#f4f7ff';
        ctx.font = '700 12px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(opt.slice(0, 18), bx + (laneW - 8) / 2, y - 13);
      });
    }

    if (state.cameraMode === 'hood') {
      // Hood & steering wheel cockpit silhouette
      ctx.fillStyle = this.vehicle.bodyColor;
      ctx.beginPath();
      ctx.moveTo(w * 0.25, h);
      ctx.quadraticCurveTo(w * 0.5, h - 78, w * 0.75, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#181a24';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(w * 0.5, h - 14, 54, Math.PI, 0);
      ctx.stroke();
    } else {
      const carScreenX = w / 2 + (state.carX / 5.5) * (roadBotW * 0.42);
      const carY = h - 78;
      ctx.fillStyle = this.vehicle.bodyColor;
      ctx.beginPath();
      ctx.roundRect(carScreenX - 36, carY - 18, 72, 34, 10);
      ctx.fill();
      ctx.fillStyle = '#ff2b4a';
      ctx.fillRect(carScreenX - 30, carY - 2, 60, 6);
    }
  }

  public dispose(): void {
    this.canvas.remove();
  }
}
