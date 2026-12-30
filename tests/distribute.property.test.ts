import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  distribute,
  type DistributionScreen,
  type DistributionTile,
  type ScreenAssignment,
} from '../src/core/distribute.js';

/**
 * Propriedades de `distribute` verificadas sobre entradas arbitrárias.
 *
 * Só entram aqui garantias que o código realmente assume (README de layout: nenhum quadro
 * perdido ou duplicado, ordem estável dentro de cada tela, featured/fixado sempre no principal e
 * resultado determinístico). Ordem de quadros na entrada NÃO é uma garantia de tela: ela só
 * define a ordem interna.
 */

const screens = (): fc.Arbitrary<DistributionScreen[]> =>
  fc
    .uniqueArray(fc.integer({ min: 200, max: 4000 }), { minLength: 1, maxLength: 4 })
    .chain((widths) =>
      fc
        .tuple(
          fc.array(fc.integer({ min: 200, max: 3000 }), {
            minLength: widths.length,
            maxLength: widths.length,
          }),
          fc.integer({ min: 0, max: widths.length - 1 }),
          fc.array(fc.boolean(), { minLength: widths.length, maxLength: widths.length }),
        )
        .map(([heights, primaryIndex, availFlags]) =>
          widths.map((width, index) => {
            const screen: DistributionScreen = {
              id: `screen-${index}`,
              width,
              height: heights[index] ?? 600,
              ...(index === primaryIndex ? { primary: true } : {}),
            };
            if (availFlags[index]) {
              screen.availWidth = Math.max(1, Math.round(width * 0.9));
              screen.availHeight = Math.max(1, Math.round((heights[index] ?? 600) * 0.9));
            }
            return screen;
          }),
        ),
    );

const tiles = (options: { forced?: boolean } = {}) =>
  fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { maxLength: 14 }).map((ids) =>
    ids.map<DistributionTile>((id, index) => ({
      id: `tile-${id}`,
      ...(options.forced && index % 5 === 0 ? { featured: true } : {}),
      ...(options.forced && index % 7 === 0 ? { pinned: true } : {}),
    })),
  );

const inputs = () => fc.tuple(tiles(), screens(), fc.integer({ min: 0, max: 4 }));

function assignedIds(result: ReadonlyMap<string, ScreenAssignment>): string[] {
  return [...result.values()].flatMap((part) => part.ids);
}

describe('distribute (propriedades)', () => {
  it('nunca perde nem duplica quadros e mantém layout.ids igual a ids', () => {
    fc.assert(
      fc.property(inputs(), ([input, screenList, gap]) => {
        const result = distribute(input, screenList, { gap });
        const assigned = assignedIds(result);
        expect(assigned).toHaveLength(input.length);
        expect(new Set(assigned).size).toBe(assigned.length);
        expect(new Set(assigned)).toEqual(new Set(input.map((tile) => tile.id)));
        for (const part of result.values()) expect(part.layout.ids).toEqual(part.ids);
      }),
      { numRuns: 300 },
    );
  });

  it('preserva a ordem relativa dos quadros dentro de cada tela', () => {
    fc.assert(
      fc.property(inputs(), ([input, screenList, gap]) => {
        const result = distribute(input, screenList, { gap });
        const position = new Map(input.map((tile, index) => [tile.id, index]));
        for (const part of result.values()) {
          const positions = part.ids.map((id) => position.get(id) ?? -1);
          expect(positions).toEqual([...positions].sort((left, right) => left - right));
        }
      }),
      { numRuns: 200 },
    );
  });

  it('é determinístico para a mesma entrada', () => {
    fc.assert(
      fc.property(inputs(), ([input, screenList, gap]) => {
        const once = distribute(input, screenList, { gap });
        const twice = distribute(input, screenList, { gap });
        expect([...twice.entries()]).toEqual([...once.entries()]);
      }),
      { numRuns: 200 },
    );
  });

  it('mantém featured e fixado na tela principal e marca o layout', () => {
    fc.assert(
      fc.property(
        fc.tuple(tiles({ forced: true }), screens(), fc.integer({ min: 0, max: 4 })),
        ([input, screenList, gap]) => {
          const forced = input.filter((tile) => tile.featured || tile.pinned).map((tile) => tile.id);
          const result = distribute(input, screenList, { gap });
          const [primaryId] = [...result.keys()];
          expect(primaryId).toBeDefined();
          const primary = result.get(primaryId ?? '');
          expect(primary).toBeDefined();
          for (const id of forced) expect(primary?.ids).toContain(id);
          expect(primary?.layout.featured).toEqual(new Set(forced));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a tela marcada como principal vem primeiro e toda tela válida tem atribuição', () => {
    fc.assert(
      fc.property(inputs(), ([input, screenList, gap]) => {
        const result = distribute(input, screenList, { gap });
        const flagged = screenList.find((screen) => screen.primary);
        if (flagged) expect([...result.keys()][0]).toBe(flagged.id);
        expect(result.size).toBe(screenList.length);
        for (const screen of screenList) {
          const part = result.get(screen.id);
          expect(part).toBeDefined();
          expect(part?.layout.width).toBe(screen.availWidth ?? screen.width);
          expect(part?.layout.height).toBe(screen.availHeight ?? screen.height);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('decide quantos quadros por tela sem depender da ordem da lista', () => {
    // A ordem da entrada define QUAL quadro vai para cada tela (é a ordem de leitura), não QUANTOS:
    // o equilíbrio de área e de contagem é calculado só a partir dos tamanhos.
    fc.assert(
      fc.property(
        fc.tuple(tiles(), screens(), fc.integer({ min: 0, max: 4 }), fc.nat()),
        ([input, screenList, gap, seed]) => {
          const shuffled = [...input];
          // Fisher-Yates determinístico pela semente da propriedade: inverte blocos variados.
          for (let index = shuffled.length - 1; index > 0; index -= 1) {
            const swap = (seed + index * 31) % (index + 1);
            const current = shuffled[index];
            const other = shuffled[swap];
            if (current && other) {
              shuffled[index] = other;
              shuffled[swap] = current;
            }
          }
          const ordered = distribute(input, screenList, { gap });
          const permuted = distribute(shuffled, screenList, { gap });
          for (const [screenId, part] of ordered) {
            expect(permuted.get(screenId)?.ids.length).toBe(part.ids.length);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('com donos anteriores ainda entrega cada quadro exatamente uma vez', () => {
    fc.assert(
      fc.property(
        fc.tuple(tiles(), screens(), fc.integer({ min: 0, max: 4 })),
        ([input, screenList, gap]) => {
          const previous = distribute(input.slice(0, Math.floor(input.length / 2)), screenList, {
            gap,
          });
          const result = distribute(input, screenList, { gap, previous });
          const assigned = assignedIds(result);
          expect(new Set(assigned)).toEqual(new Set(input.map((tile) => tile.id)));
          expect(assigned).toHaveLength(input.length);
        },
      ),
      { numRuns: 150 },
    );
  });
});
