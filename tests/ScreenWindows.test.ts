import { describe, expect, it, vi } from 'vitest';
import {
  ScreenWindows,
  type ManagedScreen,
  type ScreenDetails,
  type ScreenWindow,
} from '../src/core/ScreenWindows.js';
import { WindowManager } from '../src/core/WindowManager.js';
import type { GridChannel } from '../src/core/protocol.js';

it('opens each extra screen with its usable bounds and tolerates fullscreen denial', async () => {
  vi.useFakeTimers();
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const child = iframe.contentWindow;
  if (!child) throw new Error('Missing child');
  child.document.body.innerHTML = '<div id="multiscreen-grid-root"></div>';
  const main = {
    left: 0,
    top: 0,
    availLeft: 0,
    availTop: 0,
    availWidth: 1920,
    availHeight: 1080,
  } as ManagedScreen;
  const extra = {
    left: 1920,
    top: 0,
    availLeft: 1920,
    availTop: 20,
    availWidth: 2560,
    availHeight: 1420,
  } as ManagedScreen;
  const details = Object.assign(new EventTarget(), {
    screens: [main, extra],
    currentScreen: main,
  }) satisfies ScreenDetails;
  const open = vi.spyOn(window, 'open').mockReturnValue(child);
  const fullscreen = vi.fn().mockRejectedValue(new Error('Activation expired'));
  child.document.documentElement.requestFullscreen = fullscreen;
  const close = vi.spyOn(child, 'close').mockImplementation(() => {});
  const channel: GridChannel = {
    postMessage: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    close: vi.fn(),
  };
  const manager = new WindowManager('session', 'user', vi.fn(), { window, channel, id: 'main' });
  const stop = manager.start();
  vi.advanceTimersByTime(200);
  const denied = vi.fn();
  const screens = new ScreenWindows(
    manager,
    Object.assign(window, { getScreenDetails: vi.fn().mockResolvedValue(details) }),
    denied,
  );
  await screens.distribute();
  expect(open).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.any(String),
    'popup,left=1920,top=20,width=2560,height=1420',
  );
  child.dispatchEvent(new Event('load'));
  await Promise.resolve();
  expect(fullscreen).toHaveBeenCalledWith({ screen: extra });
  expect(denied).not.toHaveBeenCalled();
  await screens.distribute();
  expect(open).toHaveBeenCalledOnce();
  details.screens = [main];
  details.dispatchEvent(new Event('screenschange'));
  expect(close).toHaveBeenCalledOnce();
  screens.stop();
  stop();
  iframe.remove();
  delete (window as ScreenWindow).getScreenDetails;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('permission fallback', () => {
  it('reports absent or rejected permission without opening a window', async () => {
    const denied = vi.fn();
    const manager = {} as WindowManager;
    const absent = new ScreenWindows(manager, {} as ScreenWindow, denied);
    await absent.distribute();
    const rejected = new ScreenWindows(
      manager,
      { getScreenDetails: () => Promise.reject(new Error('Denied')) } as ScreenWindow,
      denied,
    );
    await rejected.distribute();
    expect(denied).toHaveBeenCalledTimes(2);
    absent.stop();
    rejected.stop();
  });
});
