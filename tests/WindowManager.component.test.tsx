import { useMemo } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WindowGrid } from '../src/react/WindowGrid.js';
import { useWindows } from '../src/react/useWindows.js';
import { useDistribution } from '../src/react/useDistribution.js';
import "@testing-library/jest-dom/vitest";

function ObserverWindows() {
  const windows = useWindows('session', 'observer');
  const input = useMemo(
    () => ({
      tiles: ['a', 'b', 'c', 'd'].map((id) => ({ id })),
      screens: [
        { id: 'main', width: 1200, height: 700, primary: true },
        ...windows.windows.map((target) => ({ id: target.id, ...target.geometry })),
      ],
    }),
    [windows.windows],
  );
  const assignments = useDistribution(input);
  return (
    <>
      <button type="button" disabled={!windows.coordinator} onClick={windows.open}>
        Open
      </button>
      <output data-testid="main-tiles">{assignments.get('main')?.ids.join(',')}</output>
      {windows.windows.map((target) => (
        <WindowGrid
          key={target.id}
          target={target}
          ids={assignments.get(target.id)?.ids ?? []}
          featured={new Set()}
          renderTile={(id) => <span>{id}</span>}
        />
      ))}
    </>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens via a gesture, portals only assigned tiles and returns them when the popup closes', async () => {
  class Channel {
    postMessage() {}
    addEventListener() {}
    removeEventListener() {}
    close() {}
  }
  class Observer {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      this.callback(
        [{ target, contentRect: { width: 960, height: 720 } } as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      );
    }
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  vi.stubGlobal('ResizeObserver', Observer);
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const child = iframe.contentWindow;
  if (!child) throw new Error('No child');
  child.document.body.innerHTML = '<div id="multiscreen-grid-root"></div>';
  const close = vi.spyOn(child, 'close').mockImplementation(() => {
    Object.defineProperty(child, 'closed', { configurable: true, value: true });
  });
  vi.spyOn(window, 'open').mockReturnValue(child);
  const { unmount } = render(<ObserverWindows />);
  const open = screen.getByRole('button', { name: 'Open' });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);
  await waitFor(() =>
    expect(child.document.querySelectorAll('[data-tile-id]')).toHaveLength(2),
  );
  expect(screen.getByTestId('main-tiles')).toHaveTextContent('a,b');
  expect(child.document.body.textContent).toContain('Screen 2');
  expect(child.document.body.textContent).toContain('Window 1');
  expect(child.document.body.textContent).toContain('Tiles: 2');
  expect(child.document.body.textContent).toContain('cd');
  child.close();
  await waitFor(() => expect(screen.getByTestId('main-tiles')).toHaveTextContent('a,b,c,d'));
  expect(close).toHaveBeenCalledOnce();
  unmount();
  iframe.remove();
});
