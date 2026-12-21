import { chunkTexts } from "./mymemory-provider";
import { HttpClient, TranslatorProvider } from "./types";

export interface OpenAIConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  concurrency?: number;
}

const MAX_ITEMS_PER_BATCH = 10;
const MAX_CHARS_PER_BATCH = 2400;

const SYSTEM_PROMPT = [
  "You are an expert technical translator specializing in Obsidian (the Markdown knowledge base app) release notes and community plugin documentation.",
  "Translate every input string from English to clear, idiomatic Simplified Chinese.",
  "Rules:",
  "1. STRICTLY preserve placeholders like [[CODE_0]], [[CODE_1]], etc. exactly as-is without modifying, translating, or dropping them.",
  "2. Use standard Obsidian Chinese terminology where appropriate: Vault -> 仓库, Backlink -> 反向链接, Frontmatter / Properties -> 文档属性, Canvas -> 白板, Command Palette -> 命令面板, Community Plugins -> 第三方插件, Hotkey -> 快捷键.",
  "3. Keep proper nouns, plugin names, version numbers, URLs, and keyboard shortcuts accurate.",
  "4. Return ONLY a valid JSON array of strings with the EXACT SAME length and order as the input JSON array. No markdown code fences, no explanations."
].join("\n");

const SINGLE_SYSTEM_PROMPT = [
  "Translate the following Obsidian release note or plugin documentation snippet into concise, natural Simplified Chinese.",
  "Strictly preserve placeholders like [[CODE_0]] unchanged. Output ONLY the translated Chinese text with no quotes or explanations."
].join("\n");

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

export class OpenAIProvider implements TranslatorProvider {
  readonly id = "openai" as const;
  readonly label: string;
  readonly cacheNamespace: string;

  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly concurrency: number;

  constructor(private readonly http: HttpClient, config: OpenAIConfig) {
    this.baseUrl = (config.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
    this.apiKey = (config.apiKey || "").trim();
    this.model = (config.model || "gpt-4o-mini").trim();
    this.concurrency = Math.max(1, Math.min(8, config.concurrency ?? 3));
    this.label = `AI·${this.model}`;
    this.cacheNamespace = `openai:${this.model}:zh-CN`;
  }

  async translateBatch(texts: string[], signal?: AbortSignal): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }

    const chunks = chunkTexts(texts, MAX_ITEMS_PER_BATCH, MAX_CHARS_PER_BATCH);
    const chunkResults = new Array<string[]>(chunks.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < chunks.length) {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const index = cursor++;
        chunkResults[index] = await this.translateChunk(chunks[index], signal);
      }
    };

    const workers = Array.from(
      { length: Math.min(this.concurrency, chunks.length) },
      () => worker()
    );
    await Promise.all(workers);

    return chunkResults.flat();
  }

  private async translateChunk(chunk: string[], signal?: AbortSignal): Promise<string[]> {
    if (chunk.length === 1) {
      return [await this.translateSingle(chunk[0])];
    }

    const content = await this.callChatCompletion(SYSTEM_PROMPT, JSON.stringify(chunk));
    const parsed = parseStringArray(content);
    if (parsed && parsed.length === chunk.length) {
      return parsed;
    }

    // Fallback: translate items individually if the model broke JSON array structure
    const fallbackResults: string[] = [];
    for (const item of chunk) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      fallbackResults.push(await this.translateSingle(item));
    }
    return fallbackResults;
  }

  private async translateSingle(text: string): Promise<string> {
    const content = await this.callChatCompletion(SINGLE_SYSTEM_PROMPT, text);
    return content.trim() || text;
  }

  private async callChatCompletion(systemPrompt: string, userContent: string): Promise<string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await this.http({
      url: `${this.baseUrl}/chat/completions`,
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent }
        ]
      })
    });

    const data = (res.json ?? safeJsonParse(res.text)) as ChatCompletionResponse | null;
    if (res.status < 200 || res.status >= 300) {
      const apiMsg = data?.error?.message || res.text.slice(0, 200);
      throw new Error(`大模型 API 请求失败 (HTTP ${res.status}): ${apiMsg}`);
    }

    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("大模型 API 返回内容为空");
    }
    return content;
  }
}

export function parseStringArray(raw: string): string[] | null {
  let cleaned = raw.trim();
  // Strip optional markdown code fences
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Try direct JSON parse
  const parsed = safeJsonParse(cleaned);
  const extracted = extractArray(parsed);
  if (extracted) {
    return extracted;
  }

  // Try extracting the outermost JSON array substring
  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const sub = safeJsonParse(cleaned.slice(firstBracket, lastBracket + 1));
    return extractArray(sub);
  }

  return null;
}

function extractArray(value: unknown): string[] | null {
  if (Array.isArray(value) && value.every((x) => typeof x === "string")) {
    return value as string[];
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of ["translations", "results", "data", "items"]) {
      const candidate = obj[key];
      if (Array.isArray(candidate) && candidate.every((x) => typeof x === "string")) {
        return candidate as string[];
      }
    }
  }
  return null;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
