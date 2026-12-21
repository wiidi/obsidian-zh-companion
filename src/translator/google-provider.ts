import { HttpClient, TranslatorProvider } from "./types";

const GOOGLE_TRANSLATE_ENDPOINT =
  "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=";

const CONCURRENCY = 4;

export class GoogleFreeProvider implements TranslatorProvider {
  readonly id = "google" as const;
  readonly label = "免费·Google";
  readonly cacheNamespace = "google:zh-CN";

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
    const url = `${GOOGLE_TRANSLATE_ENDPOINT}${encodeURIComponent(text)}`;
    const res = await this.http({
      url,
      method: "GET"
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Google 翻译请求失败 (HTTP ${res.status})`);
    }
    const data = (res.json ?? safeJsonParse(res.text)) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error("Google 翻译返回格式异常");
    }
    const segments = data[0] as Array<unknown>;
    const translated = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
      .join("");
    return translated.trim() || text;
  }
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
