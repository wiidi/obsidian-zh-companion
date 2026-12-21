# ZH Companion

**ZH Companion** is an Obsidian plugin that provides side-by-side bilingual Simplified Chinese translation for Obsidian **Release Notes**, **Community Plugins browser cards**, and **plugin detail pages (READMEs)**.

It works out of the box with free translation providers (Google Translate with automatic MyMemory fallback) and lets you switch directly from the toolbar to any OpenAI-compatible LLM API (DeepSeek, OpenAI, local Ollama, etc.) for higher technical translation quality.

[简体中文说明 ↓](#简体中文说明)

---

## Features

- **Side-by-side bilingual reading**: Displays Simplified Chinese translations directly beneath each English heading, paragraph, and list item while preserving fenced code blocks and inline `` `code` `` spans.
- **Full coverage of Obsidian plugin & changelog views**:
  - **Release Notes**: Automatically translates the active changelog and lazily loaded patch-note callouts.
  - **Community Plugins list cards**: Viewport-aware lazy translation via `IntersectionObserver` with instant updates when searching or scrolling.
  - **Community Plugin details & README**: Full support for Obsidian 1.15+ standalone popout modal windows (`is-popout-modal`), mounting a clean control bar directly above the README.
- **Inline engine switcher**: Switch translation providers directly from the toolbar dropdown without opening Settings:
  - `Free · Google` (default, with automatic failover to MyMemory)
  - `Free · MyMemory` (proxy-free fallback)
  - `AI · <Model>` (custom OpenAI-compatible endpoint: DeepSeek, OpenAI, local Ollama, etc.)
- **One-click visibility toggle & re-translation**: Hide/show Chinese translations or bypass the cache to re-translate any view.
- **Local per-engine LRU cache**: Stores translations locally by engine namespace (up to 3,000 entries by default) so revisiting pages or switching back to a previously used engine is instant.

---

## Installation

### Community Plugins (Recommended)
1. Open **Settings → Community plugins → Browse**.
2. Search for **ZH Companion**.
3. Click **Install**, then **Enable**.

### Manual Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub Release](https://github.com/wiidi/obsidian-zh-companion/releases/latest).
2. Create a folder `<vault>/.obsidian/plugins/zh-companion/` and copy the three files into it.
3. Reload Obsidian and enable **ZH Companion** under **Settings → Community plugins**.

---

## LLM API Configuration (Optional)

Open **Settings → ZH Companion**:
1. Change **Current translation engine** to **OpenAI-compatible LLM API**.
2. Fill in **API Base URL**, **API Key** (optional for local Ollama), and **Model**, for example:
   - **DeepSeek**: `https://api.deepseek.com/v1` / `deepseek-chat`
   - **OpenAI**: `https://api.openai.com/v1` / `gpt-4o-mini`
   - **Local Ollama**: `http://localhost:11434/v1` / `qwen2.5:7b`
3. Click **Test now** to verify connectivity. Once configured, you can freely switch between free engines and your LLM right from any toolbar dropdown.

---

## Network & Privacy Disclosure

- This plugin **never reads, accesses, modifies, or uploads any of your vault notes or personal files**.
- Only public English UI text currently displayed in Obsidian's built-in **Release Notes** or **Community Plugins** browser is sent to the translation provider you select (Google Translate, MyMemory, or your self-configured OpenAI-compatible endpoint).
- All settings and cached translations are stored strictly locally in the plugin's `data.json` file and can be cleared anytime from Settings.

---

## Development

```bash
npm install
npm test
npm run build
```

Deploy locally to one or more vaults:

```bash
node scripts/deploy.mjs "/path/to/your/vault"
```

---

## 简体中文说明

**ZH Companion（中文伴侣）** 为 Obsidian 官方**更新日志（Release Notes）**、**社区插件市场列表卡片**以及**插件详情页 README** 提供沉浸式中文双语对照翻译。默认开箱即用（免费翻译通道），并支持在工具栏右侧一键切换为自定义 OpenAI 兼容大模型 API（DeepSeek / OpenAI / 本地 Ollama 等）。

### 主要特性

- **沉浸式双语对照**：中文译文展示在英文段落下方，自动保护代码块与行内 `` `code` `` 片段，支持一键隐藏/显示译文与强制重译。
- **全面覆盖三大场景**：更新日志（含展开的补丁说明）、社区插件市场卡片列表（视口懒加载 + 搜索增量翻译）、插件详情页与完整 README（全面兼容 Obsidian 1.15+ 独立弹窗）。
- **工具栏一键切换翻译引擎**：点击工具栏右侧下拉选择器即可实时切换 `免费·Google` / `免费·MyMemory` / `AI·<模型名>` 并立即生效。
- **本地分引擎 LRU 缓存**：默认缓存最多 3000 条译文，重复打开页面或切回已译引擎秒级呈现。

### 网络与隐私说明

- 本插件**不会读取、上传或修改你仓库中的任何个人笔记内容**。
- 仅在浏览官方更新日志或社区插件市场/详情页时，将页面中的公开英文说明发送至你选定的翻译服务，缓存与配置仅保存在本地 `data.json` 中。

---

## License

[MIT](./LICENSE)
