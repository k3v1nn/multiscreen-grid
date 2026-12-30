export interface GridLayout {
  readonly columns: number;
  readonly rows: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly videoArea: number;
}

export interface LayoutInput {
  ids: readonly string[];
  featured: ReadonlySet<string>;
  width: number;
  height: number;
  gap: number;
  aspect?: number;
  chrome?: number;
  featuredShare?: number;
  /** Quadros sem transmissão: vão para uma faixa baixa no rodapé enquanto houver alguém transmitindo. */
  idle?: ReadonlySet<string>;
  /** Altura da faixa dos quadros sem transmissão; sem ela (ou zero) `idle` é ignorado. */
  idleHeight?: number;
}

export interface TileRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  featured: boolean;
}

const DEFAULT_ASPECT = 16 / 9;
const EMPTY_GRID: GridLayout = Object.freeze({
  columns: 0,
  rows: 0,
  tileWidth: 0,
  tileHeight: 0,
  videoArea: 0,
});

/** Área real do vídeo 16:9 (ou do aspecto informado) contido na célula. */
export function videoAreaInCell(
  width: number,
  height: number,
  aspect = DEFAULT_ASPECT,
  chrome = 0,
): number {
  const videoHeight = Math.max(0, height - Math.max(0, chrome));
  if (width <= 0 || videoHeight <= 0 || aspect <= 0) return 0;
  const videoWidth = Math.min(width, videoHeight * aspect);
  return videoWidth * (videoWidth / aspect);
}

/** Selects the cell arrangement with the largest minimum area of contained video. */
export function computeGrid(
  n: number,
  width: number,
  height: number,
  gap: number,
  aspect = DEFAULT_ASPECT,
  chrome = 0,
): GridLayout {
  if (
    n <= 0 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(gap) ||
    !Number.isFinite(aspect) ||
    !Number.isFinite(chrome) ||
    width <= 0 ||
    height <= 0 ||
    aspect <= 0
  ) {
    return EMPTY_GRID;
  }

  const safeGap = Math.max(0, gap);
  const safeChrome = Math.max(0, chrome);
  const portrait = height > width;
  const firstColumn = portrait && n >= 5 ? 2 : 1;
  const lastColumn = portrait ? (n >= 5 ? 2 : 1) : n;
  let best = EMPTY_GRID;
  let bestArea = 0;
  let bestUnusedSlots = Number.POSITIVE_INFINITY;

  for (let columns = firstColumn; columns <= lastColumn; columns += 1) {
    if (columns > n) continue;
    const rows = Math.ceil(n / columns);
    const cellWidth = (width - safeGap * (columns - 1)) / columns;
    const cellHeight = (height - safeGap * (rows - 1)) / rows;
    const area = videoAreaInCell(cellWidth, cellHeight, aspect, safeChrome);
    if (area <= 0) continue;

    const unusedSlots = columns * rows - n;
    if (
      area > bestArea ||
      (area === bestArea && unusedSlots < bestUnusedSlots) ||
      (area === bestArea && unusedSlots === bestUnusedSlots && columns > best.columns)
    ) {
      best = { columns, rows, tileWidth: cellWidth, tileHeight: cellHeight, videoArea: area };
      bestArea = area;
      bestUnusedSlots = unusedSlots;
    }
  }

  return best;
}

export function computeLayout(input: LayoutInput): TileRect[] {
  const aspect = input.aspect ?? DEFAULT_ASPECT;
  const chrome = Math.max(0, input.chrome ?? 0);
  const gap = Math.max(0, input.gap);
  const width = Math.max(0, input.width);
  const height = Math.max(0, input.height);

  if (!input.ids.length) return [];

  // Quem não transmite não disputa área com quem transmite: fica numa faixa baixa no rodapé.
  // featured ou fixado continua no palco, e sem ninguém transmitindo a grade volta ao normal.
  const idleHeight = Math.min(Math.max(0, input.idleHeight ?? 0), height / 3);
  const idleIds =
    input.idle && idleHeight > 0
      ? input.ids.filter((id) => input.idle?.has(id) && !input.featured.has(id))
      : [];
  if (idleIds.length > 0 && idleIds.length < input.ids.length) {
    const idleSet = new Set(idleIds);
    const activeHeight = Math.max(0, height - idleHeight - gap);
    const cellWidth = (width - gap * (idleIds.length - 1)) / idleIds.length;
    return [
      ...computeLayout({
        ...input,
        ids: input.ids.filter((id) => !idleSet.has(id)),
        height: activeHeight,
        idle: undefined,
      }),
      ...idleIds.map((id, index) => {
        const x = index * (cellWidth + gap);
        return {
          id,
          x,
          y: activeHeight + gap,
          width: index === idleIds.length - 1 ? width - x : cellWidth,
          height: height - activeHeight - gap,
          featured: false,
        };
      }),
    ];
  }

  const share = input.featuredShare;
  if (share !== undefined && share > 0 && share < 1 && input.featured.size > 0) {
    const featuredIds = input.ids.filter((id) => input.featured.has(id));
    const normalIds = input.ids.filter((id) => !input.featured.has(id));
    if (featuredIds.length > 0 && normalIds.length > 0) {
      const featuredHeight = Math.max(0, height - gap) * share;
      const normalY = featuredHeight + gap;
      const normalHeight = Math.max(0, height - normalY);
      return [
        ...placeGrid(featuredIds, input.featured, width, featuredHeight, gap, aspect, chrome, 0, 0),
        ...placeGrid(
          normalIds,
          input.featured,
          width,
          normalHeight,
          gap,
          aspect,
          chrome,
          0,
          normalY,
        ),
      ];
    }
  }

  if (input.ids.length >= 4 && input.featured.size > 0) {
    const bigId = input.ids.find((id) => input.featured.has(id));
    const hasNormal =
      bigId !== undefined && input.ids.some((id) => id !== bigId && !input.featured.has(id));
    if (bigId !== undefined && hasNormal) {
      return placeFeaturedGrid(
        input.ids,
        input.featured,
        width,
        height,
        gap,
        aspect,
        chrome,
        bigId,
      );
    }
  }

  return placeGrid(input.ids, input.featured, width, height, gap, aspect, chrome, 0, 0);
}

function placeFeaturedGrid(
  ids: readonly string[],
  featured: ReadonlySet<string>,
  width: number,
  height: number,
  gap: number,
  aspect: number,
  chrome: number,
  bigId: string,
): TileRect[] {
  const remaining = ids.filter((id) => id !== bigId);
  const leftWidth = (width - gap) / 2;
  const rightWidth = width - leftWidth - gap;
  const topHeight = (height - gap) / 2;
  const bottomHeight = height - topHeight - gap;
  if (leftWidth <= 0 || rightWidth <= 0 || topHeight <= 0 || bottomHeight <= 0) {
    return placeGrid(ids, featured, width, height, gap, aspect, chrome, 0, 0);
  }

  let bestSplit = 1;
  let bestMinimumArea = 0;
  let bestCountDifference = Number.POSITIVE_INFINITY;
  for (let rightCount = 1; rightCount < remaining.length; rightCount += 1) {
    const right = computeGrid(rightCount, rightWidth, height, gap, aspect, chrome);
    const bottomCount = remaining.length - rightCount;
    const bottom = computeGrid(bottomCount, leftWidth, bottomHeight, gap, aspect, chrome);
    const bigArea = videoAreaInCell(leftWidth, topHeight, aspect, chrome);
    const minimumArea = Math.min(bigArea, right.videoArea, bottom.videoArea);
    const countDifference = Math.abs(rightCount - bottomCount);
    if (
      minimumArea > bestMinimumArea ||
      (minimumArea === bestMinimumArea && countDifference < bestCountDifference)
    ) {
      bestSplit = rightCount;
      bestMinimumArea = minimumArea;
      bestCountDifference = countDifference;
    }
  }

  const big = ids.filter((id) => id === bigId);
  return [
    ...placeGrid(big, featured, leftWidth, topHeight, gap, aspect, chrome, 0, 0),
    ...placeGrid(
      remaining.slice(0, bestSplit),
      featured,
      rightWidth,
      height,
      gap,
      aspect,
      chrome,
      leftWidth + gap,
      0,
    ),
    ...placeGrid(
      remaining.slice(bestSplit),
      featured,
      leftWidth,
      bottomHeight,
      gap,
      aspect,
      chrome,
      0,
      topHeight + gap,
    ),
  ];
}

function placeGrid(
  ids: readonly string[],
  featured: ReadonlySet<string>,
  width: number,
  height: number,
  gap: number,
  aspect: number,
  chrome: number,
  offsetX: number,
  offsetY: number,
): TileRect[] {
  const grid = computeGrid(ids.length, width, height, gap, aspect, chrome);
  if (grid.columns === 0) return [];

  return ids.map((id, index) => {
    const row = Math.floor(index / grid.columns);
    const column = index % grid.columns;
    const itemsInRow = Math.min(grid.columns, ids.length - row * grid.columns);
    const cellWidth = (width - gap * (itemsInRow - 1)) / itemsInRow;
    const x = offsetX + column * (cellWidth + gap);
    const y = offsetY + row * (grid.tileHeight + gap);
    const right = offsetX + width;
    const bottom = offsetY + height;

    return {
      id,
      x,
      y,
      width: column === itemsInRow - 1 ? right - x : cellWidth,
      height: row === grid.rows - 1 ? bottom - y : grid.tileHeight,
      featured: featured.has(id),
    };
  });
}
