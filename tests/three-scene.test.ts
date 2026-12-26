import { describe, expect, it } from 'vitest';
import { LANE_COLORS } from '../src/features/game/game-state';
import { HIGHWAY_THEMES } from '../src/features/game/themes';
import { buildSculptedGTCar } from '../src/features/game/three/car-builder';
import {
  computeSceneryCenterX,
  GATE_SIGN_TOP_Y,
  MOUNTAIN_CLEARANCE,
  ROAD_HALF_WIDTH,
  ROAD_LENGTH,
  ROAD_TILE_STEP,
  ROAD_WIDTH,
} from '../src/features/game/three/scene-renderer';
import { wrapSignLines } from '../src/features/game/three/textures';
import { VEHICLES } from '../src/features/game/vehicles';
import { BUILTIN_QUIZ_PACKS } from '../src/features/quiz';

describe('3D scene & highway signboard invariants', () => {
  it('builds the fallback GT coupe with 4 YXZ wheels, 2 flames, and clean dispose()', () => {
    for (const vehicle of VEHICLES) {
      const rig = buildSculptedGTCar(vehicle);
      expect(rig.wheels).toHaveLength(4);
      expect(rig.flames).toHaveLength(2);
      for (const wheel of rig.wheels) {
        expect(wheel.rotation.order).toBe('YXZ');
      }
      expect(rig.bodyGroup.children.length).toBeGreaterThanOrEqual(12);
      expect(() => rig.dispose()).not.toThrow();
    }
  });

  it('ships Road Rules & Signs first, 3 themes, and lane colours that never mean right/wrong', () => {
    expect(BUILTIN_QUIZ_PACKS[0].id).toBe('road-rules');
    expect(BUILTIN_QUIZ_PACKS[0].questions.length).toBeGreaterThanOrEqual(10);
    expect(HIGHWAY_THEMES.map((t) => t.id)).toEqual(['sunset', 'midnight', 'canyon']);
    expect(LANE_COLORS).toHaveLength(3);
    for (const reserved of ['#10b981', '#f43f5e']) {
      expect(LANE_COLORS).not.toContain(reserved);
    }
  });

  it('keeps every mesa clear of the highway and the road scroll locked 1:1', () => {
    expect(ROAD_HALF_WIDTH).toBe(ROAD_WIDTH / 2);
    expect(MOUNTAIN_CLEARANCE).toBeGreaterThanOrEqual(12);
    expect(ROAD_TILE_STEP).toBeCloseTo(16 / ROAD_LENGTH, 8);
    expect(GATE_SIGN_TOP_Y).toBeGreaterThan(3);
    expect(GATE_SIGN_TOP_Y).toBeLessThan(4.5);

    for (const side of [-1, 1] as const) {
      for (const radius of [5, 11, 18, 26, 40]) {
        for (const extra of [0, 4, 15]) {
          const centerX = computeSceneryCenterX(side, radius, extra);
          expect(Math.sign(centerX)).toBe(side);
          expect(Math.abs(centerX) - radius).toBeGreaterThanOrEqual(ROAD_HALF_WIDTH + MOUNTAIN_CLEARANCE);
        }
      }
    }
  });

  it('wraps 3D gantry answer billboard text cleanly without losing words', () => {
    expect(wrapSignLines('Octagon (8 sides)', 16, 2)).toEqual(['Octagon (8', 'sides)']);
    expect(wrapSignLines('No overtaking either side', 16, 2)).toEqual([
      'No overtaking',
      'either side',
    ]);
    expect(wrapSignLines('requestAnimationFrame', 16, 2)).toEqual(['requestAnimationFrame']);
  });
});
