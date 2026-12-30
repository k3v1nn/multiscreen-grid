import type { WindowManager } from './WindowManager.js';

/** Experimental DOM interfaces, kept at the browser boundary until lib.dom includes them. */
export interface ManagedScreen extends Screen {
  availLeft: number;
  availTop: number;
  left: number;
  top: number;
  isPrimary: boolean;
}

export interface ScreenDetails extends EventTarget {
  screens: readonly ManagedScreen[];
  currentScreen: ManagedScreen;
}

export interface ScreenWindow extends Window {
  getScreenDetails?: () => Promise<ScreenDetails>;
}

/** Permission is requested only by distribute(), called directly from a user gesture. */
export class ScreenWindows {
  private details?: ScreenDetails;
  private readonly opened = new Map<string, Window>();
  private active = true;

  constructor(
    private readonly manager: WindowManager,
    private readonly source: ScreenWindow,
    private readonly denied: () => void,
  ) {}

  async distribute() {
    if (!this.source.getScreenDetails) {
      this.denied();
      return;
    }
    try {
      const details = await this.source.getScreenDetails();
      if (!this.active) return;
      this.details?.removeEventListener('screenschange', this.reconcile);
      this.details = details;
      details.addEventListener('screenschange', this.reconcile);
      this.reconcile();
    } catch {
      if (this.active) this.denied();
    }
  }

  private readonly reconcile = () => {
    if (!this.active || !this.details) return;
    const { screens, currentScreen } = this.details;
    const extra = screens.filter(
      (screen) => screen !== currentScreen && screen.availWidth > 0 && screen.availHeight > 0,
    );
    const ids = new Set(extra.map((screen) => `${screen.left}:${screen.top}`));
    for (const [id, child] of this.opened) {
      if (!ids.has(id) || child.closed) {
        if (!child.closed) child.close();
        this.opened.delete(id);
      }
    }
    for (const screen of extra) {
      const id = `${screen.left}:${screen.top}`;
      if (this.opened.has(id)) continue;
      const child = this.manager.open(
        `popup,left=${screen.availLeft},top=${screen.availTop},width=${screen.availWidth},height=${screen.availHeight}`,
      );
      if (!child) continue;
      this.opened.set(id, child);
      child.addEventListener(
        'load',
        () => {
          if (!this.active || child.closed) return;
          // Fullscreen may be denied after navigation/user activation expires. The normal
          // popup remains usable, and its actual geometry (not this request) drives layout.
          const element = child.document.documentElement;
          const request = element.requestFullscreen as
            ((options: FullscreenOptions & { screen: ManagedScreen }) => Promise<void>) | undefined;
          if (request) void request.call(element, { screen }).catch(() => {});
        },
        { once: true },
      );
    }
  };

  stop() {
    this.active = false;
    this.details?.removeEventListener('screenschange', this.reconcile);
    this.opened.clear();
  }
}
