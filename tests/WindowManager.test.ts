import { afterEach, describe, expect, it, vi } from 'vitest';
import { WindowManager } from '../src/core/WindowManager.js';
import { ELECTION_MS, type GridChannel } from '../src/core/protocol.js';

function setup() {
  vi.useFakeTimers();
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const channel: GridChannel = {
    postMessage: vi.fn(),
    close: vi.fn(),
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
  };
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const child = iframe.contentWindow;
  if (!child) throw new Error('Missing iframe window');
  child.document.body.innerHTML = '<div id="multiscreen-grid-root"></div>';
  const close = vi.spyOn(child, 'close').mockImplementation(() => {});
  const open = vi.spyOn(window, 'open').mockReturnValue(child);
  const changed = vi.fn();
  const manager = new WindowManager('session', 'user', changed, {
    window,
    channel,
    id: 'coordinator',
  });
  const stop = manager.start();
  vi.advanceTimersByTime(ELECTION_MS);
  return { manager, stop, child, close, open, changed, channel, listeners, iframe };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('WindowManager', () => {
  it('opens a static same-origin window, mirrors styles, assigns and closes on unmount', () => {
    const { manager, stop, child, close, open, changed, channel } = setup();
    expect(manager.open()).toBe(child);
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining('/popup.html?channel=multiscreen-grid%3Asession%3Auser'),
      expect.stringContaining('multiscreen-grid-'),
      'popup,width=960,height=720',
    );
    const state = changed.mock.lastCall?.[0];
    expect(state.windows).toHaveLength(1);
    expect(state.windows[0]).toMatchObject({ screenNumber: 2, windowNumber: 1 });
    expect(state.windows[0].root.ownerDocument).toBe(child.document);
    const id: string = state.windows[0].id;
    manager.assign(new Map([[id, { ids: ['tester'] }]]));
    expect(channel.postMessage).toHaveBeenCalledWith({
      type: 'assign',
      ownerId: 'coordinator',
      windowId: id,
      tileIds: ['tester'],
    });
    stop();
    expect(close).toHaveBeenCalledOnce();
    expect(channel.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reports a blocked popup inline and ignores foreign geometry', () => {
    const { manager, stop, open, changed, listeners } = setup();
    open.mockReturnValue(null);
    expect(manager.open()).toBeNull();
    expect(changed.mock.lastCall?.[0].blocked).toBe(true);
    for (const listener of listeners)
      listener(
        new MessageEvent('message', { data: { type: 'bye', ownerId: 'another', windowId: 'x' } }),
      );
    expect(changed.mock.lastCall?.[0].windows).toHaveLength(0);
    stop();
  });
  it('uses reported actual geometry and removes user-closed windows', () => {
    const { manager, stop, child, changed, listeners } = setup();
    manager.open();
    const id: string = changed.mock.lastCall?.[0].windows[0].id;
    const geometry = { screenId: '1920:0', width: 800, height: 600, x: 1920, y: 0 };
    for (const listener of listeners)
      listener(
        new MessageEvent('message', {
          data: { type: 'geometry', ownerId: 'coordinator', windowId: id, geometry },
        }),
      );
    expect(changed.mock.lastCall?.[0].windows[0].geometry).toEqual(geometry);
    Object.defineProperty(child, 'closed', { configurable: true, value: true });
    vi.advanceTimersByTime(500);
    expect(changed.mock.lastCall?.[0].windows).toHaveLength(0);
    stop();
  });
  it('recalcula as medidas reais da janela filha em resize e orientação', () => {
    const { manager, stop, child, changed } = setup();
    manager.open();
    Object.defineProperty(child, 'innerWidth', { configurable: true, value: 1080 });
    Object.defineProperty(child, 'innerHeight', { configurable: true, value: 1920 });
    child.dispatchEvent(new Event('orientationchange'));
    expect(changed.mock.lastCall?.[0].windows[0]?.geometry).toMatchObject({
      width: 1080,
      height: 1920,
    });
    Object.defineProperty(child, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(child, 'innerHeight', { configurable: true, value: 1080 });
    child.dispatchEvent(new Event('resize'));
    expect(changed.mock.lastCall?.[0].windows[0]?.geometry).toMatchObject({
      width: 1920,
      height: 1080,
    });
    stop();
  });
  it('does not open windows in a tab coordinated elsewhere', () => {
    const { manager, stop, open, listeners } = setup();
    for (const listener of listeners)
      listener(
        new MessageEvent('message', { data: { type: 'heartbeat', id: 'older', startedAt: 0 } }),
      );
    expect(manager.open()).toBeNull();
    expect(open).not.toHaveBeenCalled();
    stop();
  });
});

it('passes custom settings to the static shell without losing existing URL parameters', () => {
  vi.useFakeTimers();
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const child = frame.contentWindow!;
  child.document.body.innerHTML = '<div id="stage"></div>';
  const open = vi.spyOn(window, 'open').mockReturnValue(child);
  const changed = vi.fn();
  const manager = new WindowManager('room', 'user', changed, {
    window, channel: new BroadcastChannel('example:room:user'), id: 'owner',
  }, {
    popupUrl: '/assets/view.html?theme=dark#view', channelPrefix: 'example:',
    windowNamePrefix: 'view-', rootId: 'stage', title: 'A & B',
  });
  const stop = manager.start();
  vi.advanceTimersByTime(ELECTION_MS);
  manager.open();
  const [href, name] = open.mock.calls[0];
  const url = new URL(String(href));
  expect(url.pathname).toBe('/assets/view.html');
  expect(url.hash).toBe('#view');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    theme: 'dark', channel: 'example:room:user', rootId: 'stage', title: 'A & B',
  });
  expect(name).toBe(`view-${url.searchParams.get('id')}`);
  expect(changed.mock.lastCall?.[0].windows[0].root.id).toBe('stage');
  expect(child.document.title).toBe('A & B');
  stop();
});
