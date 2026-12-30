import { computeGrid, type LayoutInput } from './grid.js';

export interface DistributionTile {
  id: string;
  featured?: boolean;
  pinned?: boolean;
}

export interface DistributionScreen {
  id: string;
  width: number;
  height: number;
  primary?: boolean;
  availWidth?: number;
  availHeight?: number;
}

export interface ScreenAssignment {
  ids: string[];
  layout: LayoutInput;
}

export interface DistributionOptions {
  gap?: number;
  aspect?: number;
  chrome?: number;
  /** Area floor relative to the average usable screen area per tile. */
  minRelativeArea?: number;
  /** Prefer a larger primary assignment after max-min area, while honoring the area floor. */
  prioritizeMain?: boolean;
  /** Previous ownership is only a tie-breaker, never a constraint on video area. */
  previous?: ReadonlyMap<string, ScreenAssignment>;
}

/** Internal DP tables are dense; fail loudly if a recurrence violates that invariant. */
function at<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) throw new Error('Incomplete distribution table');
  return value;
}

interface Choice {
  counts: number[];
  balance: number;
  proportional: number;
  retained: number;
}

function compareCounts(first: readonly number[], second: readonly number[]): number {
  for (let index = 0; index < first.length; index += 1) {
    const difference = at(first, index) - at(second, index);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Max-min video area, then balanced counts, proportional area, and minimum migration. */
export function distribute(
  tiles: readonly DistributionTile[],
  screens: readonly DistributionScreen[],
  options: DistributionOptions = {},
): Map<string, ScreenAssignment> {
  const usable = screens
    .map((screen, index) => ({
      ...screen,
      index,
      width: screen.availWidth ?? screen.width,
      height: screen.availHeight ?? screen.height,
    }))
    .filter((screen) => screen.width > 0 && screen.height > 0)
    .sort((a, b) => Number(!!b.primary) - Number(!!a.primary) || a.index - b.index);
  const result = new Map<string, ScreenAssignment>();
  if (!usable.length) return result;

  const n = tiles.length;
  const forced = new Set(tiles.filter((tile) => tile.featured || tile.pinned).map((tile) => tile.id));
  const gap = options.gap ?? 0;
  const aspect = options.aspect ?? 16 / 9;
  const chrome = options.chrome ?? 0;
  const minRelativeArea = Math.max(0, options.minRelativeArea ?? 0.55);
  const areas = usable.map((screen) =>
    Array.from({ length: n + 1 }, (_, count) =>
      count === 0
        ? Number.POSITIVE_INFINITY
        : computeGrid(count, screen.width, screen.height, gap, aspect, chrome).videoArea,
    ),
  );

  const totalScreenArea = usable.reduce((sum, screen) => sum + screen.width * screen.height, 0);
  const averageScreenAreaPerTile = totalScreenArea / Math.max(1, n);
  const lateralCount = usable.length - 1;
  const firstPrimaryCount = n >= usable.length ? Math.max(1, forced.size) : forced.size;
  const canAssign = (screenIndex: number, primaryCount: number, count: number) => {
    const lateralTotal = n - primaryCount;
    const minimumLateral = lateralCount === 0 ? 0 : Math.floor(lateralTotal / lateralCount);
    const maximumLateral = lateralCount === 0 ? 0 : Math.ceil(lateralTotal / lateralCount);
    if (count < minimumLateral || count > maximumLateral) return false;
    if (n >= usable.length && count === 0) return false;
    if (primaryCount <= Math.max(forced.size, count + 1)) return true;
    const sideArea =
      n === 0 ? Number.POSITIVE_INFINITY : at(at(areas, screenIndex), count === 0 ? 1 : count);
    return sideArea < minRelativeArea * averageScreenAreaPerTile;
  };
  let minimumArea = Number.NEGATIVE_INFINITY;
  for (let primaryCount = firstPrimaryCount; primaryCount <= n; primaryCount += 1) {
    let best = Array<number>(n + 1).fill(Number.NEGATIVE_INFINITY);
    best[primaryCount] = at(at(areas, 0), primaryCount);
    for (let screenIndex = 1; screenIndex < usable.length; screenIndex += 1) {
      const next = Array<number>(n + 1).fill(Number.NEGATIVE_INFINITY);
      for (let total = primaryCount; total <= n; total += 1) {
        for (let count = 0; count <= total - primaryCount; count += 1) {
          const prefix = at(best, total - count);
          if (prefix === Number.NEGATIVE_INFINITY || !canAssign(screenIndex, primaryCount, count)) {
            continue;
          }
          next[total] = Math.max(
            at(next, total),
            Math.min(prefix, at(at(areas, screenIndex), count)),
          );
        }
      }
      best = next;
    }
    minimumArea = Math.max(minimumArea, at(best, n));
  }
  const previousCounts = usable.map((screen) => {
    const previousIds = options.previous?.get(screen.id)?.ids;
    if (!previousIds) return 0;
    let count = 0;
    for (const tile of tiles) {
      if (!forced.has(tile.id) && previousIds.includes(tile.id)) count += 1;
    }
    return count;
  });
  const better = (candidate: Choice, current: Choice | undefined) => {
    if (!current) return true;
    if (options.prioritizeMain && candidate.counts[0] !== current.counts[0]) {
      return at(candidate.counts, 0) > at(current.counts, 0);
    }
    if (candidate.balance !== current.balance) return candidate.balance < current.balance;
    if (candidate.proportional !== current.proportional) {
      return candidate.proportional < current.proportional;
    }
    if (candidate.retained !== current.retained) return candidate.retained > current.retained;
    return compareCounts(candidate.counts, current.counts) > 0;
  };
  const betterPartial = (
    balance: number,
    proportional: number,
    retained: number,
    prefixCounts: readonly number[],
    count: number,
    current: Choice | undefined,
  ) => {
    if (!current) return true;
    if (options.prioritizeMain && prefixCounts[0] !== current.counts[0]) {
      return at(prefixCounts, 0) > at(current.counts, 0);
    }
    if (balance !== current.balance) return balance < current.balance;
    if (proportional !== current.proportional) return proportional < current.proportional;
    if (retained !== current.retained) return retained > current.retained;
    const sharedCounts = compareCounts(prefixCounts, current.counts);
    if (sharedCounts !== 0) return sharedCounts > 0;
    return count > at(current.counts, prefixCounts.length);
  };

  let choice: Choice | undefined;
  for (let primaryCount = firstPrimaryCount; primaryCount <= n; primaryCount += 1) {
    if (at(at(areas, 0), primaryCount) < minimumArea) continue;
    const primarySlots = primaryCount - forced.size;
    const primaryTarget = (n * at(usable, 0).width * at(usable, 0).height) / totalScreenArea;
    let choices: (Choice | undefined)[] = Array.from({ length: n + 1 });
    choices[primaryCount] = {
      counts: [primaryCount],
      balance: 0,
      proportional: (primaryCount - primaryTarget) ** 2,
      retained: Math.min(primarySlots, at(previousCounts, 0)),
    };

    usable.forEach((screen, index) => {
      if (index === 0) return;
      const next: (Choice | undefined)[] = Array.from({ length: n + 1 });
      const target = (n * screen.width * screen.height) / totalScreenArea;
      for (let total = primaryCount; total <= n; total += 1) {
        const prefix = choices[total];
        if (!prefix) continue;
        for (let count = 0; count <= n - total; count += 1) {
          if (at(at(areas, index), count) < minimumArea || !canAssign(index, primaryCount, count)) {
            continue;
          }
          const sideArea =
            n === 0 ? Number.POSITIVE_INFINITY : at(at(areas, index), count === 0 ? 1 : count);
          const smallScreen = sideArea < minRelativeArea * averageScreenAreaPerTile;
          const balance =
            prefix.balance + count ** 2 + (smallScreen ? 0 : (primaryCount - count) ** 2);
          const proportional = prefix.proportional + (count - target) ** 2;
          const retained = prefix.retained + Math.min(count, at(previousCounts, index));
          const nextTotal = total + count;
          if (
            betterPartial(balance, proportional, retained, prefix.counts, count, next[nextTotal])
          ) {
            next[nextTotal] = {
              counts: [...prefix.counts, count],
              balance,
              proportional,
              retained,
            };
          }
        }
      }
      choices = next;
    });

    const candidate = choices[n];
    if (candidate) {
      const lateralCount = usable.length - 1;
      const balanced: Choice = {
        ...candidate,
        balance:
          lateralCount === 0 ? 0 : candidate.balance - (n - primaryCount) ** 2 / lateralCount,
      };
      if (better(balanced, choice)) choice = balanced;
    }
  }

  if (!choice) throw new Error('No feasible distribution');
  const remaining = [...choice.counts];
  const owners = new Map<string, string>();
  for (const id of forced) {
    owners.set(id, at(usable, 0).id);
    remaining[0] = at(remaining, 0) - 1;
  }

  // Keep each owner's existing tiles up to the selected capacity; migration is the last tie-break.
  usable.forEach((screen, index) => {
    for (const tile of tiles) {
      if (at(remaining, index) <= 0) break;
      if (!owners.has(tile.id) && options.previous?.get(screen.id)?.ids.includes(tile.id)) {
        owners.set(tile.id, screen.id);
        remaining[index] = at(remaining, index) - 1;
      }
    }
  });
  let cursor = 0;
  for (const tile of tiles) {
    if (owners.has(tile.id)) continue;
    while (remaining[cursor] === 0) cursor += 1;
    owners.set(tile.id, at(usable, cursor).id);
    remaining[cursor] = at(remaining, cursor) - 1;
  }

  usable.forEach((screen) => {
    const ids = tiles.filter((tile) => owners.get(tile.id) === screen.id).map((tile) => tile.id);
    result.set(screen.id, {
      ids,
      layout: {
        ids,
        featured: forced,
        width: screen.width,
        height: screen.height,
        gap,
        aspect,
        chrome,
      },
    });
  });
  return result;
}
