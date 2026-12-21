import { describe, expect, it, vi } from "vitest";
import { TranslationCache } from "../src/translator/cache";
import { GoogleFreeProvider } from "../src/translator/google-provider";
import { TranslationManager } from "../src/translator/manager";
import { MyMemoryFreeProvider } from "../src/translator/mymemory-provider";
import { OpenAIProvider, parseStringArray } from "../src/translator/openai-provider";
import { DEFAULT_SETTINGS, HttpClient, PluginSettings } from "../src/translator/types";

describe("TranslationCache", () => {
  it("stores, hits, serializes, hydrates, and prunes LRU entries", () => {
    const cache = new TranslationCache(100);
    cache.set("google:zh-CN", "Hello", "你好");
    expect(cache.get("google:zh-CN", "Hello")).toBe("你好");
    expect(cache.get("mymemory:zh-CN", "Hello")).toBeUndefined();

    const serialized = cache.serialize();
    const restored = new TranslationCache(100);
    restored.hydrate(serialized);
    expect(restored.get("google:zh-CN", "Hello")).toBe("你好");
    expect(restored.size()).toBe(1);

    for (let i = 0; i < 120; i++) {
      restored.set("google:zh-CN", `text-${i}`, `译文-${i}`);
    }
    expect(restored.size()).toBe(100);
  });
});

describe("GoogleFreeProvider", () => {
  it("parses multi-segment Google translate JSON", async () => {
    const http: HttpClient = vi.fn(async () => ({
      status: 200,
      text: "",
      json: [[["你好，", "Hello, "], ["世界。", "world."]]]
    }));

    const provider = new GoogleFreeProvider(http);
    const out = await provider.translateBatch(["Hello, world."]);
    expect(out).toEqual(["你好，世界。"]);
  });
});

describe("MyMemoryFreeProvider", () => {
  it("parses MyMemory JSON response", async () => {
    const http: HttpClient = vi.fn(async () => ({
      status: 200,
      text: "",
      json: {
        responseStatus: 200,
        responseData: { translatedText: "更新日志与插件详情" }
      }
    }));

    const provider = new MyMemoryFreeProvider(http);
    const out = await provider.translateBatch(["Release notes and plugin details"]);
    expect(out).toEqual(["更新日志与插件详情"]);
  });
});

describe("OpenAIProvider", () => {
  it("parses fenced JSON arrays and falls back gracefully on malformed batch output", async () => {
    expect(parseStringArray('```json\n["甲", "乙"]\n```')).toEqual(["甲", "乙"]);
    expect(parseStringArray('{"translations":["一","二"]}')).toEqual(["一", "二"]);

    let calls = 0;
    const http: HttpClient = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return {
          status: 200,
          text: "",
          json: { choices: [{ message: { content: "not valid json" } }] }
        };
      }
      return {
        status: 200,
        text: "",
        json: { choices: [{ message: { content: `单条译文-${calls}` } }] }
      };
    });

    const provider = new OpenAIProvider(http, {
      baseUrl: "https://api.example.com/v1",
      apiKey: "test-key",
      model: "deepseek-chat"
    });
    const out = await provider.translateBatch(["One", "Two"]);
    expect(out).toEqual(["单条译文-2", "单条译文-3"]);
  });
});

describe("TranslationManager", () => {
  it("uses cache on second call and falls back from Google to MyMemory on error", async () => {
    const http: HttpClient = vi.fn(async (req) => {
      if (req.url.includes("translate.googleapis.com")) {
        return { status: 503, text: "Service Unavailable", json: null };
      }
      if (req.url.includes("mymemory.translated.net")) {
        return {
          status: 200,
          text: "",
          json: { responseStatus: 200, responseData: { translatedText: "自动降级成功" } }
        };
      }
      return { status: 500, text: "unexpected", json: null };
    });

    const settings: PluginSettings = { ...DEFAULT_SETTINGS, provider: "google" };
    const cache = new TranslationCache(200);
    const scheduleSave = vi.fn();
    const manager = new TranslationManager(http, cache, () => settings, scheduleSave);

    const first = await manager.translateAll(["Fallback works"]);
    expect(first).toEqual(["自动降级成功"]);
    expect(scheduleSave).toHaveBeenCalledTimes(1);

    const callCountBefore = (http as ReturnType<typeof vi.fn>).mock.calls.length;
    const second = await manager.translateAll(["Fallback works"]);
    expect(second).toEqual(["自动降级成功"]);
    expect((http as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callCountBefore);
  });
});
