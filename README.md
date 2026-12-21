# ZH Companion (中文伴侣)

**ZH Companion** 为 Obsidian 官方**更新日志（Release Notes）**、**社区插件市场卡片**以及**插件详情页 README** 提供沉浸式中文双语对照翻译。默认开箱即用（免费翻译通道），同时支持随时在工具栏一键切换为自定义 OpenAI 兼容大模型 API（DeepSeek / OpenAI / 本地 Ollama 等）。

> Bilingual Chinese translation companion for Obsidian Release Notes and the Community Plugins browser (cards & README details). Works out of the box with free translation providers and supports switching to custom OpenAI-compatible LLM APIs right from the toolbar.

---

## 主要特性 / Features

- **沉浸式双语对照**：中文译文优雅地展示在英文段落下方，自动保护代码块与行内 `` `code` `` 片段，支持一键隐藏/显示译文与强制重译。
- **全面覆盖三大场景**：
  - **更新日志（Release Notes）**：自动翻译当前版本与展开的补丁说明。
  - **社区插件市场列表卡片**：通过视口懒加载自动翻译可见卡片简介，支持搜索与滚动增量翻译。
  - **插件详情页与 README**：支持 Obsidian 1.15+ 独立弹窗窗口（Popout Modal），精准在按钮栏下方挂载控制条并流式渲染双语 README。
- **工具栏一键切换翻译引擎**：无需进入设置页，点击工具栏右侧下拉选择器即可即时切换：
  - `免费·Google`（默认，失败自动降级至 MyMemory）
  - `免费·MyMemory`（免代理备选）
  - `AI·<Model>`（OpenAI 兼容接口：DeepSeek / OpenAI / 本地 Ollama 等）
- **本地 LRU 翻译缓存**：按翻译引擎分命名空间缓存（默认最多 3000 条），二次打开页面或切回已译引擎秒级呈现，不重复消耗请求。

---

## 安装方式 / Installation

### 1. 社区插件市场（审核上线后）
在 Obsidian 中进入 **设置 → 第三方插件 → 浏览**，搜索 `ZH Companion`，点击安装并启用。

### 2. 通过 BRAT 安装（抢先体验）
1. 安装并启用 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 插件。
2. 在 BRAT 设置中点击 **Add Beta plugin**，输入仓库地址：`wiidi/obsidian-zh-companion`。
3. 在 **第三方插件** 列表中启用 **ZH Companion**。

### 3. 手动安装
1. 前往本仓库的 [Releases](https://github.com/wiidi/obsidian-zh-companion/releases) 页面，下载最新版本的 `main.js`、`manifest.json` 和 `styles.css`。
2. 在你的库目录下创建 `.obsidian/plugins/zh-companion/` 文件夹，将上述 3 个文件放入其中。
3. 重启 Obsidian 或刷新第三方插件列表，启用 **ZH Companion**。

---

## 自定义大模型配置 / LLM API Configuration

进入 **设置 → ZH Companion**：
1. 将「当前翻译引擎」切换为 **OpenAI 兼容大模型 API**。
2. 填写 **API Base URL**、**API Key**（本地 Ollama 可留空）与 **模型名称**，例如：
   - **DeepSeek**: `https://api.deepseek.com/v1` / `deepseek-chat`
   - **OpenAI**: `https://api.openai.com/v1` / `gpt-4o-mini`
   - **本地 Ollama**: `http://localhost:11434/v1` / `qwen2.5:7b`
3. 点击 **立即测试** 验证连通性；配置完成后，后续可直接在任意翻译控制条右侧下拉菜单中随时切换。

---

## 网络与隐私说明 / Network & Privacy Disclosure

- 本插件**不会读取、上传或修改你仓库中的任何个人笔记内容**。
- 仅当浏览 Obsidian 官方更新日志或社区插件市场/详情页时，插件会将页面中的公开英文说明文本发送至你所选择的翻译服务（默认 Google 免费翻译 / MyMemory 免费翻译，或你自行配置的 OpenAI 兼容接口）以获取中文译文。
- 所有翻译缓存与配置仅保存在本地插件目录的 `data.json` 中，可随时在设置页一键清空。

---

## 开发与构建 / Development

```bash
npm install
npm test
npm run build
```

本地部署到指定仓库：

```bash
node scripts/deploy.mjs "/path/to/your/vault"
```

---

## License

[MIT](./LICENSE)
