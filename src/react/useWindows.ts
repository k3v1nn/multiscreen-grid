import { useEffect, useRef, useState } from 'react';
import { channelName } from '../core/protocol.js';
import { ScreenWindows, type ScreenWindow } from '../core/ScreenWindows.js';
import { WindowManager, type WindowManagerState, type WindowOptions } from '../core/WindowManager.js';

export interface WindowsController extends WindowManagerState {
  supported: boolean;
  screenAPI: boolean;
  denied: boolean;
  ready: boolean;
  open: () => void;
  distribute: () => void;
  close: () => void;
  manager: WindowManager | null;
}

export function useWindows(sessionId: string, userId?: string, options: WindowOptions = {}): WindowsController {
  const { popupUrl, rootId, windowNamePrefix, channelPrefix, title } = options;
  const [state, setState] = useState<WindowManagerState & { manager: WindowManager | null }>({
    coordinator: false,
    blocked: false,
    windows: [],
    manager: null,
  });
  const [denied, setDenied] = useState(false);
  const [ready, setReady] = useState(false);
  const manager = useRef<WindowManager | null>(null);
  const screens = useRef<ScreenWindows | null>(null);
  const supported = typeof BroadcastChannel !== 'undefined';
  const screenAPI = typeof window !== 'undefined' && 'getScreenDetails' in window;
  useEffect(() => {
    if (!supported) return;
    setReady(false);
    setDenied(false);
    setState({ coordinator: false, blocked: false, windows: [], manager: null });
    const instance = new WindowManager(
      sessionId,
      userId,
      (next) => setState({ ...next, manager: instance }),
      {
        window,
        channel: new BroadcastChannel(channelName(sessionId, userId, channelPrefix)),
        id: crypto.randomUUID(),
      },
      { popupUrl, rootId, windowNamePrefix, channelPrefix, title },
    );
    manager.current = instance;
    const screenWindows = new ScreenWindows(instance, window as ScreenWindow, () =>
      setDenied(true),
    );
    screens.current = screenWindows;
    const stop = instance.start();
    // Distinguish the initial election from an elected coordinator in another tab.
    const settled = setTimeout(() => setReady(true), 250);
    return () => {
      clearTimeout(settled);
      screenWindows.stop();
      stop();
      manager.current = null;
      screens.current = null;
    };
  }, [sessionId, userId, supported, popupUrl, rootId, windowNamePrefix, channelPrefix, title]);
  return {
    ...state,
    supported,
    screenAPI,
    denied,
    ready,
    open: () => {
      manager.current?.open();
    },
    distribute: () => {
      void screens.current?.distribute();
    },
    close: () => {
      manager.current?.closeAll();
    },
  };
}
