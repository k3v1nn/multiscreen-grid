import { describe, expect, it } from 'vitest';
import { distribute, type DistributionScreen, type DistributionTile } from '../src/core/distribute.js';
import { computeGrid, computeLayout, videoAreaInCell } from '../src/core/grid.js';

const screen = (
  id: string,
  width: number,
  height: number,
  primary = false,
): DistributionScreen => ({ id, width, height, primary });
const monitorSets = [
  [
    screen('main', 2180, 1220, true),
    screen('portrait-a', 1080, 1830),
    screen('portrait-b', 1080, 1830),
  ],
  [
    screen('main', 2180, 1220, true),
    screen('landscape-a', 1920, 1000),
    screen('landscape-b', 1920, 1000),
  ],
  [
    screen('main', 2180, 1220, true),
    screen('portrait', 1080, 1830),
    screen('landscape', 1920, 1000),
  ],
];
const tiles = (count: number): DistributionTile[] =>
  Array.from({ length: count }, (_, index) => ({ id: String(index) }));

function required<T>(value: T | undefined): T {
  expect(value).toBeDefined();
  if (value === undefined) throw new Error('Missing test value');
  return value;
}

function countsFor(
  result: ReadonlyMap<string, { ids: string[] }>,
  screens: readonly DistributionScreen[],
) {
  return screens.map((item) => required(result.get(item.id)).ids.length);
}

function assertCovered(
  result: ReadonlyMap<
    string,
    { ids: string[]; layout: { width: number; height: number; gap: number } }
  >,
  screens: readonly DistributionScreen[],
) {
  for (const item of screens) {
    const assignment = required(result.get(item.id));
    if (!assignment.ids.length) continue;
    const featured = new Set<string>();
    const layout = computeLayout({
      ids: assignment.ids,
      featured,
      width: assignment.layout.width,
      height: assignment.layout.height,
      gap: assignment.layout.gap,
    });
    expect(layout.map((tile) => tile.id)).toEqual(assignment.ids);
    expect(layout).toHaveLength(assignment.ids.length);
    const coverage = layout.reduce((area, tile) => area + tile.width * tile.height, 0);
    expect(coverage / (item.width * item.height)).toBeGreaterThanOrEqual(0.95);
  }
}

describe('distribute', () => {
  for (const screens of monitorSets) {
    for (let count = 1; count <= 12; count += 1) {
      it(`distribui ${count} quadros sem lacunas entre ${screens.map(({ id }) => id).join(', ')}`, () => {
        const result = distribute(tiles(count), screens, { gap: 1 });
        expect(countsFor(result, screens).reduce((sum, value) => sum + value, 0)).toBe(count);
        expect([...result.values()].flatMap((part) => part.ids).sort()).toEqual(
          tiles(count)
            .map((tile) => tile.id)
            .sort(),
        );
        for (const part of result.values()) expect(part.layout.ids).toEqual(part.ids);
        assertCovered(result, screens);
        if (count === 6) expect(countsFor(result, screens)).toEqual([2, 2, 2]);
      });
    }
  }
  it('maximiza a menor área de vídeo antes do equilíbrio e da proporção', () => {
    const screens = [screen('main', 3840, 2160, true), screen('extra', 1280, 720)];
    const count = 8;
    const result = distribute(tiles(count), screens, { gap: 1 });
    const areaFor = (index: number, assigned: number) =>
      assigned === 0
        ? Number.POSITIVE_INFINITY
        : computeGrid(assigned, screens[index]?.width ?? 0, screens[index]?.height ?? 0, 1)
            .videoArea;
    const currentCounts = countsFor(result, screens);
    const currentMinimum = Math.min(
      ...currentCounts.map((assigned, index) => areaFor(index, assigned)),
    );
    const averageScreenAreaPerTile =
      screens.reduce((sum, item) => sum + item.width * item.height, 0) / count;
    let optimum = 0;
    for (let mainCount = 0; mainCount <= count; mainCount += 1) {
      const extraCount = count - mainCount;
      const extraArea = areaFor(1, extraCount === 0 ? 1 : extraCount);
      const primaryLead = mainCount - Math.max(0, extraCount + 1);
      if (primaryLead > 0 && extraArea >= 0.55 * averageScreenAreaPerTile) continue;
      optimum = Math.max(optimum, Math.min(areaFor(0, mainCount), areaFor(1, extraCount)));
    }
    expect(currentMinimum).toBeCloseTo(optimum, 6);
  });

  it('equilibra 6 quadros em telas iguais antes de preservar donos antigos', () => {
    const screens = [
      screen('main', 200, 100, true),
      screen('large-a', 1920, 1080),
      screen('large-b', 1920, 1080),
    ];
    const previous = new Map([
      [
        'main',
        {
          ids: ['0'],
          layout: { ids: ['0'], featured: new Set<string>(), width: 200, height: 100, gap: 1 },
        },
      ],
      [
        'large-a',
        {
          ids: ['1', '2', '3', '4', '5'],
          layout: {
            ids: ['1', '2', '3', '4', '5'],
            featured: new Set<string>(),
            width: 1920,
            height: 1080,
            gap: 1,
          },
        },
      ],
      [
        'large-b',
        {
          ids: [],
          layout: { ids: [], featured: new Set<string>(), width: 1920, height: 1080, gap: 1 },
        },
      ],
    ]);
    const result = distribute(tiles(6), screens, { gap: 1, previous });
    expect(countsFor(result, screens)).toEqual([1, 3, 2]);
  });

  it('permite priorizar o principal somente quando a lateral fica abaixo do limiar relativo', () => {
    const screens = [
      screen('main', 3840, 2160, true),
      screen('portrait-a', 1080, 1830),
      screen('portrait-b', 1080, 1830),
    ];
    const defaultMode = distribute(tiles(6), screens, { gap: 1 });
    expect(countsFor(defaultMode, screens)).toEqual([4, 1, 1]);
    const sideArea = computeGrid(1, 1080, 1830, 1).videoArea;
    const mainArea = computeGrid(4, 3840, 2160, 1).videoArea;
    const averageArea = (mainArea * 4 + sideArea * 2) / 6;
    expect(sideArea).toBeLessThan(0.55 * averageArea);

    const stricterFloor = distribute(tiles(6), screens, { gap: 1, minRelativeArea: 0.2 });
    expect(countsFor(stricterFloor, screens)).toEqual([2, 2, 2]);
  });

  it('mantém featured e fixados no principal e marca o layout com os quadros forçados', () => {
    const input = tiles(8).map((tile, index) => ({
      ...tile,
      featured: index === 6,
      pinned: index === 7,
    }));
    const screens = [screen('extra', 1920, 1080), screen('main', 1920, 1080, true)];
    const result = distribute(input, screens, { gap: 1 });
    expect([...result.keys()][0]).toBe('main');
    expect(required(result.get('main')).ids).toEqual(expect.arrayContaining(['6', '7']));
    expect(required(result.get('main')).layout.featured).toEqual(new Set(['6', '7']));
  });

  it('não deixa um featured derrubar a menor área visual abaixo de 55% da média', () => {
    const screens = required(monitorSets[0]);
    const input = tiles(12).map((tile, index) => ({ ...tile, featured: index === 0 }));
    const result = distribute(input, screens, { gap: 1 });
    expect(required(result.get('main')).ids).toContain('0');
    const areas = [...result.entries()].flatMap(([screenId, part]) => {
      const selected = new Set(part.layout.featured);
      if (screenId === 'main' && selected.size === 0 && part.ids.length >= 4) {
        const first = part.ids[0];
        if (first !== undefined) selected.add(first);
      }
      const layout = computeLayout({
        ids: part.ids,
        featured: selected,
        width: part.layout.width,
        height: part.layout.height,
        gap: 1,
      });
      return layout.map((tile) => videoAreaInCell(tile.width, tile.height));
    });
    const average = areas.reduce((sum, area) => sum + area, 0) / areas.length;
    expect(Math.min(...areas)).toBeGreaterThanOrEqual(0.55 * average);
  });

  it('preserva donos anteriores depois de área, equilíbrio e proporcionalidade', () => {
    const screens = [screen('main', 1920, 1080, true), screen('extra', 1920, 1080)];
    let previous = distribute(tiles(1), screens, { gap: 1 });
    for (let count = 2; count <= 12; count += 1) {
      const next = distribute(tiles(count), screens, { gap: 1, previous });
      const mandatoryMoves = [...previous].reduce(
        (sum, [id, part]) => sum + Math.max(0, part.ids.length - required(next.get(id)).ids.length),
        0,
      );
      const moves = [...previous].reduce(
        (sum, [id, part]) =>
          sum + part.ids.filter((tile) => !required(next.get(id)).ids.includes(tile)).length,
        0,
      );
      expect(moves).toBe(mandatoryMoves);
      previous = next;
    }
  });

  it('lida com nenhuma transmissão, telas inválidas e áreas úteis reportadas', () => {
    expect(required(distribute([], required(monitorSets[0])).get('main')).ids).toEqual([]);
    expect(distribute(tiles(3), [screen('zero', 0, 0), screen('negative', 10, -1)])).toEqual(
      new Map(),
    );
    const result = distribute(tiles(3), [
      { ...screen('main', 3840, 2160, true), availWidth: 800, availHeight: 600 },
      screen('ignored', 0, 0),
    ]);
    expect(result.size).toBe(1);
    expect(required(result.get('main')).layout).toMatchObject({ width: 800, height: 600 });
  });

  it('processa mais quadros e monitores sem enumeração exponencial', () => {
    const result = distribute(
      tiles(60),
      Array.from({ length: 8 }, (_, index) => screen(String(index), 1920, 1080, index === 0)),
    );
    expect([...result.values()].flatMap((part) => part.ids)).toHaveLength(60);
  });
});
