export const HEARTBEAT_MS = 1000;
export const ORPHAN_MS = 5000;
/**
 * Folga da janela extra (parte passiva) sem batimento do dono antes de se fechar. A tela principal
 * pode ficar ocupada por vários segundos decodificando vídeo e reorganizando a grade, e a janela
 * congelada não pode confundir isso com um dono morto; 15 s mantém a limpeza de órfãs (o dono
 * fechado é detectado no tique seguinte) sem fechar janela viva.
 */
export const WINDOW_HEARTBEAT_GRACE_MS = 15_000;
export const ELECTION_MS = 200;

export interface WindowGeometry {
  screenId: string;
  width: number;
  height: number;
  x: number;
  y: number;
}

export type GridMessage =
  | { type: 'candidate'; id: string; startedAt: number }
  | { type: 'heartbeat'; id: string; startedAt: number }
  | { type: 'hello' | 'geometry'; ownerId: string; windowId: string; geometry: WindowGeometry }
  | { type: 'bye'; ownerId: string; windowId: string }
  | { type: 'assign'; ownerId: string; windowId: string; tileIds: string[] }
  | { type: 'close-all'; ownerId: string };

export interface GridChannel {
  postMessage(message: GridMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  close(): void;
}

export function channelName(sessionId: string, userId?: string, prefix = "multiscreen-grid:"): string {
  return `${prefix}${sessionId}:${userId ?? ''}`;
}

export function isGridMessage(value: unknown): value is GridMessage {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false;
  if (value.type === 'candidate' || value.type === 'heartbeat') {
    return (
      'id' in value &&
      typeof value.id === 'string' &&
      'startedAt' in value &&
      typeof value.startedAt === 'number' &&
      Number.isFinite(value.startedAt)
    );
  }
  if (!('ownerId' in value) || typeof value.ownerId !== 'string') return false;
  if (value.type === 'close-all') return true;
  if (!('windowId' in value) || typeof value.windowId !== 'string') return false;
  if (value.type === 'bye') return true;
  if (value.type === 'assign')
    return (
      'tileIds' in value &&
      Array.isArray(value.tileIds) &&
      value.tileIds.every((id: unknown) => typeof id === 'string')
    );
  if (value.type !== 'hello' && value.type !== 'geometry') return false;
  if (!('geometry' in value) || typeof value.geometry !== 'object' || value.geometry === null)
    return false;
  const g = value.geometry;
  return (
    'screenId' in g &&
    typeof g.screenId === 'string' &&
    ['width', 'height', 'x', 'y'].every(
      (key) =>
        key in g && typeof Reflect.get(g, key) === 'number' && Number.isFinite(Reflect.get(g, key)),
    )
  );
}

/** Oldest live tab wins; id resolves simultaneous mounts. No storage lock or second media connection. */
export class CoordinatorElection {
  private readonly peers = new Map<string, { startedAt: number; seenAt: number }>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private coordinator = false;
  private ready = false;
  private readonly startedAt = Date.now();

  constructor(
    private readonly channel: GridChannel,
    readonly id: string,
    private readonly changed: (coordinator: boolean) => void,
  ) {}

  private readonly receive = (event: MessageEvent<unknown>) => {
    const message = event.data;
    if (
      !isGridMessage(message) ||
      (message.type !== 'candidate' && message.type !== 'heartbeat') ||
      message.id === this.id
    )
      return;
    const fresh = !this.peers.has(message.id);
    this.peers.set(message.id, { startedAt: message.startedAt, seenAt: Date.now() });
    // Immediately answer newcomers, so a later tab cannot briefly take ownership.
    if (fresh) this.announce();
    if (this.ready) this.elect();
  };

  private announce() {
    this.channel.postMessage({
      type: this.coordinator ? 'heartbeat' : 'candidate',
      id: this.id,
      startedAt: this.startedAt,
    });
  }

  private elect() {
    const now = Date.now();
    for (const [id, peer] of this.peers) if (now - peer.seenAt >= ORPHAN_MS) this.peers.delete(id);
    const winner = [
      ...this.peers,
      [this.id, { startedAt: this.startedAt, seenAt: now }] as const,
    ].sort(
      ([a, first], [b, second]) => first.startedAt - second.startedAt || a.localeCompare(b),
    )[0];
    const next = winner?.[0] === this.id;
    if (next !== this.coordinator) {
      this.coordinator = next;
      this.changed(next);
    }
  }

  start() {
    this.channel.addEventListener('message', this.receive);
    this.announce();
    this.settle = setTimeout(() => {
      this.ready = true;
      this.elect();
      this.announce();
    }, ELECTION_MS);
    this.timer = setInterval(() => {
      if (this.ready) this.elect();
      this.announce();
    }, HEARTBEAT_MS);
    return () => {
      clearInterval(this.timer);
      clearTimeout(this.settle);
      this.channel.removeEventListener('message', this.receive);
    };
  }
}
