import { mirrorStyles } from './mirrorStyles.js';
import {
  channelName,
  CoordinatorElection,
  isGridMessage,
  type GridChannel,
  type WindowGeometry,
} from './protocol.js';

export interface ExtraWindow {
  id: string;
  window: Window;
  root: HTMLElement;
  geometry: WindowGeometry;
  /** Ordinal presentation metadata: the primary screen is 1, and extra windows start at 2. */
  screenNumber: number;
  windowNumber: number;
}

export interface WindowManagerState {
  coordinator: boolean;
  windows: ExtraWindow[];
  blocked: boolean;
}

interface ManagedWindow {
  window: Window;
  ready?: Omit<ExtraWindow, 'screenNumber' | 'windowNumber'>;
  dispose?: () => void;
}

export interface WindowOptions {
  popupUrl?: string;
  rootId?: string;
  windowNamePrefix?: string;
  channelPrefix?: string;
  title?: string;
}

export interface WindowEnvironment {
  window: Window;
  channel: GridChannel;
  id: string;
}

/** Owns only extra grids, never a media service. All their React trees belong to the opener. */
export class WindowManager {
  private readonly entries = new Map<string, ManagedWindow>();
  private coordinator = false;
  private blocked = false;
  private active = false;
  private stopElection?: () => void;
  private sweep?: ReturnType<typeof setInterval>;
  private readonly name: string;
  readonly id: string;

  constructor(
    sessionId: string,
    userId: string | undefined,
    private readonly changed: (state: WindowManagerState) => void,
    private readonly environment: WindowEnvironment,
    private readonly options: WindowOptions = {},
  ) {
    this.name = channelName(sessionId, userId, options.channelPrefix);
    this.id = environment.id;
  }

  private publish() {
    if (!this.active) return;
    const windows = [...this.entries.values()]
      .flatMap((entry) => (entry.ready ? [entry.ready] : []))
      .map((ready, index) => ({ ...ready, screenNumber: index + 2, windowNumber: index + 1 }));
    this.changed({
      coordinator: this.coordinator,
      blocked: this.blocked,
      windows,
    });
  }

  private readonly receive = (event: MessageEvent<unknown>) => {
    const message = event.data;
    if (
      !isGridMessage(message) ||
      !('ownerId' in message) ||
      message.ownerId !== this.id ||
      !('windowId' in message)
    )
      return;
    if (message.type === 'bye') {
      this.remove(message.windowId);
      return;
    }
    if (message.type !== 'hello' && message.type !== 'geometry') return;
    const entry = this.entries.get(message.windowId);
    if (!entry) return;
    this.ready(message.windowId);
    if (entry.ready) {
      entry.ready = { ...entry.ready, geometry: message.geometry };
      this.publish();
    }
  };

  private ready(id: string) {
    const entry = this.entries.get(id);
    if (!entry || entry.ready || entry.window.closed) return;
    const root = entry.window.document.getElementById(this.options.rootId ?? 'multiscreen-grid-root');
    if (!root) return;
    const child = entry.window;
    const disposeStyles = mirrorStyles(this.environment.window.document, child.document);
    if (this.options.title !== undefined) child.document.title = this.options.title;
    entry.ready = {
      id,
      window: child,
      root,
      geometry: {
        screenId: '',
        width: child.innerWidth,
        height: child.innerHeight,
        x: child.screenX,
        y: child.screenY,
      },
    };
    const reportSize = () => {
      const ready = entry.ready;
      if (!ready) return;
      const geometry = {
        ...ready.geometry,
        width: child.innerWidth,
        height: child.innerHeight,
        x: child.screenX,
        y: child.screenY,
      };
      if (
        geometry.width === ready.geometry.width &&
        geometry.height === ready.geometry.height &&
        geometry.x === ready.geometry.x &&
        geometry.y === ready.geometry.y
      ) {
        return;
      }
      entry.ready = { ...ready, geometry };
      this.publish();
    };
    child.addEventListener('resize', reportSize);
    child.addEventListener('orientationchange', reportSize);
    entry.dispose = () => {
      disposeStyles();
      child.removeEventListener('resize', reportSize);
      child.removeEventListener('orientationchange', reportSize);
    };
    this.publish();
  }

  private remove(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.dispose?.();
    this.entries.delete(id);
    this.publish();
  }

  start() {
    this.active = true;
    const { channel } = this.environment;
    channel.addEventListener('message', this.receive);
    const election = new CoordinatorElection(channel, this.id, (coordinator) => {
      this.coordinator = coordinator;
      if (!coordinator) this.closeAll();
      this.publish();
    });
    this.stopElection = election.start();
    this.sweep = setInterval(() => {
      for (const [id, entry] of this.entries) if (entry.window.closed) this.remove(id);
    }, 500);
    this.environment.window.addEventListener('pagehide', this.closeAll);
    return () => {
      this.closeAll();
      this.active = false;
      this.stopElection?.();
      clearInterval(this.sweep);
      channel.removeEventListener('message', this.receive);
      this.environment.window.removeEventListener('pagehide', this.closeAll);
      channel.close();
    };
  }

  open(features = 'popup,width=960,height=720'): Window | null {
    if (!this.coordinator || !this.active) return null;
    const id = crypto.randomUUID();
    const url = new URL(this.options.popupUrl ?? '/popup.html', this.environment.window.location.href);
    if (url.origin !== this.environment.window.location.origin) {
      throw new Error('Popup must be same-origin');
    }
    url.searchParams.set('channel', this.name);
    url.searchParams.set('owner', this.id);
    url.searchParams.set('id', id);
    url.searchParams.set('rootId', this.options.rootId ?? 'multiscreen-grid-root');
    if (this.options.title !== undefined) url.searchParams.set('title', this.options.title);
    const child = this.environment.window.open(
      url.href,
      `${this.options.windowNamePrefix ?? 'multiscreen-grid-'}${id}`,
      features,
    );
    this.blocked = child === null;
    if (!child) {
      this.publish();
      return null;
    }
    this.entries.set(id, { window: child });
    child.addEventListener('load', () => this.ready(id), { once: true });
    // Also supports an already-loaded document (including the component-test window).
    this.ready(id);
    this.publish();
    return child;
  }

  assign(assignments: ReadonlyMap<string, { ids: string[] }>) {
    for (const [id] of this.entries) {
      this.environment.channel.postMessage({
        type: 'assign',
        ownerId: this.id,
        windowId: id,
        tileIds: assignments.get(id)?.ids ?? [],
      });
    }
  }

  readonly closeAll = () => {
    this.environment.channel.postMessage({ type: 'close-all', ownerId: this.id });
    for (const entry of this.entries.values()) {
      entry.dispose?.();
      entry.window.close();
    }
    this.entries.clear();
    this.publish();
  };
}
