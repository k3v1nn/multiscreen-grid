import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { computeLayout, type LayoutInput, type ExtraWindow } from '../core/index.js';

export interface WindowGridProps extends Omit<LayoutInput, 'width' | 'height' | 'gap'> {
  target: ExtraWindow;
  gap?: number;
  renderTile: (id: string) => ReactNode;
  renderHeader?: (target: ExtraWindow, count: number) => ReactNode;
}

function defaultHeader(target: ExtraWindow, count: number) {
  return <header>Screen {target.screenNumber} · Window {target.windowNumber} · Tiles: {count}</header>;
}

export function WindowGrid({ target, renderHeader = defaultHeader, renderTile, gap = 0, ...layout }: WindowGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, [target.root]);
  const cells = computeLayout({ ...layout, ...size, gap });
  return createPortal(
    <main style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column' }}>
      {renderHeader(target, layout.ids.length)}
      <div ref={grid} style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        {cells.map(({ id, x, y, width, height }) => (
          <div key={id} data-tile-id={id} style={{ position: 'absolute', left: x, top: y, width, height }}>
            {renderTile(id)}
          </div>
        ))}
      </div>
    </main>, target.root,
  );
}
