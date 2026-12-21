import { Notice, Plugin, requestUrl } from "obsidian";
import { CompanionWatcher } from "./dom/watcher";
import { ZHCompanionSettingTab } from "./settings";
import { TranslationCache } from "./translator/cache";
import { TranslationManager } from "./translator/manager";
import {
  DEFAULT_SETTINGS,
  HttpClient,
  PersistedPluginData,
  PluginSettings,
  ProviderType
} from "./translator/types";

const obsidianHttpClient: HttpClient = async (req) => {
  const response = await requestUrl({
    url: req.url,
    method: req.method ?? "GET",
    headers: req.headers,
    body: req.body,
    throw: false
  });

  let parsedJson: unknown = null;
  try {
    parsedJson = response.json;
  } catch {
    parsedJson = null;
  }

  return {
    status: response.status,
    text: response.text,
    json: parsedJson
  };
};

export default class ZHCompanionPlugin extends Plugin {
  settings: PluginSettings = { ...DEFAULT_SETTINGS };
  cache!: TranslationCache;
  manager!: TranslationManager;
  watcher!: CompanionWatcher;
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    this.cache = new TranslationCache(DEFAULT_SETTINGS.maxCacheEntries);
    await this.loadPersistedData();

    this.manager = new TranslationManager(
      obsidianHttpClient,
      this.cache,
      () => this.settings,
      () => this.schedulePersistData()
    );

    this.watcher = new CompanionWatcher(
      this.app,
      this.manager,
      () => this.settings,
      (provider) => this.setProvider(provider)
    );
    this.watcher.start();

    this.addSettingTab(new ZHCompanionSettingTab(this.app, this));

    this.addCommand({
      id: "translate-current-surface",
      name: "翻译当前更新日志或插件详情",
      callback: async () => {
        const ok = await this.watcher.translateActiveSurface(false);
        if (!ok) {
          new Notice("当前未打开更新日志或社区插件详情页");
        }
      }
    });

    this.addCommand({
      id: "toggle-bilingual-visibility",
      name: "切换当前页面双语译文显示",
      callback: () => {
        const ok = this.watcher.toggleActiveSurfaceVisibility();
        if (!ok) {
          new Notice("当前页面暂无已生成的双语译文");
        }
      }
    });

    this.addCommand({
      id: "retranslate-current-surface",
      name: "忽略缓存重新翻译当前页面",
      callback: async () => {
        const ok = await this.watcher.translateActiveSurface(true);
        if (!ok) {
          new Notice("当前未打开更新日志或社区插件详情页");
        }
      }
    });
  }

  onunload(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.watcher?.destroy();
    if (this.cache?.isDirty()) {
      void this.persistDataNow();
    }
  }

  async loadPersistedData(): Promise<void> {
    const raw = (await this.loadData()) as PersistedPluginData | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(raw?.settings ?? {})
    };
    this.cache.setMaxEntries(this.settings.maxCacheEntries);
    this.cache.hydrate(raw?.cache);
  }

  async saveSettings(): Promise<void> {
    this.cache.setMaxEntries(this.settings.maxCacheEntries);
    await this.persistDataNow();
    this.watcher?.refreshSettings();
  }

  async setProvider(provider: ProviderType): Promise<void> {
    if (this.settings.provider === provider) {
      return;
    }
    this.settings.provider = provider;
    await this.saveSettings();
  }

  schedulePersistData(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.persistDataNow();
    }, 1200);
  }

  async persistDataNow(): Promise<void> {
    const payload: PersistedPluginData = {
      settings: this.settings,
      cache: this.cache.serialize()
    };
    await this.saveData(payload);
    this.cache.markClean();
  }
}
