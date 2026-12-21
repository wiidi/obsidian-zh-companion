import { TranslationCache } from "./cache";
import { GoogleFreeProvider } from "./google-provider";
import { MyMemoryFreeProvider } from "./mymemory-provider";
import { OpenAIProvider } from "./openai-provider";
import { HttpClient, PluginSettings, TranslatorProvider } from "./types";

export interface TranslateOptions {
  bypassCache?: boolean;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
  onItemTranslated?: (index: number, translatedText: string) => void;
}

export class TranslationManager {
  private googleProvider: GoogleFreeProvider;
  private myMemoryProvider: MyMemoryFreeProvider;

  constructor(
    private readonly http: HttpClient,
    public readonly cache: TranslationCache,
    private getSettings: () => PluginSettings,
    private scheduleSave: () => void
  ) {
    this.googleProvider = new GoogleFreeProvider(http);
    this.myMemoryProvider = new MyMemoryFreeProvider(http);
  }

  getActiveProvider(): TranslatorProvider {
    const settings = this.getSettings();
    if (settings.provider === "mymemory") {
      return this.myMemoryProvider;
    }
    if (settings.provider === "openai") {
      return new OpenAIProvider(this.http, {
        baseUrl: settings.openaiBaseUrl,
        apiKey: settings.openaiApiKey,
        model: settings.openaiModel,
        concurrency: settings.openaiConcurrency
      });
    }
    return this.googleProvider;
  }

  getActiveLabel(): string {
    return this.getActiveProvider().label;
  }

  async testConnection(): Promise<string> {
    const provider = this.getActiveProvider();
    const [result] = await provider.translateBatch(["Hello, Obsidian release notes!"]);
    return result;
  }

  async translateAll(texts: string[], options: TranslateOptions = {}): Promise<string[]> {
    const total = texts.length;
    if (total === 0) {
      return [];
    }

    const provider = this.getActiveProvider();
    const results = new Array<string>(total);
    const missingIndices: number[] = [];
    const missingTexts: string[] = [];
    let completed = 0;

    for (let i = 0; i < total; i++) {
      const text = texts[i];
      const cached = options.bypassCache
        ? undefined
        : this.cache.get(provider.cacheNamespace, text);
      if (cached !== undefined) {
        results[i] = cached;
        completed++;
        options.onItemTranslated?.(i, cached);
      } else {
        missingIndices.push(i);
        missingTexts.push(text);
      }
    }

    options.onProgress?.(completed, total);

    if (missingTexts.length === 0) {
      return results;
    }

    // Stream batch-by-batch so users see translations appearing incrementally
    const batchSize = provider.id === "openai" ? 8 : 10;
    for (let start = 0; start < missingTexts.length; start += batchSize) {
      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const sliceTexts = missingTexts.slice(start, start + batchSize);
      const sliceIndices = missingIndices.slice(start, start + batchSize);

      const translatedSlice = await this.translateWithFallback(
        provider,
        sliceTexts,
        options.signal
      );

      for (let j = 0; j < sliceIndices.length; j++) {
        const targetIndex = sliceIndices[j];
        const sourceText = sliceTexts[j];
        const translatedText = translatedSlice[j] ?? sourceText;
        results[targetIndex] = translatedText;
        this.cache.set(provider.cacheNamespace, sourceText, translatedText);
        completed++;
        options.onItemTranslated?.(targetIndex, translatedText);
      }

      options.onProgress?.(completed, total);
    }

    if (this.cache.isDirty()) {
      this.scheduleSave();
    }

    return results;
  }

  private async translateWithFallback(
    provider: TranslatorProvider,
    texts: string[],
    signal?: AbortSignal
  ): Promise<string[]> {
    try {
      return await provider.translateBatch(texts, signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      // Automatic failover between the two free providers
      const fallback =
        provider.id === "google"
          ? this.myMemoryProvider
          : provider.id === "mymemory"
            ? this.googleProvider
            : null;
      if (fallback) {
        try {
          return await fallback.translateBatch(texts, signal);
        } catch {
          throw err;
        }
      }
      throw err;
    }
  }
}
