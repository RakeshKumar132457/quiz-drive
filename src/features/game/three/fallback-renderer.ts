import { LANE_COLORS } from '../game-state';
import { HighwayTheme } from '../themes';
import { VehicleSpec } from '../vehicles';
import { QuizDriveRenderer, RenderFrameState } from './renderer-types';

/**
 * Lightweight 2D Canvas fallback renderer for devices without WebGL. Draws a perspective
 * highway, the approaching gantry plates, and the car, and reports plate anchors so the
 * HTML answer labels track the road exactly like they do in 3D.
 */
export class FallbackCanvasRenderer implements QuizDriveRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private vehicle: VehicleSpec;
  private theme: HighwayTheme;

  constructor(container: HTMLElement, initialVehicle: VehicleSpec, initialTheme: HighwayTheme) {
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
    // The 2D fallback has a single fixed perspective.
  }

  public triggerFeedback(): void {
    // Right/wrong feedback is shown by the HUD flash + banner in fallback mode.
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(320, width) * dpr;
    this.canvas.height = Math.max(240, height) * dpr;
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(state: RenderFrameState): void {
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

    const roadTopW = w * 0.14;
    const roadBotW = Math.min(w * 0.82, 760);
    ctx.fillStyle = this.theme.asphaltCenter;
    ctx.beginPath();
    ctx.moveTo(w / 2 - roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + roadBotW / 2, h);
    ctx.lineTo(w / 2 - roadBotW / 2, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = this.theme.shoulderColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2 - roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 - roadBotW / 2, h);
    ctx.moveTo(w / 2 + roadTopW / 2, horizonY);
    ctx.lineTo(w / 2 + roadBotW / 2, h);
    ctx.stroke();

    const gate = state.activeGate;
    if (gate) {
      const t = Math.max(0, Math.min(1, (gate.z - gate.spawnZ) / (gate.resolveZ - gate.spawnZ)));
      const k = Math.pow(t, 1.7);
      const y = horizonY + k * (h - horizonY - 115);
      const span = roadTopW + k * (roadBotW - roadTopW);
      const laneW = span / gate.laneCount;
      const plateH = 14 + k * 34;

      for (let idx = 0; idx < gate.laneCount; idx++) {
        const bx = w / 2 - span / 2 + idx * laneW + 3;
        ctx.fillStyle = idx === state.currentLane ? 'rgba(255, 255, 255, 0.22)' : 'rgba(15, 19, 28, 0.92)';
        ctx.fillRect(bx, y - plateH, laneW - 6, plateH);
        ctx.fillStyle = LANE_COLORS[idx % LANE_COLORS.length];
        ctx.fillRect(bx, y - plateH, laneW - 6, Math.max(2, plateH * 0.14));
        if (k > 0.2) {
          ctx.fillStyle = '#f8fafc';
          ctx.font = `700 ${Math.round(10 + k * 5)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText((gate.question.options[idx] ?? '').slice(0, 18), bx + (laneW - 6) / 2, y - plateH * 0.35);
        }
      }
    }

    const carScreenX = w / 2 + (state.carX / 5.5) * (roadBotW * 0.42);
    const carY = h - 78;
    ctx.fillStyle = this.vehicle.bodyColor;
    ctx.beginPath();
    ctx.roundRect(carScreenX - 36, carY - 18, 72, 34, 10);
    ctx.fill();
    ctx.fillStyle = '#ff2b4a';
    ctx.fillRect(carScreenX - 30, carY - 2, 60, 6);
  }

  public dispose(): void {
    this.canvas.remove();
  }
}
