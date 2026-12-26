import { describe, expect, it } from 'vitest';
import { HIGHWAY_THEMES } from '../src/features/game/themes';
import { buildSculptedGTCar } from '../src/features/game/three/car-builder';
import {
  computeSceneryCenterX,
  MOUNTAIN_CLEARANCE,
  ROAD_HALF_WIDTH,
  ROAD_LENGTH,
  ROAD_TILE_STEP,
  ROAD_WIDTH,
} from '../src/features/game/three/scene-renderer';
import { wrapTextLines } from '../src/features/game/three/textures';
import { VEHICLES } from '../src/features/game/vehicles';
import { BUILTIN_QUIZ_PACKS } from '../src/features/quiz';

describe('3D Sculpted GT Car, Cockpit, Themes & Highway Invariants', () => {
  it('builds a sculpted GT coupe with 4 YXZ wheels, cockpit steering wheel, and clean dispose()', () => {
    for (const vehicle of VEHICLES) {
      const rig = buildSculptedGTCar(vehicle);
      expect(rig.wheels).toHaveLength(4);
      expect(rig.flames).toHaveLength(2);
      expect(rig.cockpitGroup.children.length).toBeGreaterThanOrEqual(5);
      expect(rig.steeringWheel.children.length).toBeGreaterThanOrEqual(4);
      expect(rig.exteriorCabinGroup.children.length).toBeGreaterThanOrEqual(2);
      for (const wheel of rig.wheels) {
        expect(wheel.rotation.order).toBe('YXZ');
      }
      expect(rig.bodyGroup.children.length).toBeGreaterThanOrEqual(12);
      expect(() => rig.dispose()).not.toThrow();
    }
  });

  it('ships Road Rules & Signs as flagship pack #1 and 3 distinct highway themes', () => {
    expect(BUILTIN_QUIZ_PACKS[0].id).toBe('road-rules');
    expect(BUILTIN_QUIZ_PACKS[0].questions.length).toBeGreaterThanOrEqual(10);
    expect(HIGHWAY_THEMES.map((t) => t.id)).toEqual(['sunset', 'midnight', 'canyon']);
  });

  it('mathematically prevents mountains and mesas from ever clipping onto the highway', () => {
    expect(ROAD_HALF_WIDTH).toBe(ROAD_WIDTH / 2);
    expect(MOUNTAIN_CLEARANCE).toBeGreaterThanOrEqual(12);

    const testRadii = [5, 11, 18, 26, 40];
    const testExtras = [0, 4, 15];

    for (const side of [-1, 1] as const) {
      for (const radius of testRadii) {
        for (const extra of testExtras) {
          const centerX = computeSceneryCenterX(side, radius, extra);
          expect(Math.sign(centerX)).toBe(side);
          // Distance from closest terrain base edge to highway edge must be >= MOUNTAIN_CLEARANCE
          const closestEdgeAbsX = Math.abs(centerX) - radius;
          expect(closestEdgeAbsX).toBeGreaterThanOrEqual(ROAD_HALF_WIDTH + MOUNTAIN_CLEARANCE);
        }
      }
    }
  });

  it('locks asphalt texture scroll rate 1:1 with road length and wraps gate text cleanly', () => {
    expect(ROAD_TILE_STEP).toBeCloseTo(16 / ROAD_LENGTH, 8);

    expect(wrapTextLines('requestAnimationFrame', 16, 2)).toEqual(['requestAnimationFrame']);
    expect(wrapTextLines('24h of Le Mans', 10, 2)).toEqual(['24h of Le', 'Mans']);
    expect(wrapTextLines('One Two Three Four Five', 12, 2).length).toBe(2);
  });
});
