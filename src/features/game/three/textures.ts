import * as THREE from 'three';

export interface AsphaltPalette {
  asphaltEdge: string;
  asphaltCenter: string;
  shoulderColor: string;
}

const DEFAULT_ASPHALT: AsphaltPalette = {
  asphaltEdge: '#1e1d2b',
  asphaltCenter: '#2b2a3e',
  shoulderColor: '#f59f00',
};

/**
 * Clean, stylized highway asphalt texture with crisp painted shoulder stripes
 * and subtle road surface grain — adapts cleanly to each highway theme.
 */
export function createHighwayAsphaltTexture(
  laneCount: 2 | 3,
  palette: AsphaltPalette = DEFAULT_ASPHALT
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const baseGrad = ctx.createLinearGradient(0, 0, 512, 0);
    baseGrad.addColorStop(0, palette.asphaltEdge);
    baseGrad.addColorStop(0.14, palette.asphaltCenter);
    baseGrad.addColorStop(0.5, palette.asphaltCenter);
    baseGrad.addColorStop(0.86, palette.asphaltCenter);
    baseGrad.addColorStop(1, palette.asphaltEdge);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle deterministic road grain
    ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
    for (let i = 0; i < 420; i++) {
      const x = (i * 97) % 512;
      const y = (i * 193) % 512;
      ctx.fillRect(x, y, 2, 3);
    }

    // Crisp painted shoulder stripes
    ctx.fillStyle = palette.shoulderColor;
    ctx.fillRect(16, 0, 10, 512);
    ctx.fillRect(486, 0, 10, 512);

    // Clean ivory dashed lane dividers
    ctx.fillStyle = 'rgba(248, 249, 250, 0.8)';
    const dividers = laneCount === 2 ? [256] : [176, 336];
    for (const dx of dividers) {
      for (let y = 20; y < 512; y += 128) {
        ctx.fillRect(dx - 4, y, 8, 66);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 16);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Stylized warm Horizon-Chase sunset sun disk with classic retro horizon slats.
 */
export function createSunsetSunTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    const grad = ctx.createLinearGradient(0, 64, 0, 448);
    grad.addColorStop(0, '#fff3bf');
    grad.addColorStop(0.45, '#ffbe0b');
    grad.addColorStop(0.8, '#fb5607');
    grad.addColorStop(1, '#e03131');

    ctx.save();
    ctx.beginPath();
    ctx.arc(256, 256, 198, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle atmospheric horizon bands on lower half
    ctx.globalCompositeOperation = 'destination-out';
    const bands = [
      { y: 312, h: 6 },
      { y: 344, h: 10 },
      { y: 378, h: 14 },
      { y: 414, h: 18 },
    ];
    for (const band of bands) {
      ctx.fillRect(0, band.y, 512, band.h);
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Soft elliptical ambient-occlusion shadow placed under the GT car chassis.
 */
export function createCarShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 22, 128, 128, 118);
    grad.addColorStop(0, 'rgba(5, 6, 14, 0.92)');
    grad.addColorStop(0.55, 'rgba(5, 6, 14, 0.62)');
    grad.addColorStop(1, 'rgba(5, 6, 14, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSparkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.45, 'rgba(255, 220, 130, 0.7)');
    grad.addColorStop(1, 'rgba(255, 140, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Word-wraps signboard answers cleanly up to maxLines without dropping middle words.
 */
export function wrapTextLines(
  text: string,
  maxCharsPerLine: number,
  maxLines: number = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!current) {
      current = word;
      continue;
    }
    const candidate = `${current} ${word}`;
    if (candidate.length <= maxCharsPerLine || lines.length >= maxLines - 1) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  const clamped = lines.slice(0, maxLines);
  const lastIdx = clamped.length - 1;
  if (clamped[lastIdx].length > maxCharsPerLine + 5) {
    clamped[lastIdx] = `${clamped[lastIdx].slice(0, maxCharsPerLine + 3).trimEnd()}…`;
  }
  return clamped;
}

/**
 * Renders a razor-sharp overhead highway answer signboard (non-bloomed off-white text
 * on deep slate highway sign plate with colored top bar & lane badge).
 */
export function createGateSignTexture(
  optionText: string,
  badgeLabel: string,
  accentHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep matte highway-sign slate background
    ctx.fillStyle = '#121526';
    ctx.fillRect(0, 0, 512, 256);

    // Top accent racing header strip
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 512, 18);

    // Subtle crisp frame border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 26, 492, 220);

    // Lane key pill badge
    ctx.fillStyle = accentHex;
    ctx.font = '800 32px "Orbitron", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, 256, 72);

    // Crisp off-white answer text (luminance < 0.95 so selective bloom never blurs it)
    const lines = wrapTextLines(optionText, 16, 2);
    const maxLineWidth = 448;
    let fontSize = lines.length === 1 ? 52 : 42;
    ctx.font = `700 ${fontSize}px "Space Grotesk", system-ui, sans-serif`;

    while (fontSize > 26) {
      ctx.font = `700 ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (widest <= maxLineWidth) break;
      fontSize -= 2;
    }

    ctx.fillStyle = '#edf2f7';
    const startY = lines.length === 1 ? 168 : 146;
    const lineHeight = fontSize + 10;
    lines.forEach((line, i) => {
      ctx.fillText(line, 256, startY + i * lineHeight, maxLineWidth);
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
