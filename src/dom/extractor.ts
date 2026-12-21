export const MARKER_ATTR = "data-zh-companion";

export type InsertMode = "after" | "inside-end" | "before-nested-list";

export interface ExtractedBlock {
  element: HTMLElement;
  insertMode: InsertMode;
  nestedListEl?: HTMLElement;
  variant: "heading" | "paragraph" | "list-item" | "compact";
  textWithPlaceholders: string;
  codeSnippets: string[];
}

const SKIP_CONTAINER_SELECTOR =
  `[${MARKER_ATTR}], pre, code, kbd, svg, script, style, button, input, textarea, select, .zh-companion-trans`;

const BLOCK_SELECTOR = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "li",
  "blockquote",
  "td",
  "th",
  "summary",
  "figcaption",
  ".community-modal-info-desc"
].join(", ");

const NESTED_BLOCK_TAGS = new Set([
  "UL",
  "OL",
  "DIV",
  "P",
  "PRE",
  "BLOCKQUOTE",
  "TABLE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6"
]);

export function shouldTranslateText(rawText: string): boolean {
  const withoutPlaceholders = rawText.replace(/\[\[CODE_\d+\]\]/g, " ").trim();
  if (withoutPlaceholders.length < 2) {
    return false;
  }
  // Skip pure URLs
  if (/^https?:\/\/\S+$/i.test(withoutPlaceholders)) {
    return false;
  }
  // Skip pure version numbers like v1.15.1 or 2.0.3-beta.1
  if (/^v?\d+(?:\.\d+)+(?:-[\w.]+)?$/i.test(withoutPlaceholders)) {
    return false;
  }
  // Must contain at least one English word (2+ Latin letters)
  if (!/[a-zA-Z]{2,}/.test(withoutPlaceholders)) {
    return false;
  }

  const cjkMatches = withoutPlaceholders.match(/[\u4e00-\u9fff]/g) ?? [];
  const latinMatches = withoutPlaceholders.match(/[a-zA-Z]/g) ?? [];
  const totalLetters = cjkMatches.length + latinMatches.length;
  if (totalLetters === 0) {
    return false;
  }
  // Skip text that is already predominantly Chinese
  if (cjkMatches.length / totalLetters >= 0.3) {
    return false;
  }
  return true;
}

export function extractTranslatableBlocks(container: HTMLElement): ExtractedBlock[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  const blocks: ExtractedBlock[] = [];
  const seen = new Set<HTMLElement>();

  for (const el of candidates) {
    if (seen.has(el)) {
      continue;
    }
    if (el.closest(SKIP_CONTAINER_SELECTOR)) {
      continue;
    }
    const tag = el.tagName.toUpperCase();

    // If a blockquote contains child block elements (e.g., <p>), let those children be extracted instead
    if (tag === "BLOCKQUOTE" && el.querySelector("p, li, h1, h2, h3, h4, h5, h6, ul, ol")) {
      continue;
    }

    // For <li>, inspect whether it has child <p> or nested lists
    if (tag === "LI") {
      const hasDirectParagraph = Array.from(el.children).some(
        (child) => child.tagName.toUpperCase() === "P"
      );
      const { text, codeSnippets, firstNestedBlock } = extractDirectInlineContent(el);

      if (hasDirectParagraph && !shouldTranslateText(text)) {
        // The child <p> inside this <li> will handle the text
        continue;
      }
      if (!shouldTranslateText(text)) {
        continue;
      }
      seen.add(el);
      blocks.push({
        element: el,
        insertMode: firstNestedBlock ? "before-nested-list" : "inside-end",
        nestedListEl: firstNestedBlock,
        variant: "list-item",
        textWithPlaceholders: text,
        codeSnippets
      });
      continue;
    }

    const { text, codeSnippets } = extractInlineContent(el);
    if (!shouldTranslateText(text)) {
      continue;
    }

    seen.add(el);
    const isHeading = /^H[1-6]$/.test(tag);
    const isCompact =
      tag === "TD" ||
      tag === "TH" ||
      tag === "SUMMARY" ||
      tag === "FIGCAPTION" ||
      el.classList.contains("community-modal-info-desc");

    blocks.push({
      element: el,
      insertMode: isCompact ? "inside-end" : "after",
      variant: isHeading ? "heading" : isCompact ? "compact" : "paragraph",
      textWithPlaceholders: text,
      codeSnippets
    });
  }

  return blocks;
}

function extractInlineContent(root: HTMLElement): { text: string; codeSnippets: string[] } {
  const codeSnippets: string[] = [];
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    const el = node as HTMLElement;
    if (el.hasAttribute(MARKER_ATTR)) {
      return;
    }
    const tag = el.tagName.toUpperCase();
    if (tag === "PRE" || tag === "SVG" || tag === "SCRIPT" || tag === "STYLE" || tag === "IMG") {
      return;
    }
    if (tag === "BR") {
      parts.push(" ");
      return;
    }
    if (tag === "CODE" || tag === "KBD") {
      const snippet = (el.textContent ?? "").trim();
      if (snippet) {
        const idx = codeSnippets.length;
        codeSnippets.push(snippet);
        parts.push(`[[CODE_${idx}]]`);
      }
      return;
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  for (const child of Array.from(root.childNodes)) {
    walk(child);
  }

  return {
    text: normalizeSpaces(parts.join("")),
    codeSnippets
  };
}

function extractDirectInlineContent(li: HTMLElement): {
  text: string;
  codeSnippets: string[];
  firstNestedBlock?: HTMLElement;
} {
  const codeSnippets: string[] = [];
  const parts: string[] = [];
  let firstNestedBlock: HTMLElement | undefined;

  const walkInline = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    const el = node as HTMLElement;
    if (el.hasAttribute(MARKER_ATTR)) {
      return;
    }
    const tag = el.tagName.toUpperCase();
    if (tag === "PRE" || tag === "SVG" || tag === "SCRIPT" || tag === "STYLE" || tag === "IMG") {
      return;
    }
    if (tag === "BR") {
      parts.push(" ");
      return;
    }
    if (tag === "CODE" || tag === "KBD") {
      const snippet = (el.textContent ?? "").trim();
      if (snippet) {
        const idx = codeSnippets.length;
        codeSnippets.push(snippet);
        parts.push(`[[CODE_${idx}]]`);
      }
      return;
    }
    for (const child of Array.from(el.childNodes)) {
      walkInline(child);
    }
  };

  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const childEl = child as HTMLElement;
      if (childEl.hasAttribute(MARKER_ATTR)) {
        continue;
      }
      const tag = childEl.tagName.toUpperCase();
      if (NESTED_BLOCK_TAGS.has(tag)) {
        if (!firstNestedBlock) {
          firstNestedBlock = childEl;
        }
        continue;
      }
    }
    walkInline(child);
  }

  return {
    text: normalizeSpaces(parts.join("")),
    codeSnippets,
    firstNestedBlock
  };
}

function normalizeSpaces(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}
