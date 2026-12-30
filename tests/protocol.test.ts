import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CoordinatorElection,
  ELECTION_MS,
  ORPHAN_MS,
  channelName,
  isGridMessage,
  type GridChannel,
  type GridMessage,
} from '../src/core/protocol.js';

export class FakeChannel implements GridChannel {
  readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();
  readonly messages: GridMessage[] = [];
  constructor(private readonly peers: Set<FakeChannel> = new Set()) {
    peers.add(this);
  }
  postMessage(message: GridMessage) {
    this.messages.push(message);
    for (const peer of this.peers) if (peer !== this) peer.emit(message);
  }
  emit(message: unknown) {
    for (const listener of this.listeners) listener(new MessageEvent('message', { data: message }));
  }
  addEventListener(_type: 'message', listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'message', listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.delete(listener);
  }
  close() {
    this.peers.delete(this);
    this.listeners.clear();
  }
}

afterEach(() => vi.useRealTimers());

describe('grid protocol and election', () => {
  it('scopes channels to session and observer identity', () => {
    expect(channelName('session', 'user')).toBe('multiscreen-grid:session:user');
    expect(channelName('session')).toBe('multiscreen-grid:session:');
  });
  it('validates all message variants and rejects untrusted shapes', () => {
    const messages: GridMessage[] = [
      { type: 'candidate', id: 'a', startedAt: 0 },
      { type: 'heartbeat', id: 'a', startedAt: 0 },
      {
        type: 'hello',
        ownerId: 'a',
        windowId: 'b',
        geometry: { screenId: '0:0', width: 500, height: 400, x: 0, y: 0 },
      },
      {
        type: 'geometry',
        ownerId: 'a',
        windowId: 'b',
        geometry: { screenId: '0:0', width: 500, height: 400, x: 0, y: 0 },
      },
      { type: 'bye', ownerId: 'a', windowId: 'b' },
      { type: 'assign', ownerId: 'a', windowId: 'b', tileIds: ['x'] },
      { type: 'close-all', ownerId: 'a' },
    ];
    messages.forEach((message) => expect(isGridMessage(message)).toBe(true));
    [
      null,
      {},
      { type: 'unknown' },
      { type: 'heartbeat', id: 'a', startedAt: NaN },
      { ...messages[2], geometry: { width: NaN } },
      { type: 'assign', ownerId: 'a', windowId: 'b', tileIds: [1] },
    ].forEach((message) => expect(isGridMessage(message)).toBe(false));
  });
  it('elects one tab, answers newcomers, and takes over after heartbeat expiry', () => {
    vi.useFakeTimers();
    const peers = new Set<FakeChannel>();
    const a = new FakeChannel(peers);
    const b = new FakeChannel(peers);
    const changedA = vi.fn();
    const changedB = vi.fn();
    const stopA = new CoordinatorElection(a, 'a', changedA).start();
    const stopB = new CoordinatorElection(b, 'b', changedB).start();
    vi.advanceTimersByTime(ELECTION_MS);
    expect(changedA).toHaveBeenLastCalledWith(true);
    expect(changedB).not.toHaveBeenCalled();
    const c = new FakeChannel(peers);
    const changedC = vi.fn();
    const stopC = new CoordinatorElection(c, 'c', changedC).start();
    vi.advanceTimersByTime(ELECTION_MS);
    expect(changedC).not.toHaveBeenCalled();
    expect(a.messages.some((message) => message.type === 'heartbeat')).toBe(true);
    stopA();
    a.close();
    vi.advanceTimersByTime(ORPHAN_MS + 1000);
    expect(changedB).toHaveBeenLastCalledWith(true);
    expect(changedC).not.toHaveBeenCalled();
    stopB();
    stopC();
    expect(vi.getTimerCount()).toBe(0);
  });
});
