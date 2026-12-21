interface DomInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
  value?: string;
}

function applyDomInfo(el: HTMLElement, info?: DomInfo | string): void {
  if (!info) {
    return;
  }
  if (typeof info === "string") {
    el.className = info;
    return;
  }
  if (info.cls) {
    el.className = Array.isArray(info.cls) ? info.cls.join(" ") : info.cls;
  }
  if (info.text !== undefined) {
    el.textContent = info.text;
  }
  if (info.title !== undefined) {
    el.title = info.title;
  }
  if (info.value !== undefined && "value" in el) {
    (el as HTMLOptionElement).value = info.value;
  }
  if (info.attr) {
    for (const [k, v] of Object.entries(info.attr)) {
      if (v !== null) {
        el.setAttribute(k, String(v));
      }
    }
  }
}

function createElPolyfill<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  info?: DomInfo | string,
  doc: Document = document
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  applyDomInfo(el, info);
  return el;
}

const g = globalThis as Record<string, unknown>;

g.createEl = <K extends keyof HTMLElementTagNameMap>(tag: K, info?: DomInfo | string) =>
  createElPolyfill(tag, info);

g.createDiv = (info?: DomInfo | string) => createElPolyfill("div", info);

g.createSpan = (info?: DomInfo | string) => createElPolyfill("span", info);

g.createFragment = (cb?: (frag: DocumentFragment) => void) => {
  const frag = document.createDocumentFragment();
  cb?.(frag);
  return frag;
};

if (!Node.prototype.createEl) {
  Node.prototype.createEl = function <K extends keyof HTMLElementTagNameMap>(
    this: Node,
    tag: K,
    info?: DomInfo | string
  ) {
    const el = createElPolyfill(tag, info, this.ownerDocument ?? document);
    this.appendChild(el);
    return el;
  };
}

if (!Node.prototype.createDiv) {
  Node.prototype.createDiv = function (this: Node, info?: DomInfo | string) {
    return this.createEl("div", info);
  };
}

if (!Node.prototype.createSpan) {
  Node.prototype.createSpan = function (this: Node, info?: DomInfo | string) {
    return this.createEl("span", info);
  };
}

if (!Node.prototype.appendText) {
  Node.prototype.appendText = function (this: Node, text: string) {
    this.appendChild((this.ownerDocument ?? document).createTextNode(text));
  };
}
