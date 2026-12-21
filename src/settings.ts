import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type ZHCompanionPlugin from "./main";
import { ProviderType } from "./translator/types";

export class ZHCompanionSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ZHCompanionPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "ZH Companion 中文伴侣设置" });

    // --- 翻译范围与触发 ---
    containerEl.createEl("h3", { text: "翻译范围与自动触发" });

    new Setting(containerEl)
      .setName("翻译 Obsidian 更新日志（Release Notes）")
      .setDesc("在官方更新日志标签页顶部注入双语翻译控制条。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableReleaseNotes)
          .onChange(async (value) => {
            this.plugin.settings.enableReleaseNotes = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("打开更新日志时自动翻译")
      .setDesc("开启后，进入更新日志页面无需手动点击按钮即可自动渲染双语译文。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoTranslateReleaseNotes)
          .onChange(async (value) => {
            this.plugin.settings.autoTranslateReleaseNotes = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("翻译社区插件详情与 README")
      .setDesc("在社区插件与主题详情页中支持简介与整篇 README 沉浸式双语对照。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enablePluginDetails)
          .onChange(async (value) => {
            this.plugin.settings.enablePluginDetails = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("打开插件详情时自动翻译")
      .setDesc("开启后，点开任意英文插件详情页将自动翻译简介与 README。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoTranslatePluginDetails)
          .onChange(async (value) => {
            this.plugin.settings.autoTranslatePluginDetails = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("自动翻译插件市场列表卡片简介")
      .setDesc("开启后，进入社区插件市场网格/列表时自动翻译屏幕内可见卡片的英文简介。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.translatePluginCards)
          .onChange(async (value) => {
            this.plugin.settings.translatePluginCards = value;
            await this.plugin.saveSettings();
          })
      );

    // --- 翻译引擎 ---
    containerEl.createEl("h3", { text: "翻译引擎" });

    new Setting(containerEl)
      .setName("当前翻译引擎")
      .setDesc("默认使用免费 Google 翻译（失败时自动降级到 MyMemory 免代理免费通道），也可切换为自定义大模型 API 获得更高技术术语准确度。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("google", "Google 免费翻译（推荐，默认）")
          .addOption("mymemory", "MyMemory 免费翻译（免代理备选）")
          .addOption("openai", "OpenAI 兼容大模型 API（DeepSeek / OpenAI / Ollama）")
          .setValue(this.plugin.settings.provider)
          .onChange(async (value) => {
            this.plugin.settings.provider = value as ProviderType;
            await this.plugin.saveSettings();
            this.display();
          })
      );

    if (this.plugin.settings.provider === "openai") {
      new Setting(containerEl)
        .setName("API Base URL")
        .setDesc("例如 DeepSeek: https://api.deepseek.com/v1，OpenAI: https://api.openai.com/v1，本地 Ollama: http://localhost:11434/v1")
        .addText((text) =>
          text
            .setPlaceholder("https://api.deepseek.com/v1")
            .setValue(this.plugin.settings.openaiBaseUrl)
            .onChange(async (value) => {
              this.plugin.settings.openaiBaseUrl = value.trim();
              await this.plugin.saveSettings();
            })
        );

      new Setting(containerEl)
        .setName("API Key")
        .setDesc("本地 Ollama 可留空；云端大模型 API 请填写对应密钥。")
        .addText((text) => {
          text.inputEl.type = "password";
          text
            .setPlaceholder("sk-...")
            .setValue(this.plugin.settings.openaiApiKey)
            .onChange(async (value) => {
              this.plugin.settings.openaiApiKey = value.trim();
              await this.plugin.saveSettings();
            });
        });

      new Setting(containerEl)
        .setName("模型名称 (Model)")
        .setDesc("例如 deepseek-chat、gpt-4o-mini、qwen2.5:7b 等。")
        .addText((text) =>
          text
            .setPlaceholder("deepseek-chat")
            .setValue(this.plugin.settings.openaiModel)
            .onChange(async (value) => {
              this.plugin.settings.openaiModel = value.trim();
              await this.plugin.saveSettings();
            })
        );

      new Setting(containerEl)
        .setName("并发请求数")
        .setDesc("批量翻译长 README 时的最大并发批次数（1 ~ 8，推荐 3）。")
        .addSlider((slider) =>
          slider
            .setLimits(1, 8, 1)
            .setValue(this.plugin.settings.openaiConcurrency)
            .setDynamicTooltip()
            .onChange(async (value) => {
              this.plugin.settings.openaiConcurrency = value;
              await this.plugin.saveSettings();
            })
        );
    }

    new Setting(containerEl)
      .setName("测试当前翻译引擎")
      .setDesc("发送一句测试文本验证网络连接与翻译结果。")
      .addButton((btn) =>
        btn
          .setButtonText("立即测试")
          .setCta()
          .onClick(async () => {
            btn.setDisabled(true);
            btn.setButtonText("测试中...");
            try {
              const translated = await this.plugin.manager.testConnection();
              new Notice(`连接成功（${this.plugin.manager.getActiveLabel()}）\n译文：${translated}`, 5000);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              new Notice(`连接失败：${msg}`, 6000);
            } finally {
              btn.setDisabled(false);
              btn.setButtonText("立即测试");
            }
          })
      );

    // --- 缓存管理 ---
    containerEl.createEl("h3", { text: "本地翻译缓存" });

    new Setting(containerEl)
      .setName("最大缓存条目数")
      .setDesc(`当前已缓存 ${this.plugin.cache.size()} 条译文，重复打开同一页面将秒出中文。`)
      .addText((text) =>
        text
          .setPlaceholder("3000")
          .setValue(String(this.plugin.settings.maxCacheEntries))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (!Number.isNaN(parsed) && parsed >= 100) {
              this.plugin.settings.maxCacheEntries = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("清空本地缓存")
      .setDesc("清除全部已缓存的中文译文，下次打开时将重新请求翻译。")
      .addButton((btn) =>
        btn
          .setButtonText("清空缓存")
          .setWarning()
          .onClick(async () => {
            this.plugin.cache.clear();
            await this.plugin.persistDataNow();
            new Notice("已清空 ZH Companion 本地翻译缓存");
            this.display();
          })
      );
  }
}
