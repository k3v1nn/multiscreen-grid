import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { WindowGrid } from '../src/react/WindowGrid.js';
import { useEffect, useRef } from "react";

it('attaches video to the popup document, preserves it on local redistribution and detaches on removal', () => {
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
  vi.stubGlobal('ResizeObserver', Observer);
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const child = iframe.contentWindow;
  if (!child) throw new Error('No child');
  const detach = vi.fn();
  const attach = vi.fn((_track: { id: string }, _element: HTMLVideoElement) => detach);
  const track = { id: "track" };
  function VideoTrack() {
    const ref = useRef<HTMLVideoElement>(null);
    useEffect(() => attach(track, ref.current!), []);
    return <video ref={ref} />;
  }
  const target = {
    id: 'extra',
    window: child,
    root: child.document.body,
    geometry: { screenId: 's', width: 960, height: 720, x: 0, y: 0 },
    screenNumber: 2,
    windowNumber: 1,
  };
  const tile = () => <VideoTrack />;
  const { rerender, unmount } = render(
    <WindowGrid target={target} ids={['a']} featured={new Set()} renderTile={tile} />,
  );
  const element = child.document.querySelector('video');
  expect(element?.ownerDocument).toBe(child.document);
  expect(attach.mock.calls[0][0]).toBe(track);
  expect(attach.mock.calls[0][1]).toBe(element);
  const header = child.document.querySelector('header');
  expect(header?.textContent).toContain('Screen 2');
  expect(header?.textContent).toContain('Window 1');
  expect(header?.textContent).toContain('Tiles: 1');
  act(() =>
    rerender(
      <WindowGrid target={target} ids={['a', 'b']} featured={new Set(['a'])} renderTile={tile} />,
    ),
  );
  expect(child.document.querySelector('video')).toBe(element);
  expect(attach).toHaveBeenCalledTimes(2);
  expect(header?.textContent).toContain('Tiles: 2');
  unmount();
  expect(detach).toHaveBeenCalledTimes(2);
  iframe.remove();
  vi.unstubAllGlobals();
});
