export type ProviderType = "google" | "mymemory" | "openai";

export interface PluginSettings {
  provider: ProviderType;
  enableReleaseNotes: boolean;
  enablePluginDetails: boolean;
  translatePluginCards: boolean;
  autoTranslateReleaseNotes: boolean;
  autoTranslatePluginDetails: boolean;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  openaiConcurrency: number;
  maxCacheEntries: number;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  provider: "google",
  enableReleaseNotes: true,
  enablePluginDetails: true,
  translatePluginCards: true,
  autoTranslateReleaseNotes: true,
  autoTranslatePluginDetails: true,
  openaiBaseUrl: "https://api.deepseek.com/v1",
  openaiApiKey: "",
  openaiModel: "deepseek-chat",
  openaiConcurrency: 3,
  maxCacheEntries: 3000
};

export interface HttpRequest {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  text: string;
  json: unknown;
}

export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

export interface TranslatorProvider {
  readonly id: ProviderType;
  readonly label: string;
  readonly cacheNamespace: string;
  translateBatch(texts: string[], signal?: AbortSignal): Promise<string[]>;
}

export interface CacheEntry {
  text: string;
  ts: number;
}

export type SerializedCache = Record<string, CacheEntry>;

export interface PersistedPluginData {
  settings?: Partial<PluginSettings>;
  cache?: SerializedCache;
}
