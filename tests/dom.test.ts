import { describe, expect, it } from "vitest";
import { extractTranslatableBlocks, shouldTranslateText } from "../src/dom/extractor";
import {
  buildTranslatedFragment,
  clearTranslations,
  isTranslationsHidden,
  renderBlockTranslation,
  setTranslationsHidden
} from "../src/dom/renderer";

describe("shouldTranslateText", () => {
  it("accepts normal English sentences and ignores Chinese/versions/URLs", () => {
    expect(shouldTranslateText("Improved canvas rendering performance.")).toBe(true);
    expect(shouldTranslateText("Added support for [[CODE_0]] option.")).toBe(true);
    expect(shouldTranslateText("v1.15.1")).toBe(false);
    expect(shouldTranslateText("https://obsidian.md/changelog")).toBe(false);
    expect(shouldTranslateText("这是一个已经是中文的插件说明")).toBe(false);
    expect(shouldTranslateText("12345")).toBe(false);
  });
});

describe("extractTranslatableBlocks & renderBlockTranslation", () => {
  it("extracts headings, paragraphs, inline code placeholders, and nested lists without duplicating parent/child text", () => {
    const root = document.createElement("div");
    root.className = "release-notes-view";
    root.innerHTML = `
      <h1>Obsidian 1.15.1 Release Notes</h1>
      <p>Use <code>Cmd+P</code> to open the command palette.</p>
      <pre><code>const x = "do not translate code blocks";</code></pre>
      <ul>
        <li>Added new graph filter
          <ul>
            <li>Supports regex matching</li>
          </ul>
        </li>
        <li>已经翻译好的中文条目</li>
      </ul>
    `;
    document.body.appendChild(root);

    const blocks = extractTranslatableBlocks(root);
    expect(blocks.map((b) => b.textWithPlaceholders)).toEqual([
      "Obsidian 1.15.1 Release Notes",
      "Use [[CODE_0]] to open the command palette.",
      "Added new graph filter",
      "Supports regex matching"
    ]);
    expect(blocks[1].codeSnippets).toEqual(["Cmd+P"]);
    expect(blocks[2].insertMode).toBe("before-nested-list");
    expect(blocks[2].nestedListEl?.tagName).toBe("UL");

    // Render bilingual translations
    renderBlockTranslation(blocks[0], "Obsidian 1.15.1 更新日志");
    renderBlockTranslation(blocks[1], "使用 [[CODE_0]] 打开命令面板。");
    renderBlockTranslation(blocks[2], "新增关系图谱过滤器");

    const renderedCode = root.querySelector(".zh-companion-inline-code");
    expect(renderedCode?.textContent).toBe("Cmd+P");

    // Verify nested list item translation sits BEFORE the nested <ul>
    const parentLi = blocks[2].element;
    const childTags = Array.from(parentLi.children).map((c) => c.tagName);
    expect(childTags).toEqual(["DIV", "UL"]);

    // Re-rendering the same block must not duplicate nodes
    renderBlockTranslation(blocks[1], "按 [[CODE_0]] 打开命令面板。");
    expect(root.querySelectorAll('[data-zh-companion="translation"]').length).toBe(3);

    // Extracting again ignores our injected translation blocks
    const blocksAfter = extractTranslatableBlocks(root);
    expect(blocksAfter.length).toBe(4);

    // Visibility toggle & clear
    setTranslationsHidden(root, true);
    expect(isTranslationsHidden(root)).toBe(true);
    clearTranslations(root);
    expect(root.querySelectorAll('[data-zh-companion="translation"]').length).toBe(0);
    expect(isTranslationsHidden(root)).toBe(false);

    root.remove();
  });

  it("handles full-width bracket variations when restoring placeholders", () => {
    const frag = buildTranslatedFragment(
      "请运行 【【 CODE_0 】】 来启用功能",
      ["npm run build"],
      document
    );
    const wrap = document.createElement("div");
    wrap.appendChild(frag);
    expect(wrap.querySelector("code")?.textContent).toBe("npm run build");
    expect(wrap.textContent).toBe("请运行 npm run build 来启用功能");
  });

  it("extracts Obsidian 1.15.1 community plugin details (meta desc + readme)", () => {
    const details = document.createElement("div");
    details.className = "community-modal-details";
    details.innerHTML = `
      <div class="community-modal-info">
        <div class="community-modal-meta">
          <div class="community-modal-info-name">Dataview</div>
          <div class="community-modal-info-desc">Treat your Obsidian vault as a database which you can query from.</div>
          <div class="community-modal-button-container"><button>Install</button></div>
        </div>
        <div class="community-modal-readme markdown-rendered">
          <h2>Features</h2>
          <p>Query notes using <code>TABLE</code> or <code>LIST</code> syntax.</p>
        </div>
      </div>
    `;
    document.body.appendChild(details);

    const blocks = extractTranslatableBlocks(details);
    expect(blocks.map((b) => b.textWithPlaceholders)).toEqual([
      "Treat your Obsidian vault as a database which you can query from.",
      "Features",
      "Query notes using [[CODE_0]] or [[CODE_1]] syntax."
    ]);
    expect(blocks[0].variant).toBe("compact");
    expect(blocks[2].codeSnippets).toEqual(["TABLE", "LIST"]);

    details.remove();
  });
});
