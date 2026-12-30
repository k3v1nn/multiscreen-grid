import { afterEach, expect, it, vi } from 'vitest';
import html from '../public/popup.html?raw';
import { WINDOW_HEARTBEAT_GRACE_MS } from '../src/core/protocol.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * A janela extra é estática (sem bundle): o teste executa o script real do HTML em vez de uma
 * reimplementação. Ele precisa tolerar batimento atrasado do dono e tique congelado da própria
 * janela sem se fechar — fechar a grade do observador no meio de uma reorganização era a falha
 * intermitente do e2e (`rodada-3a-monitores`).
 */
function start() {
  vi.useFakeTimers();
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('Missing static bootstrap');
  const listeners = new Map<string, (event: { data: unknown }) => void>();
  const postMessage = vi.fn();
  class Channel {
    postMessage = postMessage;
    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      listeners.set(type, listener);
    }
    close = vi.fn();
  }
  const close = vi.fn();
  const events = new Map<string, () => void>();
  const opener = { closed: false };
  const child = {
    opener,
    close,
    addEventListener: (type: string, listener: () => void) => events.set(type, listener),
  };
  const run = new Function(
    'window',
    'location',
    'BroadcastChannel',
    'screen',
    'innerWidth',
    'innerHeight',
    'screenX',
    'screenY',
    'document',
    script,
  );
  run(
    child,
    { search: '?owner=main&id=extra&channel=test' },
    Channel,
    { availLeft: 1920, availTop: 0 },
    960,
    720,
    1920,
    0,
    document,
  );
  return { close, events, listeners, opener, postMessage };
}

it('anuncia a geometria e não fecha com o batimento atrasado do dono', () => {
  const { close, listeners, postMessage } = start();
  expect(postMessage).toHaveBeenCalledWith({
    type: 'hello',
    ownerId: 'main',
    windowId: 'extra',
    geometry: { screenId: '1920:0', width: 960, height: 720, x: 1920, y: 0 },
  });

  // Seis segundos sem batimento (dono ocupado) não bastam para fechar.
  vi.advanceTimersByTime(6000);
  expect(close).not.toHaveBeenCalled();

  // Batimento de outro dono não conta.
  listeners.get('message')?.({ data: { type: 'heartbeat', id: 'foreign' } });
  vi.advanceTimersByTime(WINDOW_HEARTBEAT_GRACE_MS - 6_500);
  expect(close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(close).toHaveBeenCalled();
});

it('um tique atrasado da própria janela renova a folga em vez de fechar', () => {
  const { close } = start();
  // Janela congelada por 20 s: o próximo tique percebe o atraso e recomeça a contagem.
  vi.setSystemTime(Date.now() + 20_000);
  vi.advanceTimersByTime(500);
  expect(close).not.toHaveBeenCalled();

  vi.advanceTimersByTime(WINDOW_HEARTBEAT_GRACE_MS + 1000);
  expect(close).toHaveBeenCalled();
});

it('fecha no tique seguinte quando o dono fechou e envia bye ao ser descartada', () => {
  const { close, events, opener, postMessage } = start();
  opener.closed = true;
  vi.advanceTimersByTime(500);
  expect(close).toHaveBeenCalled();

  events.get('pagehide')?.();
  expect(postMessage).toHaveBeenCalledWith({ type: 'bye', ownerId: 'main', windowId: 'extra' });
  expect(vi.getTimerCount()).toBe(0);
});

it('mantém a folga do HTML igual à constante que o resto do app conhece', () => {
  const literal = Number(/lastHeartbeat\s*>=\s*(\d+)/.exec(html)?.[1]);
  expect(literal).toBe(WINDOW_HEARTBEAT_GRACE_MS);
});

import { createPopupHtml } from '../src/core/createPopupHtml.js';

it('serves the same shell from the helper and the static asset', () => {
  expect(createPopupHtml()).toBe(html);
});
