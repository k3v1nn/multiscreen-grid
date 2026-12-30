import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { computeGrid, computeLayout, videoAreaInCell } from '../src/core/grid.js';

/**
 * Propriedades geométricas de `computeGrid` e `computeLayout`: área coberta, retângulos dentro
 * do contêiner e sem sobreposição. Tolerâncias absolutas porque as coordenadas vêm de divisões
 * em ponto flutuante.
 */
const EPSILON = 1e-6;

const dimensions = () =>
  fc.record({
    width: fc.integer({ min: 400, max: 3000 }),
    height: fc.integer({ min: 400, max: 2000 }),
    gap: fc.integer({ min: 0, max: 8 }),
    aspect: fc.constantFrom(16 / 9, 4 / 3, 1, 9 / 16),
    chrome: fc.integer({ min: 0, max: 40 }),
  });

const idsArbitrary = () =>
  fc
    .uniqueArray(fc.integer({ min: 0, max: 500 }), { minLength: 1, maxLength: 16 })
    .map((ids) => ids.map((id) => `tile-${id}`));

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlapArea(first: Rect, second: Rect): number {
  const horizontal =
    Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
  const vertical =
    Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
  return horizontal > EPSILON && vertical > EPSILON ? horizontal * vertical : 0;
}

describe('computeGrid (propriedades)', () => {
  it('cabe no contêiner e usa a área de vídeo da célula escolhida', () => {
    fc.assert(
      fc.property(dimensions(), fc.integer({ min: 1, max: 16 }), (input, n) => {
        const grid = computeGrid(
          n,
          input.width,
          input.height,
          input.gap,
          input.aspect,
          input.chrome,
        );
        expect(grid.columns).toBeGreaterThan(0);
        expect(grid.rows).toBe(Math.ceil(n / grid.columns));
        expect(grid.tileWidth).toBeGreaterThan(0);
        expect(grid.tileHeight).toBeGreaterThan(0);
        expect(grid.columns * grid.tileWidth + (grid.columns - 1) * input.gap).toBeLessThanOrEqual(
          input.width + EPSILON,
        );
        expect(grid.rows * grid.tileHeight + (grid.rows - 1) * input.gap).toBeLessThanOrEqual(
          input.height + EPSILON,
        );
        expect(grid.videoArea).toBeCloseTo(
          videoAreaInCell(grid.tileWidth, grid.tileHeight, input.aspect, input.chrome),
          6,
        );
      }),
      { numRuns: 300 },
    );
  });

  it('escolhe a coluna de maior área de vídeo e é determinística', () => {
    fc.assert(
      fc.property(dimensions(), fc.integer({ min: 1, max: 16 }), (input, n) => {
        const grid = computeGrid(
          n,
          input.width,
          input.height,
          input.gap,
          input.aspect,
          input.chrome,
        );
        // Em retrato a grade tenta no máximo duas colunas (e só a partir de 5 quadros): comparar
        // todas as colunas afirmaria uma escolha que o código não faz.
        const portrait = input.height > input.width;
        const firstColumn = portrait && n >= 5 ? 2 : 1;
        const lastColumn = portrait ? (n >= 5 ? 2 : 1) : n;
        for (let columns = firstColumn; columns <= lastColumn; columns += 1) {
          const rows = Math.ceil(n / columns);
          const cellWidth = (input.width - input.gap * (columns - 1)) / columns;
          const cellHeight = (input.height - input.gap * (rows - 1)) / rows;
          const area = videoAreaInCell(cellWidth, cellHeight, input.aspect, input.chrome);
          expect(area).toBeLessThanOrEqual(grid.videoArea + 1e-6);
        }
        expect(
          computeGrid(n, input.width, input.height, input.gap, input.aspect, input.chrome),
        ).toEqual(grid);
      }),
      { numRuns: 200 },
    );
  });

  it('devolve grade vazia para entrada degenerada', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10, max: -1 }),
        fc.integer({ min: 1, max: 500 }),
        (width, n) => {
          expect(computeGrid(n, width, 500, 1)).toMatchObject({ columns: 0, rows: 0 });
          expect(computeGrid(0, 500, 500, 1)).toMatchObject({ columns: 0, rows: 0 });
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('computeLayout (propriedades)', () => {
  const layoutInput = () =>
    fc
      .tuple(
        dimensions(),
        idsArbitrary(),
        fc.array(fc.nat({ max: 1000 }), { maxLength: 3 }),
        fc.option(fc.double({ min: 0.2, max: 0.8, noNaN: true }), { nil: undefined }),
      )
      .map(([input, ids, featuredSeeds, featuredShare]) => {
        const featured = new Set(
          ids.filter((_, index) => featuredSeeds.some((seed) => seed % ids.length === index)),
        );
        return { input, ids, featured, featuredShare };
      });

  it('mantém cada id uma vez, dentro do contêiner e sem sobreposição', () => {
    fc.assert(
      fc.property(layoutInput(), ({ input, ids, featured, featuredShare }) => {
        const rects = computeLayout({
          ids,
          featured,
          width: input.width,
          height: input.height,
          gap: input.gap,
          aspect: input.aspect,
          chrome: input.chrome,
          ...(featuredShare === undefined ? {} : { featuredShare }),
        });
        expect(rects.map((rect) => rect.id)).toHaveLength(ids.length);
        expect(new Set(rects.map((rect) => rect.id))).toEqual(new Set(ids));
        for (const rect of rects) {
          expect(rect.x).toBeGreaterThanOrEqual(-EPSILON);
          expect(rect.y).toBeGreaterThanOrEqual(-EPSILON);
          expect(rect.x + rect.width).toBeLessThanOrEqual(input.width + EPSILON);
          expect(rect.y + rect.height).toBeLessThanOrEqual(input.height + EPSILON);
          expect(rect.width).toBeGreaterThan(0);
          expect(rect.height).toBeGreaterThan(0);
          expect(rect.featured).toBe(featured.has(rect.id));
        }
        for (let first = 0; first < rects.length; first += 1) {
          for (let second = first + 1; second < rects.length; second += 1) {
            const a = rects[first];
            const b = rects[second];
            if (a && b) expect(overlapArea(a, b)).toBe(0);
          }
        }
        const area = rects.reduce((sum, rect) => sum + rect.width * rect.height, 0);
        expect(area).toBeLessThanOrEqual(input.width * input.height + EPSILON);
        // Com gap de até 8 px e contêiner a partir de 400 px, a malha preenche a área.
        expect(area).toBeGreaterThanOrEqual(0.85 * input.width * input.height);
      }),
      { numRuns: 250 },
    );
  });

  it('sem quadros devolve lista vazia e determinística', () => {
    fc.assert(
      fc.property(dimensions(), (input) => {
        const once = computeLayout({
          ids: [],
          featured: new Set(),
          width: input.width,
          height: input.height,
          gap: input.gap,
        });
        expect(once).toEqual([]);
        expect(
          computeLayout({
            ids: [],
            featured: new Set(),
            width: input.width,
            height: input.height,
            gap: input.gap,
          }),
        ).toEqual([]);
      }),
      { numRuns: 50 },
    );
  });
});
