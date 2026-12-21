import { ExtractedBlock, MARKER_ATTR } from "./extractor";

const TRANSLATION_ROLE = "translation";
const HIDDEN_CLASS = "zh-companion-hidden";

// Matches [[CODE_0]], [[ CODE_0 ]], 【【CODE_0】】 etc.
const PLACEHOLDER_REGEX = /(?:\[\s*\[|【\s*【)\s*CODE[_\s-]*(\d+)\s*(?:\]\s*\]|】\s*】)/gi;

export function buildTranslatedFragment(
  translatedText: string,
  codeSnippets: string[],
  doc: Document
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  PLACEHOLDER_REGEX.lastIndex = 0;
  while ((match = PLACEHOLDER_REGEX.exec(translatedText)) !== null) {
    if (match.index > lastIndex) {
      fragment.appendChild(doc.createTextNode(translatedText.slice(lastIndex, match.index)));
    }
    const idx = Number.parseInt(match[1], 10);
    const snippet = codeSnippets[idx];
    if (snippet !== undefined) {
      const codeEl = doc.createElement("code");
      codeEl.className = "zh-companion-inline-code";
      codeEl.textContent = snippet;
      fragment.appendChild(codeEl);
    } else {
      fragment.appendChild(doc.createTextNode(match[0]));
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < translatedText.length) {
    fragment.appendChild(doc.createTextNode(translatedText.slice(lastIndex)));
  }

  return fragment;
}

export function renderBlockTranslation(
  block: ExtractedBlock,
  translatedText: string
): HTMLElement | null {
  const { element } = block;
  if (!element.isConnected) {
    return null;
  }

  removeExistingTranslationForBlock(block);

  const doc = element.ownerDocument;
  const transEl = doc.createElement("div");
  transEl.setAttribute(MARKER_ATTR, TRANSLATION_ROLE);
  transEl.className = `zh-companion-trans zh-companion-trans--${block.variant}`;
  transEl.appendChild(buildTranslatedFragment(translatedText, block.codeSnippets, doc));

  if (block.insertMode === "before-nested-list" && block.nestedListEl?.parentElement === element) {
    element.insertBefore(transEl, block.nestedListEl);
  } else if (block.insertMode === "inside-end") {
    element.appendChild(transEl);
  } else {
    element.insertAdjacentElement("afterend", transEl);
  }

  return transEl;
}

function removeExistingTranslationForBlock(block: ExtractedBlock): void {
  const { element } = block;
  if (block.insertMode === "after") {
    const next = element.nextElementSibling;
    if (next && next.getAttribute(MARKER_ATTR) === TRANSLATION_ROLE) {
      next.remove();
    }
    return;
  }

  for (const child of Array.from(element.children)) {
    if (child.getAttribute(MARKER_ATTR) === TRANSLATION_ROLE) {
      child.remove();
    }
  }
}

export function clearTranslations(container: HTMLElement): void {
  container.classList.remove(HIDDEN_CLASS);
  const nodes = container.querySelectorAll(`[${MARKER_ATTR}="${TRANSLATION_ROLE}"]`);
  nodes.forEach((n) => n.remove());
}

export function setTranslationsHidden(container: HTMLElement, hidden: boolean): void {
  container.classList.toggle(HIDDEN_CLASS, hidden);
}

export function isTranslationsHidden(container: HTMLElement): boolean {
  return container.classList.contains(HIDDEN_CLASS);
}
