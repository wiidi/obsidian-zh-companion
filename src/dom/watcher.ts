import { App, EventRef, Notice } from "obsidian";
import { TranslationManager } from "../translator/manager";
import { PluginSettings, ProviderType } from "../translator/types";
import {
  extractTranslatableBlocks,
  MARKER_ATTR,
  shouldTranslateText
} from "./extractor";
import {
  clearTranslations,
  isTranslationsHidden,
  renderBlockTranslation,
  setTranslationsHidden
} from "./renderer";

type SurfaceKind = "release-notes" | "plugin-details";

interface SurfaceState {
  kind: SurfaceKind;
  rootEl: HTMLElement;
  toolbarEl: HTMLElement;
  translateBtn: HTMLButtonElement;
  toggleBtn: HTMLButtonElement;
  retranslateBtn: HTMLButtonElement;
  statusEl: HTMLSpanElement;
  engineSelectEl: HTMLSelectElement;
  fingerprint: string;
  translated: boolean;
  translating: boolean;
  abortController: AbortController | null;
}

interface MarketState {
  modalEl: HTMLElement;
  barEl: HTMLElement;
  toggleBtn: HTMLButtonElement;
  statusEl: HTMLSpanElement;
  engineSelectEl: HTMLSelectElement;
  hidden: boolean;
  intersectionObserver: IntersectionObserver | null;
  pendingCards: Set<HTMLElement>;
  flushTimer: number | null;
  flushing: boolean;
  translatedCount: number;
}

export class CompanionWatcher {
  private observers = new Map<Document, MutationObserver>();
  private docCleanups = new Map<Document, () => void>();
  private windowListeners: Array<() => void> = [];
  private activeDocPollTimer: number | null = null;
  private surfaces = new Map<HTMLElement, SurfaceState>();
  private markets = new Map<HTMLElement, MarketState>();
  private eventRefs: EventRef[] = [];
  private scanTimer: number | null = null;

  constructor(
    private readonly app: App,
    private readonly manager: TranslationManager,
    private readonly getSettings: () => PluginSettings,
    private readonly onProviderChange?: (provider: ProviderType) => Promise<void>
  ) {}

  start(): void {
    this.observeDocument(document);
    this.syncActiveDocument();

    this.eventRefs.push(
      this.app.workspace.on("active-leaf-change", () => {
        this.syncActiveDocument();
        this.scheduleScan();
      }),
      this.app.workspace.on("layout-change", () => {
        this.syncActiveDocument();
        this.scheduleScan();
      }),
      this.app.workspace.on("window-open", (_win, windowObj) => {
        if (windowObj?.document) {
          this.observeDocument(windowObj.document);
          this.scheduleScan();
        }
      }),
      this.app.workspace.on("window-close", (_win, windowObj) => {
        if (windowObj?.document) {
          this.unobserveDocument(windowObj.document);
        }
      })
    );

    // Obsidian 1.15+ opens Settings and Community Plugins in standalone popout modal windows
    // (`body.is-popout-modal`) that do not trigger `workspace.on("window-open")`.
    // Obsidian updates global `activeDocument` and relays UI events from popouts to main `window`.
    const onRelayedOrWindowEvent = (evt: Event) => {
      const targetDoc = getEventTargetDocument(evt);
      if (targetDoc && !this.observers.has(targetDoc)) {
        this.observeDocument(targetDoc);
        this.scheduleScan();
      }
      this.syncActiveDocument();
      // Clicking "Browse" inside the Settings popout opens the Community Plugins popout asynchronously
      if (evt.type === "click" || evt.type === "blur") {
        window.setTimeout(() => this.syncActiveDocument(), 120);
      }
    };

    const relayedEvents: Array<keyof WindowEventMap> = ["mousedown", "click", "keydown", "blur", "focus"];
    for (const eventName of relayedEvents) {
      window.addEventListener(eventName, onRelayedOrWindowEvent, true);
      this.windowListeners.push(() => {
        window.removeEventListener(eventName, onRelayedOrWindowEvent, true);
      });
    }

    // Lightweight fallback to catch popout modals opened programmatically or from another popout
    this.activeDocPollTimer = window.setInterval(() => {
      this.syncActiveDocument();
    }, 600);

    this.scheduleScan();
  }

  destroy(): void {
    if (this.scanTimer !== null) {
      window.clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }

    if (this.activeDocPollTimer !== null) {
      window.clearInterval(this.activeDocPollTimer);
      this.activeDocPollTimer = null;
    }

    for (const removeListener of this.windowListeners) {
      removeListener();
    }
    this.windowListeners = [];

    for (const ref of this.eventRefs) {
      this.app.workspace.offref(ref);
    }
    this.eventRefs = [];

    const docsBeforeClear = this.getKnownDocuments();

    for (const cleanup of this.docCleanups.values()) {
      cleanup();
    }
    this.docCleanups.clear();

    for (const observer of this.observers.values()) {
      observer.disconnect();
    }
    this.observers.clear();

    for (const state of this.surfaces.values()) {
      state.abortController?.abort();
      clearTranslations(state.rootEl);
      state.toolbarEl.remove();
    }
    this.surfaces.clear();

    for (const market of this.markets.values()) {
      this.cleanupMarket(market);
    }
    this.markets.clear();

    for (const doc of docsBeforeClear) {
      if (isDocumentClosed(doc)) {
        continue;
      }
      doc.querySelectorAll(`[${MARKER_ATTR}="card-translation"]`).forEach((el) => el.remove());
      doc.querySelectorAll("[data-zh-card-source]").forEach((el) => {
        el.removeAttribute("data-zh-card-source");
      });
    }
  }

  refreshSettings(): void {
    const settings = this.getSettings();
    for (const state of this.surfaces.values()) {
      populateEngineSelect(state.engineSelectEl, settings);
    }
    for (const market of this.markets.values()) {
      populateEngineSelect(market.engineSelectEl, settings);
    }
    if (!settings.translatePluginCards) {
      for (const market of this.markets.values()) {
        this.cleanupMarket(market);
      }
      this.markets.clear();
    }
    this.scheduleScan();
  }

  async translateActiveSurface(bypassCache = false): Promise<boolean> {
    const target = this.findPreferredActiveSurface();
    if (!target) {
      return false;
    }
    await this.runTranslation(target, bypassCache);
    return true;
  }

  toggleActiveSurfaceVisibility(): boolean {
    const target = this.findPreferredActiveSurface();
    if (target && target.translated) {
      const nextHidden = !isTranslationsHidden(target.rootEl);
      setTranslationsHidden(target.rootEl, nextHidden);
      this.updateToolbarUI(target);
      return true;
    }

    // Fallback: toggle plugin market card translations if a community modal is open
    for (const market of this.markets.values()) {
      if (market.modalEl.isConnected) {
        this.toggleMarketCardsVisibility(market);
        return true;
      }
    }
    return false;
  }

  private syncActiveDocument(): void {
    // Prune closed popout documents first
    for (const doc of Array.from(this.observers.keys())) {
      if (doc !== document && isDocumentClosed(doc)) {
        this.unobserveDocument(doc);
      }
    }

    const activeDoc = getActiveDocument();
    if (activeDoc && !isDocumentClosed(activeDoc) && !this.observers.has(activeDoc)) {
      this.observeDocument(activeDoc);
      this.scheduleScan();
    }
  }

  private getKnownDocuments(): Document[] {
    const docs = new Set<Document>([document]);
    const activeDoc = getActiveDocument();
    if (activeDoc && !isDocumentClosed(activeDoc)) {
      docs.add(activeDoc);
    }
    for (const doc of this.observers.keys()) {
      if (!isDocumentClosed(doc)) {
        docs.add(doc);
      }
    }
    return Array.from(docs);
  }

  private observeDocument(doc: Document): void {
    if (this.observers.has(doc) || !doc.body || isDocumentClosed(doc)) {
      return;
    }
    const ObserverCtor = doc.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new ObserverCtor((mutations) => {
      let relevant = false;
      for (const m of mutations) {
        if (isElementNode(m.target) && m.target.closest(`[${MARKER_ATTR}]`)) {
          continue;
        }
        if (m.addedNodes.length === 0 && m.removedNodes.length === 0) {
          continue;
        }
        for (const node of Array.from(m.addedNodes)) {
          if (isElementNode(node) && node.hasAttribute(MARKER_ATTR)) {
            continue;
          }
          relevant = true;
          break;
        }
        if (relevant) {
          break;
        }
      }
      if (relevant) {
        this.scheduleScan();
      }
    });

    observer.observe(doc.body, {
      childList: true,
      subtree: true
    });
    this.observers.set(doc, observer);

    if (doc !== document && doc.defaultView) {
      const popoutWin = doc.defaultView;
      const onClose = () => {
        this.unobserveDocument(doc);
      };
      popoutWin.addEventListener("pagehide", onClose);
      popoutWin.addEventListener("unload", onClose);
      this.docCleanups.set(doc, () => {
        try {
          popoutWin.removeEventListener("pagehide", onClose);
          popoutWin.removeEventListener("unload", onClose);
        } catch {
          // Ignore errors if the popout window is already torn down
        }
      });
    }
  }

  private unobserveDocument(doc: Document): void {
    const cleanup = this.docCleanups.get(doc);
    if (cleanup) {
      cleanup();
      this.docCleanups.delete(doc);
    }
    const observer = this.observers.get(doc);
    if (observer) {
      observer.disconnect();
      this.observers.delete(doc);
    }
    for (const [rootEl, state] of this.surfaces.entries()) {
      if (rootEl.ownerDocument === doc) {
        state.abortController?.abort();
        this.surfaces.delete(rootEl);
      }
    }
    for (const [modalEl, market] of this.markets.entries()) {
      if (modalEl.ownerDocument === doc) {
        this.cleanupMarket(market);
        this.markets.delete(modalEl);
      }
    }
  }

  private scheduleScan(): void {
    if (this.scanTimer !== null) {
      window.clearTimeout(this.scanTimer);
    }
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = null;
      this.scanAllSurfaces();
    }, 150);
  }

  private scanAllSurfaces(): void {
    for (const [rootEl, state] of this.surfaces.entries()) {
      if (!rootEl.isConnected) {
        state.abortController?.abort();
        this.surfaces.delete(rootEl);
      }
    }
    for (const [modalEl, market] of this.markets.entries()) {
      if (!modalEl.isConnected) {
        this.cleanupMarket(market);
        this.markets.delete(modalEl);
      }
    }

    const settings = this.getSettings();
    const docs = this.getKnownDocuments();

    for (const doc of docs) {
      if (settings.enableReleaseNotes) {
        this.scanReleaseNotes(doc, settings);
      }
      if (settings.enablePluginDetails) {
        this.scanPluginDetails(doc, settings);
      }
      if (settings.translatePluginCards) {
        this.scanCommunityMarketCards(doc);
      }
    }
  }

  private scanReleaseNotes(doc: Document, settings: PluginSettings): void {
    const leaves = doc.querySelectorAll<HTMLElement>(
      '.workspace-leaf-content[data-type="release-notes"]'
    );
    leaves.forEach((leafEl) => {
      const rootEl =
        leafEl.querySelector<HTMLElement>(".release-notes-view") ??
        leafEl.querySelector<HTMLElement>(".view-content");
      if (!rootEl) {
        return;
      }

      const fingerprint = computeReleaseNotesFingerprint(rootEl);
      if (!fingerprint) {
        return;
      }

      const existing = this.surfaces.get(rootEl);
      if (!existing) {
        const state = this.mountSurface("release-notes", rootEl, fingerprint);
        if (settings.autoTranslateReleaseNotes) {
          void this.runTranslation(state, false);
        }
      } else if (existing.fingerprint !== fingerprint) {
        // E.g. user expanded a collapsible patch-notes callout or Obsidian finished async rendering
        existing.fingerprint = fingerprint;
        if (!existing.toolbarEl.isConnected) {
          this.attachToolbar(existing);
        }
        if (settings.autoTranslateReleaseNotes || existing.translated) {
          void this.runTranslation(existing, false);
        }
      }
    });
  }

  private scanPluginDetails(doc: Document, settings: PluginSettings): void {
    const detailPanes = doc.querySelectorAll<HTMLElement>(".community-modal-details");
    detailPanes.forEach((detailsEl) => {
      const infoEl = detailsEl.querySelector<HTMLElement>(".community-modal-info");
      if (!infoEl) {
        return;
      }

      const fingerprint = computePluginDetailsFingerprint(infoEl);
      if (!fingerprint) {
        return;
      }

      // Key surface by `infoEl` instead of outer `detailsEl` because Obsidian clears & recreates
      // `.community-modal-info` when switching or re-selecting a plugin.
      const existing = this.surfaces.get(infoEl);
      if (!existing) {
        const state = this.mountSurface("plugin-details", infoEl, fingerprint);
        if (settings.autoTranslatePluginDetails) {
          void this.runTranslation(state, false);
        }
      } else if (existing.fingerprint !== fingerprint) {
        const prevPluginId = extractPluginIdentity(existing.fingerprint);
        const nextPluginId = extractPluginIdentity(fingerprint);
        if (prevPluginId !== nextPluginId) {
          // Switched to a different plugin
          this.resetSurfaceForNewContent(existing, fingerprint);
        } else {
          // Same plugin, async README finished loading — keep existing desc translation & run incremental scan
          existing.fingerprint = fingerprint;
          if (!existing.toolbarEl.isConnected) {
            this.attachToolbar(existing);
          }
        }
        if (settings.autoTranslatePluginDetails || existing.translated) {
          void this.runTranslation(existing, false);
        }
      } else if (!existing.toolbarEl.isConnected) {
        this.attachToolbar(existing);
      }
    });
  }

  private scanCommunityMarketCards(doc: Document): void {
    const modals = doc.querySelectorAll<HTMLElement>(".modal.mod-community-modal");
    modals.forEach((modalEl) => {
      let market = this.markets.get(modalEl);
      if (!market) {
        market = this.mountMarketState(modalEl);
        this.markets.set(modalEl, market);
      }
      this.observeMarketCards(market);
    });
  }

  private mountMarketState(modalEl: HTMLElement): MarketState {
    // Clean up any stale market toolbar left over from a previous plugin instance or hot-reload
    modalEl
      .querySelectorAll(`[${MARKER_ATTR}="market-toolbar"]`)
      .forEach((el) => el.remove());

    const doc = modalEl.ownerDocument;
    const barEl = doc.createElement("div");
    barEl.setAttribute(MARKER_ATTR, "market-toolbar");
    barEl.className = "zh-companion-market-bar";

    const statusEl = doc.createElement("span");
    statusEl.className = "zh-companion-status";
    statusEl.textContent = "🌐 双语卡片";

    const actionsEl = doc.createElement("div");
    actionsEl.className = "zh-companion-market-actions";

    const engineSelectEl = doc.createElement("select");
    engineSelectEl.className = "zh-companion-engine-select zh-companion-engine-select--compact";
    engineSelectEl.setAttribute("aria-label", "切换翻译引擎");
    populateEngineSelect(engineSelectEl, this.getSettings());

    const toggleBtn = doc.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "zh-companion-btn";
    toggleBtn.textContent = "隐藏译文";

    actionsEl.appendChild(engineSelectEl);
    actionsEl.appendChild(toggleBtn);
    barEl.appendChild(statusEl);
    barEl.appendChild(actionsEl);

    const summaryEl = modalEl.querySelector<HTMLElement>(".community-modal-search-summary");
    const controlsEl = modalEl.querySelector<HTMLElement>(".community-modal-controls");
    if (summaryEl) {
      summaryEl.insertAdjacentElement("afterend", barEl);
    } else if (controlsEl) {
      controlsEl.appendChild(barEl);
    }

    const market: MarketState = {
      modalEl,
      barEl,
      toggleBtn,
      statusEl,
      engineSelectEl,
      hidden: false,
      intersectionObserver: null,
      pendingCards: new Set<HTMLElement>(),
      flushTimer: null,
      flushing: false,
      translatedCount: 0
    };

    toggleBtn.addEventListener("click", () => {
      this.toggleMarketCardsVisibility(market);
    });

    engineSelectEl.addEventListener("change", () => {
      void this.handleEngineSelection(engineSelectEl, () => {
        this.retranslateMarketCards(market);
      });
    });

    const scrollRoot =
      modalEl.querySelector<HTMLElement>(".community-modal-search-results-wrapper") ?? null;

    const IntersectionObserverCtor =
      doc.defaultView?.IntersectionObserver ??
      (typeof IntersectionObserver !== "undefined" ? IntersectionObserver : undefined);

    if (typeof IntersectionObserverCtor !== "undefined") {
      market.intersectionObserver = new IntersectionObserverCtor(
        (entries) => {
          let queued = false;
          for (const entry of entries) {
            if (!entry.isIntersecting) {
              continue;
            }
            const descEl = entry.target as HTMLElement;
            if (this.needsCardTranslation(descEl)) {
              market.pendingCards.add(descEl);
              queued = true;
            }
          }
          if (queued) {
            this.scheduleMarketCardFlush(market);
          }
        },
        {
          root: scrollRoot,
          rootMargin: "240px 0px"
        }
      );
    }

    return market;
  }

  private observeMarketCards(market: MarketState): void {
    const descEls = market.modalEl.querySelectorAll<HTMLElement>(
      ".community-item .community-item-desc"
    );
    let fallbackQueued = false;

    descEls.forEach((descEl) => {
      if (!this.needsCardTranslation(descEl)) {
        return;
      }
      if (market.intersectionObserver) {
        market.intersectionObserver.observe(descEl);
      } else {
        market.pendingCards.add(descEl);
        fallbackQueued = true;
      }
    });

    // Also queue immediately visible cards synchronously in case IntersectionObserver delays or card text updated in-place
    const viewportHeight = market.modalEl.ownerDocument.defaultView?.innerHeight ?? 900;
    let immediateCount = 0;
    descEls.forEach((descEl) => {
      if (immediateCount >= 24 || !this.needsCardTranslation(descEl)) {
        return;
      }
      const rect = descEl.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom >= 0 && rect.top <= viewportHeight + 300) {
        market.pendingCards.add(descEl);
        immediateCount++;
        fallbackQueued = true;
      }
    });

    if (fallbackQueued) {
      this.scheduleMarketCardFlush(market);
    }
  }

  private needsCardTranslation(descEl: HTMLElement): boolean {
    if (!descEl.isConnected) {
      return false;
    }
    const sourceText = extractPlainCardText(descEl);
    if (!shouldTranslateText(sourceText)) {
      return false;
    }
    const existingTrans = descEl.querySelector(`[${MARKER_ATTR}="card-translation"]`);
    if (existingTrans && descEl.dataset.zhCardSource === sourceText) {
      return false;
    }
    return true;
  }

  private scheduleMarketCardFlush(market: MarketState): void {
    if (market.flushTimer !== null || market.flushing) {
      return;
    }
    market.flushTimer = window.setTimeout(() => {
      market.flushTimer = null;
      void this.flushMarketCards(market);
    }, 120);
  }

  private async flushMarketCards(market: MarketState): Promise<void> {
    if (market.flushing || !market.modalEl.isConnected || !this.getSettings().translatePluginCards) {
      return;
    }

    const batch: Array<{ el: HTMLElement; text: string }> = [];
    for (const el of Array.from(market.pendingCards)) {
      market.pendingCards.delete(el);
      if (!this.needsCardTranslation(el)) {
        continue;
      }
      const text = extractPlainCardText(el);
      if (!shouldTranslateText(text)) {
        continue;
      }
      el.dataset.zhCardSource = text;
      batch.push({ el, text });
      if (batch.length >= 20) {
        break;
      }
    }

    if (batch.length === 0) {
      return;
    }

    market.flushing = true;
    market.statusEl.textContent = `🌐 正在翻译卡片 (${batch.length})...`;

    try {
      const doc = market.modalEl.ownerDocument;
      await this.manager.translateAll(
        batch.map((b) => b.text),
        {
          onItemTranslated: (idx, translated) => {
            const item = batch[idx];
            if (!item?.el.isConnected) {
              return;
            }
            // Guard against Obsidian emptying/updating the card during async translation
            if (extractPlainCardText(item.el) !== item.text) {
              return;
            }
            item.el
              .querySelectorAll(`[${MARKER_ATTR}="card-translation"]`)
              .forEach((n) => n.remove());
            const div = doc.createElement("div");
            div.setAttribute(MARKER_ATTR, "card-translation");
            div.className = "zh-companion-card-trans";
            div.textContent = translated;
            item.el.appendChild(div);
            market.translatedCount++;
          }
        }
      );
      market.statusEl.textContent = "🌐 双语卡片已就绪";
    } catch {
      // Allow retry on next scroll/scan if network failed
      for (const item of batch) {
        if (!item.el.querySelector(`[${MARKER_ATTR}="card-translation"]`)) {
          delete item.el.dataset.zhCardSource;
        }
      }
      market.statusEl.textContent = "🌐 翻译失败，请重试";
    } finally {
      market.flushing = false;
      if (market.pendingCards.size > 0 && market.modalEl.isConnected) {
        this.scheduleMarketCardFlush(market);
      }
    }
  }

  private retranslateMarketCards(market: MarketState): void {
    if (!market.modalEl.isConnected) {
      return;
    }
    market.pendingCards.clear();
    market.modalEl
      .querySelectorAll(`[${MARKER_ATTR}="card-translation"]`)
      .forEach((el) => el.remove());
    market.modalEl
      .querySelectorAll<HTMLElement>("[data-zh-card-source]")
      .forEach((el) => {
        delete el.dataset.zhCardSource;
      });
    this.observeMarketCards(market);
  }

  private toggleMarketCardsVisibility(market: MarketState): void {
    market.hidden = !market.hidden;
    market.modalEl.classList.toggle("zh-companion-cards-hidden", market.hidden);
    market.toggleBtn.textContent = market.hidden ? "显示译文" : "隐藏译文";
  }

  private cleanupMarket(market: MarketState): void {
    if (market.flushTimer !== null) {
      window.clearTimeout(market.flushTimer);
      market.flushTimer = null;
    }
    market.intersectionObserver?.disconnect();
    market.intersectionObserver = null;
    market.pendingCards.clear();
    market.modalEl.classList.remove("zh-companion-cards-hidden");
    market.barEl.remove();
  }

  private mountSurface(
    kind: SurfaceKind,
    rootEl: HTMLElement,
    fingerprint: string
  ): SurfaceState {
    const doc = rootEl.ownerDocument;
    const toolbarEl = doc.createElement("div");
    toolbarEl.setAttribute(MARKER_ATTR, "toolbar");
    toolbarEl.className = `zh-companion-bar zh-companion-bar--${kind}`;

    const leftGroup = doc.createElement("div");
    leftGroup.className = "zh-companion-bar-left";

    const translateBtn = doc.createElement("button");
    translateBtn.type = "button";
    translateBtn.className = "zh-companion-btn zh-companion-btn--primary";
    translateBtn.textContent = "🌐 翻译为中文";

    const toggleBtn = doc.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "zh-companion-btn";
    toggleBtn.textContent = "隐藏中文译文";
    toggleBtn.style.display = "none";

    const retranslateBtn = doc.createElement("button");
    retranslateBtn.type = "button";
    retranslateBtn.className = "zh-companion-btn";
    retranslateBtn.textContent = "重译";
    retranslateBtn.title = "忽略缓存重新翻译当前内容";
    retranslateBtn.style.display = "none";

    leftGroup.appendChild(translateBtn);
    leftGroup.appendChild(toggleBtn);
    leftGroup.appendChild(retranslateBtn);

    const rightGroup = doc.createElement("div");
    rightGroup.className = "zh-companion-bar-right";

    const statusEl = doc.createElement("span");
    statusEl.className = "zh-companion-status";

    const engineSelectEl = doc.createElement("select");
    engineSelectEl.className = "zh-companion-engine-select";
    engineSelectEl.setAttribute("aria-label", "切换翻译引擎");
    populateEngineSelect(engineSelectEl, this.getSettings());

    rightGroup.appendChild(statusEl);
    rightGroup.appendChild(engineSelectEl);

    toolbarEl.appendChild(leftGroup);
    toolbarEl.appendChild(rightGroup);

    const state: SurfaceState = {
      kind,
      rootEl,
      toolbarEl,
      translateBtn,
      toggleBtn,
      retranslateBtn,
      statusEl,
      engineSelectEl,
      fingerprint,
      translated: false,
      translating: false,
      abortController: null
    };

    translateBtn.addEventListener("click", () => {
      if (state.translating) {
        state.abortController?.abort();
        return;
      }
      void this.runTranslation(state, false);
    });

    toggleBtn.addEventListener("click", () => {
      const nextHidden = !isTranslationsHidden(state.rootEl);
      setTranslationsHidden(state.rootEl, nextHidden);
      this.updateToolbarUI(state);
    });

    retranslateBtn.addEventListener("click", () => {
      if (state.translating) {
        return;
      }
      void this.runTranslation(state, true);
    });

    engineSelectEl.addEventListener("change", () => {
      void this.handleEngineSelection(engineSelectEl, () => {
        void this.runTranslation(state, false);
      });
    });

    this.attachToolbar(state);
    this.surfaces.set(rootEl, state);
    return state;
  }

  private attachToolbar(state: SurfaceState): void {
    // Remove any orphaned toolbar in the same container before attaching
    state.rootEl
      .querySelectorAll(`[${MARKER_ATTR}="toolbar"]`)
      .forEach((el) => {
        if (el !== state.toolbarEl) {
          el.remove();
        }
      });

    if (state.kind === "plugin-details") {
      // Mount directly below .community-modal-meta (above .community-modal-readme)
      const metaEl = state.rootEl.querySelector<HTMLElement>(".community-modal-meta");
      if (metaEl) {
        metaEl.insertAdjacentElement("afterend", state.toolbarEl);
        return;
      }
      const infoEl = state.rootEl.querySelector<HTMLElement>(".community-modal-info");
      if (infoEl) {
        infoEl.prepend(state.toolbarEl);
        return;
      }
    }
    state.rootEl.prepend(state.toolbarEl);
  }

  private resetSurfaceForNewContent(state: SurfaceState, newFingerprint: string): void {
    state.abortController?.abort();
    state.abortController = null;
    state.translating = false;
    state.translated = false;
    state.fingerprint = newFingerprint;
    clearTranslations(state.rootEl);
    if (!state.toolbarEl.isConnected) {
      this.attachToolbar(state);
    }
    state.statusEl.textContent = "";
    this.updateToolbarUI(state);
  }

  private async runTranslation(state: SurfaceState, bypassCache: boolean): Promise<void> {
    if (!state.rootEl.isConnected) {
      return;
    }

    state.abortController?.abort();
    const abortController = new AbortController();
    state.abortController = abortController;
    state.translating = true;
    populateEngineSelect(state.engineSelectEl, this.getSettings());

    if (bypassCache) {
      clearTranslations(state.rootEl);
    } else {
      setTranslationsHidden(state.rootEl, false);
    }

    const blocks = extractTranslatableBlocks(state.rootEl);
    if (blocks.length === 0) {
      state.translating = false;
      state.abortController = null;
      state.statusEl.textContent = "未发现需要翻译的英文内容";
      this.updateToolbarUI(state);
      return;
    }

    state.statusEl.textContent = `准备翻译 ${blocks.length} 段...`;
    this.updateToolbarUI(state);

    try {
      const texts = blocks.map((b) => b.textWithPlaceholders);
      await this.manager.translateAll(texts, {
        bypassCache,
        signal: abortController.signal,
        onProgress: (done, total) => {
          if (!abortController.signal.aborted) {
            state.statusEl.textContent = `翻译中 ${done}/${total}`;
          }
        },
        onItemTranslated: (index, translatedText) => {
          if (!abortController.signal.aborted && blocks[index]) {
            renderBlockTranslation(blocks[index], translatedText);
          }
        }
      });

      if (!abortController.signal.aborted) {
        state.translated = true;
        state.statusEl.textContent = `已双语对照 (${blocks.length} 段)`;
      }
    } catch (err) {
      if (isAbortError(err)) {
        state.statusEl.textContent = "已取消";
      } else {
        const message = err instanceof Error ? err.message : String(err);
        state.statusEl.textContent = "翻译失败";
        new Notice(`ZH Companion 翻译失败: ${message}`, 6000);
      }
    } finally {
      if (state.abortController === abortController) {
        state.translating = false;
        state.abortController = null;
        this.updateToolbarUI(state);
      }
    }
  }

  private updateToolbarUI(state: SurfaceState): void {
    if (state.translating) {
      state.translateBtn.style.display = "";
      state.translateBtn.textContent = "停止翻译";
      state.toggleBtn.style.display = "none";
      state.retranslateBtn.style.display = "none";
      return;
    }

    if (state.translated) {
      state.translateBtn.style.display = "none";
      state.toggleBtn.style.display = "";
      state.retranslateBtn.style.display = "";
      state.toggleBtn.textContent = isTranslationsHidden(state.rootEl)
        ? "显示中文译文"
        : "隐藏中文译文";
    } else {
      state.translateBtn.style.display = "";
      state.translateBtn.textContent = "🌐 翻译为中文";
      state.toggleBtn.style.display = "none";
      state.retranslateBtn.style.display = "none";
    }
  }

  private async handleEngineSelection(
    selectEl: HTMLSelectElement,
    onApplied: () => void
  ): Promise<void> {
    const nextProvider = selectEl.value as ProviderType;
    const settings = this.getSettings();

    if (nextProvider === "openai" && !canUseOpenAI(settings)) {
      new Notice("请先在「设置 → ZH Companion」填写大模型 API Key（或配置本地 Ollama 地址）", 5000);
      selectEl.value = settings.provider;
      return;
    }

    if (this.onProviderChange) {
      await this.onProviderChange(nextProvider);
    } else {
      settings.provider = nextProvider;
      this.refreshSettings();
    }

    onApplied();
  }

  private findPreferredActiveSurface(): SurfaceState | null {
    for (const state of this.surfaces.values()) {
      if (state.kind === "plugin-details" && state.rootEl.isConnected) {
        return state;
      }
    }
    for (const state of this.surfaces.values()) {
      if (state.kind === "release-notes" && state.rootEl.isConnected) {
        return state;
      }
    }
    return null;
  }
}

function extractPlainCardText(descEl: HTMLElement): string {
  const parts: string[] = [];
  for (const child of Array.from(descEl.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).hasAttribute(MARKER_ATTR)) {
      continue;
    }
    parts.push(child.textContent ?? "");
  }
  return parts.join("").replace(/\s+/g, " ").trim();
}

function computeReleaseNotesFingerprint(rootEl: HTMLElement): string {
  const cloneText = collectNonCompanionText(rootEl);
  if (cloneText.length < 20) {
    return "";
  }
  return `rn:${cloneText.length}:${cloneText.slice(0, 120)}`;
}

function computePluginDetailsFingerprint(detailsEl: HTMLElement): string {
  const name = detailsEl.querySelector(".community-modal-info-name")?.textContent?.trim() ?? "";
  const version =
    detailsEl.querySelector(".community-modal-info-version")?.textContent?.trim() ?? "";
  const readmeEl = detailsEl.querySelector<HTMLElement>(".community-modal-readme");
  const readmeText = readmeEl ? collectNonCompanionText(readmeEl) : "";
  const descEl = detailsEl.querySelector<HTMLElement>(".community-modal-info-desc");
  const desc = descEl ? collectNonCompanionText(descEl) : "";
  if (!name && readmeText.length < 10) {
    return "";
  }
  return `pd:${name}|${version}::${desc.length}|${readmeText.length}|${readmeText.slice(0, 80)}`;
}

function isElementNode(node: Node | EventTarget | null): node is HTMLElement {
  return Boolean(node && typeof (node as Node).nodeType === "number" && (node as Node).nodeType === 1);
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { name?: string }).name === "AbortError");
}

function getActiveDocument(): Document | null {
  const g = globalThis as { activeDocument?: Document; activeWindow?: Window };
  if (g.activeDocument) {
    return g.activeDocument;
  }
  if (g.activeWindow?.document) {
    return g.activeWindow.document;
  }
  return null;
}

function getEventTargetDocument(evt: Event): Document | null {
  const target = evt.target as { ownerDocument?: Document; nodeType?: number } | null;
  if (!target) {
    return null;
  }
  if (target.nodeType === 9) {
    return target as unknown as Document;
  }
  return target.ownerDocument ?? null;
}

function canUseOpenAI(settings: PluginSettings): boolean {
  if (settings.openaiApiKey.trim().length > 0) {
    return true;
  }
  const baseUrl = settings.openaiBaseUrl.trim().toLowerCase();
  return (
    baseUrl.includes("localhost") ||
    baseUrl.includes("127.0.0.1") ||
    baseUrl.includes("[::1]")
  );
}

function populateEngineSelect(selectEl: HTMLSelectElement, settings: PluginSettings): void {
  const model = settings.openaiModel.trim() || "AI";
  const aiLabel = canUseOpenAI(settings) ? `AI·${model}` : `AI·未配置`;
  const options: Array<{ value: ProviderType; label: string }> = [
    { value: "google", label: "免费·Google" },
    { value: "mymemory", label: "免费·MyMemory" },
    { value: "openai", label: aiLabel }
  ];

  const doc = selectEl.ownerDocument;
  const needsRebuild =
    selectEl.options.length !== options.length ||
    options.some(
      (opt, idx) =>
        selectEl.options[idx]?.value !== opt.value ||
        selectEl.options[idx]?.textContent !== opt.label
    );

  if (needsRebuild) {
    selectEl.replaceChildren();
    for (const opt of options) {
      const optionEl = doc.createElement("option");
      optionEl.value = opt.value;
      optionEl.textContent = opt.label;
      selectEl.appendChild(optionEl);
    }
  }

  selectEl.value = settings.provider;
  selectEl.title = "点击切换翻译引擎（切换后将使用对应引擎重新翻译）";
}

function isDocumentClosed(doc: Document): boolean {
  try {
    return Boolean(doc.defaultView?.closed);
  } catch {
    return true;
  }
}

function extractPluginIdentity(fingerprint: string): string {
  const idx = fingerprint.indexOf("::");
  return idx === -1 ? fingerprint : fingerprint.slice(0, idx);
}

function collectNonCompanionText(root: HTMLElement): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.hasAttribute(MARKER_ATTR)) {
        return;
      }
      for (const child of Array.from(el.childNodes)) {
        walk(child);
      }
    }
  };
  walk(root);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
