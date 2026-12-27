export interface SidebarWebviewLike {
  html: string;
  options?: Record<string, unknown>;
  postMessage(message: unknown): Promise<unknown> | unknown;
  onDidReceiveMessage?: (listener: (message: unknown) => void) => unknown;
}

export interface SidebarViewLike {
  visible?: boolean;
  webview: SidebarWebviewLike;
  onDidDispose?: (listener: () => void) => unknown;
  onDidChangeVisibility?: (listener: () => void) => unknown;
}

export interface SidebarSettingsLike {
  workspaceRoot: string;
  host: string;
  port: number;
  [key: string]: unknown;
}

export interface SidebarHealthLike {
  ok?: boolean;
  workspaceRoot?: string | null;
  [key: string]: unknown;
}

export interface SidebarRuntimeStateLike {
  settings: SidebarSettingsLike | null;
  health: SidebarHealthLike | null;
  [key: string]: unknown;
}

interface RefreshHealthCache {
  view: SidebarViewLike;
  revision: number;
  workspaceRoot: string;
  host: string;
  port: number;
  health: SidebarHealthLike | null;
}

export interface SidebarLifecycleDeps {
  readRuntimeState: () => Promise<SidebarRuntimeStateLike>;
  getSidebarState: (runtimeState: SidebarRuntimeStateLike) => Promise<unknown>;
  renderLoadingHtml: () => string;
  renderStateHtml: (state: unknown) => string;
  renderErrorHtml: (error: unknown) => string;
  renderFatalHtml: (error: unknown) => string;
  getBridgeSettings: () => SidebarSettingsLike;
  fetchDaemonHealth: () => Promise<SidebarHealthLike | null>;
  daemonMatchesWorkspace: (settings: SidebarSettingsLike, health: SidebarHealthLike | null) => boolean;
  samePath: (left: string, right: string) => boolean;
  fetchRecentActivity: (limit: number) => Promise<unknown[]>;
  renderHistoryContent: (input: { entries?: unknown[]; error?: string }) => string;
  errorMessage: (error: unknown) => string;
  log?: (message: string) => void;
  onRefreshCompleted?: (durationMs: number) => void;
  onRefreshFailed?: (durationMs: number, reason: string) => void;
}

export class SidebarLifecycleController {
  deps: SidebarLifecycleDeps;
  view: SidebarViewLike | null;
  hasRendered: boolean;
  refreshRevision: number;
  lastRefreshCache: RefreshHealthCache | null;

  constructor(deps: SidebarLifecycleDeps) {
    this.deps = deps;
    this.view = null;
    this.hasRendered = false;
    this.refreshRevision = 0;
    this.lastRefreshCache = null;
  }

  attachView(view: SidebarViewLike) {
    this.view = view;
    this.refreshRevision += 1;
    this.lastRefreshCache = null;
    this.hasRendered = false;
  }

  detachView(view: SidebarViewLike) {
    if (this.view === view) {
      this.view = null;
      this.refreshRevision += 1;
      this.lastRefreshCache = null;
      this.hasRendered = false;
    }
  }

  isCurrent(view: SidebarViewLike | null, revision: number): boolean {
    return Boolean(view && this.view === view && this.refreshRevision === revision);
  }

  async refresh(runtimeState: SidebarRuntimeStateLike | null = null): Promise<SidebarRuntimeStateLike | null> {
    const view = this.view;
    if (!view) {
      return null;
    }
    const revision = ++this.refreshRevision;
    const startedAt = Date.now();
    if (!this.hasRendered) {
      view.webview.html = this.deps.renderLoadingHtml();
      this.hasRendered = true;
    }

    try {
      const effectiveRuntimeState = runtimeState || (await this.deps.readRuntimeState());
      if (!this.isCurrent(view, revision)) {
        return null;
      }
      const state = await this.deps.getSidebarState(effectiveRuntimeState);
      if (!this.isCurrent(view, revision)) {
        return null;
      }
      if (effectiveRuntimeState?.settings) {
        this.lastRefreshCache = {
          view,
          revision,
          workspaceRoot: effectiveRuntimeState.settings.workspaceRoot,
          host: effectiveRuntimeState.settings.host,
          port: effectiveRuntimeState.settings.port,
          health: effectiveRuntimeState.health || null
        };
      } else {
        this.lastRefreshCache = null;
      }
      view.webview.html = this.deps.renderStateHtml(state);
      this.hasRendered = true;
      const durationMs = Date.now() - startedAt;
      if (this.deps.onRefreshCompleted) {
        this.deps.onRefreshCompleted(durationMs);
      } else {
        this.deps.log?.(`Sidebar refresh completed in ${durationMs}ms.`);
      }
      return effectiveRuntimeState;
    } catch (error) {
      if (!this.isCurrent(view, revision)) {
        return null;
      }
      this.lastRefreshCache = null;
      const reason = this.deps.errorMessage(error);
      const durationMs = Date.now() - startedAt;
      if (this.deps.onRefreshFailed) {
        this.deps.onRefreshFailed(durationMs, reason);
      } else {
        this.deps.log?.(`Sidebar refresh failed after ${durationMs}ms: ${reason}`);
      }
      try {
        view.webview.html = this.deps.renderErrorHtml(error);
      } catch (renderError) {
        if (this.isCurrent(view, revision)) {
          view.webview.html = this.deps.renderFatalHtml(renderError);
        }
      }
      this.hasRendered = true;
      return null;
    }
  }

  canReuseRefreshHealth(view: SidebarViewLike, revision: number, settings: SidebarSettingsLike): boolean {
    const cache = this.lastRefreshCache;
    if (!cache || cache.view !== view || cache.revision !== revision) {
      return false;
    }
    return (
      cache.host === settings.host
      && cache.port === settings.port
      && this.deps.samePath(cache.workspaceRoot, settings.workspaceRoot)
    );
  }

  async loadHistory(requestId: string, options: { fromRefresh?: boolean } = {}): Promise<void> {
    const view = this.view;
    if (!view) {
      return;
    }
    const revision = this.refreshRevision;
    let html: string;
    try {
      const settings = this.deps.getBridgeSettings();
      const health = options.fromRefresh === true && this.canReuseRefreshHealth(view, revision, settings)
        ? this.lastRefreshCache!.health
        : await this.deps.fetchDaemonHealth();
      if (!this.isCurrent(view, revision)) {
        return;
      }
      if (!health?.ok || !health.workspaceRoot || !this.deps.daemonMatchesWorkspace(settings, health)) {
        throw new Error("Connect the bridge to this workspace to view its history.");
      }
      const entries = await this.deps.fetchRecentActivity(10);
      if (!this.isCurrent(view, revision)) {
        return;
      }
      html = this.deps.renderHistoryContent({ entries });
    } catch (error) {
      if (!this.isCurrent(view, revision)) {
        return;
      }
      html = this.deps.renderHistoryContent({ error: this.deps.errorMessage(error) });
    }
    if (this.isCurrent(view, revision)) {
      await view.webview.postMessage({ type: "historyLoaded", requestId, html });
    }
  }
}
