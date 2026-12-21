import { HttpClient, TranslatorProvider } from "./types";

const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get?langpair=en|zh-CN&q=";
const CONCURRENCY = 3;

interface MyMemoryResponse {
  responseStatus?: number;
  responseDetails?: string;
  responseData?: {
    translatedText?: string;
  };
}

export class MyMemoryFreeProvider implements TranslatorProvider {
  readonly id = "mymemory" as const;
  readonly label = "免费·MyMemory";
  readonly cacheNamespace = "mymemory:zh-CN";

  constructor(private readonly http: HttpClient) {}

  async translateBatch(texts: string[], signal?: AbortSignal): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }
    const results = new Array<string>(texts.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < texts.length) {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const index = cursor++;
        results[index] = await this.translateOne(texts[index]);
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, texts.length) }, () => worker());
    await Promise.all(workers);
    return results;
  }

  private async translateOne(text: string): Promise<string> {
    const url = `${MYMEMORY_ENDPOINT}${encodeURIComponent(text.slice(0, 480))}`;
    const res = await this.http({
      url,
      method: "GET"
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`MyMemory 翻译请求失败 (HTTP ${res.status})`);
    }
    const data = (res.json ?? safeJsonParse(res.text)) as MyMemoryResponse | null;
    if (!data || (data.responseStatus && data.responseStatus !== 200)) {
      throw new Error(data?.responseDetails || "MyMemory 翻译返回异常");
    }
    const translated = data.responseData?.translatedText?.trim();
    return translated || text;
  }
}

export function chunkTexts(texts: string[], maxItems: number, maxChars: number): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;

  for (const text of texts) {
    if (
      current.length > 0 &&
      (current.length >= maxItems || currentChars + text.length > maxChars)
    ) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(text);
    currentChars += text.length;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
