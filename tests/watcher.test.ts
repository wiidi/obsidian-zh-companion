import { afterEach, describe, expect, it, vi } from "vitest";
import { Notice } from "obsidian";
import { CompanionWatcher } from "../src/dom/watcher";
import { TranslationCache } from "../src/translator/cache";
import { TranslationManager } from "../src/translator/manager";
import { DEFAULT_SETTINGS, HttpClient, PluginSettings } from "../src/translator/types";

const notices = (Notice as unknown as { messages: string[] }).messages;

function createFakeApp() {
  return {
    workspace: {
      on: vi.fn(() => ({})),
      offref: vi.fn()
    }
  } as unknown as import("obsidian").App;
}

describe("CompanionWatcher inline engine switcher", () => {
  afterEach(() => {
    notices.length = 0;
    document.body.innerHTML = "";
  });

  it("renders engine dropdown, guards unconfigured openai, and switches & re-translates on change", async () => {
    const settings: PluginSettings = {
      ...DEFAULT_SETTINGS,
      autoTranslateReleaseNotes: false
    };
    const cache = new TranslationCache(100);
    const http: HttpClient = async (req) => {
      if (req.url.includes("mymemory")) {
        return {
          status: 200,
          text: "",
          json: {
            responseStatus: 200,
            responseData: { translatedText: "MyMemory译文" }
          }
        };
      }
      return {
        status: 200,
        text: "",
        json: [[["Google译文", "src", null, null, 1]]]
      };
    };

    const manager = new TranslationManager(http, cache, () => settings, () => {});
    const onProviderChange = vi.fn(async (provider: PluginSettings["provider"]) => {
      settings.provider = provider;
      watcher.refreshSettings();
    });

    const leaf = document.createElement("div");
    leaf.className = "workspace-leaf-content";
    leaf.setAttribute("data-type", "release-notes");
    leaf.innerHTML = `
      <div class="release-notes-view">
        <p>This update brings faster Mermaid diagrams and new CLI commands.</p>
      </div>
    `;
    document.body.appendChild(leaf);

    const watcher = new CompanionWatcher(createFakeApp(), manager, () => settings, onProviderChange);
    watcher.start();

    await new Promise((r) => setTimeout(r, 200));

    const select = leaf.querySelector<HTMLSelectElement>(".zh-companion-engine-select");
    expect(select).not.toBeNull();
    expect(select!.value).toBe("google");
    expect(Array.from(select!.options).map((o) => o.value)).toEqual([
      "google",
      "mymemory",
      "openai"
    ]);

    // Attempting to switch to unconfigured cloud OpenAI reverts and shows Notice
    select!.value = "openai";
    select!.dispatchEvent(new Event("change"));
    await new Promise((r) => setTimeout(r, 20));
    expect(select!.value).toBe("google");
    expect(notices.length).toBe(1);
    expect(onProviderChange).not.toHaveBeenCalled();

    // Switching to MyMemory persists provider and immediately translates with MyMemory
    select!.value = "mymemory";
    select!.dispatchEvent(new Event("change"));
    await new Promise((r) => setTimeout(r, 50));

    expect(onProviderChange).toHaveBeenCalledWith("mymemory");
    expect(settings.provider).toBe("mymemory");
    expect(leaf.querySelector(".zh-companion-trans")?.textContent).toBe("MyMemory译文");

    watcher.destroy();
  });
});
