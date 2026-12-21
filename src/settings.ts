import { App, Notice, PluginSettingTab, SettingDefinitionItem } from "obsidian";
import type ZHCompanionPlugin from "./main";
import { PluginSettings, ProviderType } from "./translator/types";

export class ZHCompanionSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ZHCompanionPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        type: "group",
        id: "translation-scope",
        heading: "翻译范围与自动触发",
        items: [
          {
            name: "翻译更新日志（Release Notes）",
            desc: "在官方更新日志标签页顶部注入双语翻译控制条。",
            aliases: ["release notes", "changelog", "更新日志"],
            control: {
              type: "toggle",
              key: "enableReleaseNotes"
            }
          },
          {
            name: "打开更新日志时自动翻译",
            desc: "开启后，进入更新日志页面无需手动点击按钮即可自动渲染双语译文。",
            aliases: ["auto translate", "release notes"],
            control: {
              type: "toggle",
              key: "autoTranslateReleaseNotes"
            }
          },
          {
            name: "翻译社区插件详情与 README",
            desc: "在社区插件与主题详情页中支持简介与整篇 README 沉浸式双语对照。",
            aliases: ["plugin details", "readme", "社区插件"],
            control: {
              type: "toggle",
              key: "enablePluginDetails"
            }
          },
          {
            name: "打开插件详情时自动翻译",
            desc: "开启后，点开任意英文插件详情页将自动翻译简介与 README。",
            aliases: ["auto translate", "plugin details"],
            control: {
              type: "toggle",
              key: "autoTranslatePluginDetails"
            }
          },
          {
            name: "自动翻译插件市场列表卡片简介",
            desc: "开启后，进入社区插件市场网格/列表时自动翻译屏幕内可见卡片的英文简介。",
            aliases: ["plugin cards", "community market"],
            control: {
              type: "toggle",
              key: "translatePluginCards"
            }
          }
        ]
      },
      {
        type: "group",
        id: "translation-engine",
        heading: "翻译引擎",
        items: [
          {
            name: "当前翻译引擎",
            desc: "默认使用免费 Google 翻译（失败时自动降级到 MyMemory 免代理免费通道），也可切换为自定义大模型 API 获得更高技术术语准确度。",
            aliases: ["provider", "google", "mymemory", "openai", "deepseek"],
            control: {
              type: "dropdown",
              key: "provider",
              options: {
                google: "Google 免费翻译（推荐，默认）",
                mymemory: "MyMemory 免费翻译（免代理备选）",
                openai: "OpenAI 兼容大模型 API（DeepSeek / OpenAI / Ollama）"
              }
            }
          },
          {
            name: "API Base URL",
            desc: "例如 DeepSeek: https://api.deepseek.com/v1，OpenAI: https://api.openai.com/v1，本地 Ollama: http://localhost:11434/v1",
            visible: () => this.plugin.settings.provider === "openai",
            control: {
              type: "text",
              key: "openaiBaseUrl",
              placeholder: "https://api.deepseek.com/v1"
            }
          },
          {
            id: "openaiApiKey",
            name: "API Key",
            desc: "本地 Ollama 可留空；云端大模型 API 请填写对应密钥。",
            visible: () => this.plugin.settings.provider === "openai",
            render: (setting) => {
              setting.addText((text) => {
                text.inputEl.type = "password";
                text
                  .setPlaceholder("sk-...")
                  .setValue(this.plugin.settings.openaiApiKey)
                  .onChange(async (value) => {
                    this.plugin.settings.openaiApiKey = value.trim();
                    await this.plugin.saveSettings();
                  });
              });
            }
          },
          {
            name: "模型名称 (Model)",
            desc: "例如 deepseek-chat、gpt-4o-mini、qwen2.5:7b 等。",
            visible: () => this.plugin.settings.provider === "openai",
            control: {
              type: "text",
              key: "openaiModel",
              placeholder: "deepseek-chat"
            }
          },
          {
            name: "并发请求数",
            desc: "批量翻译长 README 时的最大并发批次数（1 ~ 8，推荐 3）。",
            visible: () => this.plugin.settings.provider === "openai",
            control: {
              type: "slider",
              key: "openaiConcurrency",
              min: 1,
              max: 8,
              step: 1
            }
          },
          {
            id: "testConnection",
            name: "测试当前翻译引擎",
            desc: "发送一句测试文本验证网络连接与翻译结果。",
            render: (setting) => {
              setting.addButton((btn) =>
                btn
                  .setButtonText("立即测试")
                  .setCta()
                  .onClick(async () => {
                    btn.setDisabled(true);
                    btn.setButtonText("测试中...");
                    try {
                      const translated = await this.plugin.manager.testConnection();
                      new Notice(
                        `连接成功（${this.plugin.manager.getActiveLabel()}）\n译文：${translated}`,
                        5000
                      );
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : String(err);
                      new Notice(`连接失败：${msg}`, 6000);
                    } finally {
                      btn.setDisabled(false);
                      btn.setButtonText("立即测试");
                    }
                  })
              );
            }
          }
        ]
      },
      {
        type: "group",
        id: "translation-cache",
        heading: "本地翻译缓存",
        items: [
          {
            name: "最大缓存条目数",
            desc: `当前已缓存 ${this.plugin.cache.size()} 条译文，重复打开同一页面将秒出中文。`,
            control: {
              type: "number",
              key: "maxCacheEntries",
              placeholder: "3000",
              min: 100,
              step: 100
            }
          },
          {
            id: "clearCache",
            name: "清空本地缓存",
            desc: "清除全部已缓存的中文译文，下次打开时将重新请求翻译。",
            render: (setting) => {
              setting.addButton((btn) =>
                btn
                  .setButtonText("清空缓存")
                  .setDestructive()
                  .onClick(async () => {
                    this.plugin.cache.clear();
                    await this.plugin.persistDataNow();
                    new Notice("已清空 ZH Companion 本地翻译缓存");
                    this.update();
                  })
              );
            }
          }
        ]
      }
    ];
  }

  getControlValue(key: string): unknown {
    return this.plugin.settings[key as keyof PluginSettings];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    switch (key as keyof PluginSettings) {
      case "provider":
        this.plugin.settings.provider = value as ProviderType;
        await this.plugin.saveSettings();
        this.refreshDomState();
        return;
      case "enableReleaseNotes":
        this.plugin.settings.enableReleaseNotes = Boolean(value);
        break;
      case "autoTranslateReleaseNotes":
        this.plugin.settings.autoTranslateReleaseNotes = Boolean(value);
        break;
      case "enablePluginDetails":
        this.plugin.settings.enablePluginDetails = Boolean(value);
        break;
      case "autoTranslatePluginDetails":
        this.plugin.settings.autoTranslatePluginDetails = Boolean(value);
        break;
      case "translatePluginCards":
        this.plugin.settings.translatePluginCards = Boolean(value);
        break;
      case "openaiBaseUrl":
        this.plugin.settings.openaiBaseUrl = String(value ?? "").trim();
        break;
      case "openaiApiKey":
        this.plugin.settings.openaiApiKey = String(value ?? "").trim();
        break;
      case "openaiModel":
        this.plugin.settings.openaiModel = String(value ?? "").trim();
        break;
      case "openaiConcurrency":
        this.plugin.settings.openaiConcurrency = Math.max(1, Math.min(8, Number(value) || 3));
        break;
      case "maxCacheEntries": {
        const parsed = Number(value);
        if (!Number.isNaN(parsed) && parsed >= 100) {
          this.plugin.settings.maxCacheEntries = Math.floor(parsed);
        }
        break;
      }
      default:
        return;
    }
    await this.plugin.saveSettings();
  }
}
