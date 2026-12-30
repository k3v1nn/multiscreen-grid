import { describe, expect, it } from 'vitest';

import { computeGrid, computeLayout } from '../src/core/grid.js';

const gap = 1;
const stages = [
  { width: 2180, height: 1220 },
  { width: 1080, height: 1830 },
  { width: 1920, height: 1000 },
  { width: 3840, height: 2160 },
] as const;

function bruteForceBestArea(count: number, width: number, height: number, tileGap: number): number {
  let bestArea = 0;
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const cellWidth = (width - tileGap * (columns - 1)) / columns;
    const cellHeight = (height - tileGap * (rows - 1)) / rows;
    const videoWidth = Math.min(cellWidth, cellHeight * (16 / 9));
    bestArea = Math.max(bestArea, videoWidth * (videoWidth / (16 / 9)));
  }
  return bestArea;
}

function overlaps(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  );
}

function assertFullCoverage(width: number, height: number, count: number, highlighted = false) {
  const ids = Array.from({ length: count }, (_, index) => `t${index}`);
  const layout = computeLayout({
    ids,
    featured: highlighted ? new Set(['t0']) : new Set(),
    width,
    height,
    gap,
  });
  expect(layout).toHaveLength(count);
  expect(layout.every((tile) => tile.width > 0 && tile.height > 0)).toBe(true);
  const covered = layout.reduce((area, tile) => area + tile.width * tile.height, 0);
  expect(covered / (width * height)).toBeGreaterThanOrEqual(0.95);
  for (const [index, tile] of layout.entries()) {
    expect(tile.x).toBeGreaterThanOrEqual(0);
    expect(tile.y).toBeGreaterThanOrEqual(0);
    expect(tile.x + tile.width).toBeLessThanOrEqual(width);
    expect(tile.y + tile.height).toBeLessThanOrEqual(height);
    for (const other of layout.slice(index + 1)) expect(overlaps(tile, other)).toBe(false);
  }
  if (!highlighted || count < 4) {
    const lastRow = Math.max(...layout.map((tile) => tile.y));
    const bottomCells = layout.filter((tile) => tile.y === lastRow);
    expect(Math.min(...bottomCells.map((tile) => tile.x))).toBe(0);
    expect(Math.max(...bottomCells.map((tile) => tile.x + tile.width))).toBe(width);
  }
}

describe('computeGrid', () => {
  it('maximizes contained video area in landscape for one to twelve streams', () => {
    for (const stage of [stages[0], stages[2], stages[3]]) {
      for (let count = 1; count <= 12; count += 1) {
        const grid = computeGrid(count, stage.width, stage.height, gap);
        expect(grid.videoArea).toBeCloseTo(
          bruteForceBestArea(count, stage.width, stage.height, gap),
          6,
        );
        expect(grid.rows).toBe(Math.ceil(count / grid.columns));
        expect(grid.tileWidth * grid.columns + gap * (grid.columns - 1)).toBeCloseTo(
          stage.width,
          8,
        );
        expect(grid.tileHeight * grid.rows + gap * (grid.rows - 1)).toBeCloseTo(stage.height, 8);
      }
    }
  });

  it('empilha retratos até quatro quadros e usa duas colunas a partir de cinco', () => {
    for (let count = 1; count <= 12; count += 1) {
      const grid = computeGrid(count, 1080, 1830, gap);
      expect(grid.columns).toBe(count >= 5 ? 2 : 1);
      expect(grid.rows).toBe(Math.ceil(count / grid.columns));
    }
  });

  it('reserva apenas o chrome pedido e retorna uma grade vazia sem espaço útil', () => {
    const grid = computeGrid(4, 1280, 720, gap, 16 / 9, 40);
    expect(grid.videoArea).toBeGreaterThan(0);
    expect(grid.tileWidth).toBeLessThan(1280);
    expect(grid.tileHeight).toBeLessThan(720);
    expect(computeGrid(0, 1920, 1080, gap)).toEqual({
      columns: 0,
      rows: 0,
      tileWidth: 0,
      tileHeight: 0,
      videoArea: 0,
    });
    expect(computeGrid(2, 10, 10, 12)).toEqual({
      columns: 0,
      rows: 0,
      tileWidth: 0,
      tileHeight: 0,
      videoArea: 0,
    });
  });

  it('estica toda a última linha em vez de deixar colunas vazias', () => {
    const grid = computeGrid(5, 1000, 600, gap);
    const layout = computeLayout({
      ids: ['a', 'b', 'c', 'd', 'e'],
      featured: new Set(),
      width: 1000,
      height: 600,
      gap,
    });
    expect(grid.columns).toBe(2);
    expect(layout.at(-1)?.width).toBe(1000);
  });
});

describe('computeLayout', () => {
  it('cobre os palcos principais e laterais da matriz, para um a doze quadros', () => {
    const combinations = [
      [stages[0], stages[1], stages[1]],
      [stages[0], stages[2], stages[2]],
      [stages[0], stages[1], stages[2]],
    ];
    for (const screens of combinations) {
      for (const stage of screens) {
        for (let count = 1; count <= 12; count += 1) {
          assertFullCoverage(stage.width, stage.height, count);
        }
      }
    }
  });

  it('mantém o featured marcado sem 2×2 quando restariam menos de três quadros', () => {
    for (const count of [1, 2, 3]) {
      const layout = computeLayout({
        ids: Array.from({ length: count }, (_, index) => `t${index}`),
        featured: new Set(['t0']),
        width: 1920,
        height: 1080,
        gap,
      });
      const featured = layout.find((tile) => tile.id === 't0');
      expect(featured?.featured).toBe(true);
      if (count === 1) {
        expect(featured).toMatchObject({ width: 1920, height: 1080 });
      } else {
        const otherAreas = layout
          .filter((tile) => tile.id !== 't0')
          .map((tile) => tile.width * tile.height);
        expect((featured?.width ?? 0) * (featured?.height ?? 0)).toBeLessThanOrEqual(
          Math.max(...otherAreas),
        );
      }
      assertFullCoverage(1920, 1080, count, true);
    }
  });

  it('dá ao primeiro featured uma área 2×2 apenas quando sobram três quadros', () => {
    const width = 1920;
    const height = 1080;
    const layout = computeLayout({
      ids: ['featured', 'a', 'b', 'c'],
      featured: new Set(['featured']),
      width,
      height,
      gap,
    });
    expect(layout).toHaveLength(4);
    expect(layout[0]).toMatchObject({ id: 'featured', featured: true });
    expect(layout[0]?.width).toBeCloseTo((width - gap) / 2, 8);
    expect(layout[0]?.height).toBeCloseTo((height - gap) / 2, 8);
    assertFullCoverage(width, height, 4, true);
  });

  it('mantém a ordem estável e preenche integralmente a área ao ampliar', () => {
    const ids = ['normal-a', 'expanded', 'normal-b', 'normal-c'];
    const layout = computeLayout({
      ids,
      featured: new Set(['expanded']),
      width: 1920,
      height: 1080,
      gap,
      featuredShare: 0.75,
    });
    expect(layout.map((tile) => tile.id)).toEqual(['expanded', 'normal-a', 'normal-b', 'normal-c']);
    expect(layout.every((tile) => tile.width > 0 && tile.height > 0)).toBe(true);
    const covered = layout.reduce((area, tile) => area + tile.width * tile.height, 0);
    expect(covered / (1920 * 1080)).toBeGreaterThanOrEqual(0.95);
  });

  describe('quadros sem transmissão', () => {
    const base = { width: 1200, height: 800, gap, featured: new Set<string>(), idleHeight: 88 };

    it('põe quem não transmite numa faixa baixa e deixa o palco para quem transmite', () => {
      const layout = computeLayout({ ...base, ids: ['a', 'b', 'c'], idle: new Set(['c']) });
      const byId = new Map(layout.map((tile) => [tile.id, tile]));
      const idle = byId.get('c');
      expect(idle).toMatchObject({ x: 0, y: 712, width: 1200, height: 88, featured: false });
      for (const id of ['a', 'b']) {
        const tile = byId.get(id);
        expect((tile?.y ?? 0) + (tile?.height ?? 0)).toBeLessThanOrEqual(711);
        expect((tile?.width ?? 0) * (tile?.height ?? 0)).toBeGreaterThan(1200 * 88);
      }
      const covered = layout.reduce((area, tile) => area + tile.width * tile.height, 0);
      expect(covered / (1200 * 800)).toBeGreaterThanOrEqual(0.99);
    });

    it('divide a faixa entre vários quadros sem transmissão, na ordem de entrada', () => {
      const layout = computeLayout({
        ...base,
        ids: ['a', 'b', 'c', 'd'],
        idle: new Set(['b', 'd']),
      });
      const strip = layout.filter((tile) => tile.y === 712);
      expect(strip.map((tile) => tile.id)).toEqual(['b', 'd']);
      expect(strip[0]?.x).toBe(0);
      expect((strip[1]?.x ?? 0) + (strip[1]?.width ?? 0)).toBe(1200);
    });

    it('volta à grade normal quando ninguém transmite', () => {
      const ids = ['a', 'b', 'c'];
      expect(computeLayout({ ...base, ids, idle: new Set(ids) })).toEqual(
        computeLayout({ ...base, ids }),
      );
    });

    it('mantém no palco o quadro sem transmissão que está em featured ou fixado', () => {
      const layout = computeLayout({
        ...base,
        ids: ['a', 'b', 'c'],
        featured: new Set(['c']),
        idle: new Set(['c']),
      });
      expect(layout.every((tile) => tile.height > 88)).toBe(true);
      expect(layout.find((tile) => tile.id === 'c')?.featured).toBe(true);
    });

    it('ignora a faixa sem altura definida e nunca passa de um terço do palco', () => {
      const ids = ['a', 'b'];
      const idle = new Set(['b']);
      expect(computeLayout({ ...base, ids, idle, idleHeight: undefined })).toEqual(
        computeLayout({ ...base, ids }),
      );
      const short = computeLayout({ ...base, height: 150, ids, idle });
      expect(short.find((tile) => tile.id === 'b')?.height).toBeCloseTo(50, 5);
    });
  });
});
