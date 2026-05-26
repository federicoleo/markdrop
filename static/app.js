const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const statusEl = document.getElementById("status");
const pagesEl = document.getElementById("pages");
const markdownOutput = document.getElementById("markdownOutput");
const downloadLink = document.getElementById("downloadLink");
const copyButton = document.getElementById("copyButton");
const resultTitle = document.getElementById("resultTitle");
const convertButton = document.getElementById("convertButton");
const fileNameEl = document.getElementById("fileName");
const progressEl = document.getElementById("progress");
const statusChip = document.getElementById("statusChip");
const wordCountEl = document.getElementById("wordCount");
const newButton = document.getElementById("newButton");
const rawViewButton = document.getElementById("rawViewButton");
const previewViewButton = document.getElementById("previewViewButton");
const renderedMarkdown = document.getElementById("renderedMarkdown");

let selectedFile = null;
let previewUrl = null;
let currentView = "raw";

fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  if (file) loadPdf(file);
});

dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("dragover");
  const [file] = event.dataTransfer.files;
  if (file) loadPdf(file);
});

copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(markdownOutput.value);
  copyButton.textContent = "Copiato";
  window.setTimeout(() => {
    copyButton.textContent = "Copia";
  }, 1200);
});

convertButton.addEventListener("click", () => {
  if (selectedFile) convert(selectedFile);
});

newButton.addEventListener("click", clearSelectedFile);

markdownOutput.addEventListener("input", () => {
  refreshRenderedMarkdown();
  wordCountEl.textContent = `${countWords(markdownOutput.value)} parole`;
});

rawViewButton.addEventListener("click", () => setMarkdownView("raw"));
previewViewButton.addEventListener("click", () => setMarkdownView("preview"));

function loadPdf(file) {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    clearSelectedFile();
    setStatus("Carica un file PDF.", true);
    setStatusChip("Errore", "error");
    return;
  }

  selectedFile = file;
  resetResult();
  renderLocalPreview(file);
  fileNameEl.textContent = file.name;
  convertButton.disabled = false;
  setStatusChip(`${formatBytes(file.size)} PDF`, "ready");
  setStatus("Documento pronto. Avvia la conversione quando vuoi.");
}

async function convert(file) {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    setStatus("Carica un file PDF.", true);
    return;
  }

  const body = new FormData();
  body.append("file", file);

  setBusy(true);
  resetResult();
  setStatusChip("Conversione", "busy");
  setStatus(`Conversione di ${file.name} in corso...`);

  try {
    const response = await fetch("/api/convert", {
      method: "POST",
      body,
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.detail || "Conversione non riuscita.");
    }

    renderResult(payload);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
}

function renderResult(payload) {
  markdownOutput.value = `# ${stripPdfExtension(payload.filename)}\n\n${payload.markdown || ""}`.trim() + "\n";
  refreshRenderedMarkdown();
  resultTitle.textContent = "Markdown";
  wordCountEl.textContent = `${countWords(payload.markdown || "")} parole - ${payload.page_count} pagine`;
  downloadLink.href = payload.download_url;
  downloadLink.classList.remove("hidden");
  copyButton.disabled = false;
  setStatusChip("Convertito", "done");
  setStatus("Conversione completata.");
  setMarkdownView("preview");

  pagesEl.innerHTML = "";
  for (const page of payload.pages) {
    const card = document.createElement("article");
    card.className = "page-card";

    const header = document.createElement("header");
    header.textContent = `Pagina ${page.number}`;

    const image = document.createElement("img");
    image.src = page.image_url;
    image.alt = `Anteprima pagina ${page.number}`;
    image.loading = "lazy";

    card.append(header, image);
    pagesEl.append(card);
  }
}

function renderLocalPreview(file) {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
  }

  previewUrl = URL.createObjectURL(file);
  const frame = document.createElement("iframe");
  frame.className = "pdf-preview";
  frame.src = previewUrl;
  frame.title = `Anteprima ${file.name}`;
  pagesEl.innerHTML = "";
  pagesEl.append(frame);
}

function resetResult() {
  markdownOutput.value = "";
  renderedMarkdown.innerHTML = "";
  resultTitle.textContent = "Markdown";
  wordCountEl.textContent = "Nessun contenuto generato";
  downloadLink.classList.add("hidden");
  downloadLink.removeAttribute("href");
  copyButton.disabled = true;
  copyButton.textContent = "Copia";
  setMarkdownView("raw");
  statusEl.classList.remove("error");
}

function clearSelectedFile() {
  selectedFile = null;
  fileInput.value = "";
  fileNameEl.textContent = "Nessun PDF caricato";
  convertButton.disabled = true;
  pagesEl.innerHTML = "";
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
  renderEmptyPreview();
  resetResult();
  setStatus("Carica un PDF per visualizzarlo.");
  setStatusChip("In attesa", "idle");
}

function renderEmptyPreview() {
  pagesEl.innerHTML = '<div class="empty-preview">Anteprima PDF</div>';
}

function setBusy(isBusy) {
  convertButton.disabled = isBusy || !selectedFile;
  fileInput.disabled = isBusy;
  dropzone.classList.toggle("disabled", isBusy);
  progressEl.classList.toggle("hidden", !isBusy);
  progressEl.setAttribute("aria-hidden", String(!isBusy));
}

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function setStatusChip(text, state) {
  statusChip.textContent = text;
  statusChip.className = `status-chip ${state}`;
}

function stripPdfExtension(filename) {
  return filename.replace(/\.pdf$/i, "");
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function countWords(text) {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

function setMarkdownView(view) {
  currentView = view;
  const isPreview = view === "preview";
  markdownOutput.classList.toggle("hidden", isPreview);
  renderedMarkdown.classList.toggle("hidden", !isPreview);
  rawViewButton.classList.toggle("active", !isPreview);
  previewViewButton.classList.toggle("active", isPreview);
  if (isPreview) {
    typesetMath();
  }
}

function refreshRenderedMarkdown() {
  renderedMarkdown.innerHTML = renderMarkdown(markdownOutput.value);
  typesetMath();
}

function typesetMath() {
  if (!window.MathJax?.typesetPromise) return;
  window.MathJax.typesetPromise([renderedMarkdown]).catch(() => {});
}

function renderMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let paragraph = [];
  let listItems = [];
  let codeLines = [];
  let inCode = false;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${formatInline(paragraph.join(" "))}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    html.push(`<ul>${listItems.map((item) => `<li>${formatInline(item)}</li>`).join("")}</ul>`);
    listItems = [];
  };

  const flushCode = () => {
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    codeLines = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      if (inCode) {
        flushCode();
        inCode = false;
      } else {
        flushParagraph();
        flushList();
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    if (trimmed.startsWith("<table")) {
      flushParagraph();
      flushList();
      const table = collectHtmlTable(lines, index);
      html.push(sanitizeTableHtml(table.html));
      index = table.nextIndex - 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      flushParagraph();
      flushList();
      const table = collectTable(lines, index);
      html.push(renderTable(table.rows));
      index = table.nextIndex - 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${formatInline(heading[2])}</h${level}>`);
      continue;
    }

    const list = trimmed.match(/^[-*]\s+(.+)$/);
    if (list) {
      flushParagraph();
      listItems.push(list[1]);
      continue;
    }

    paragraph.push(trimmed);
  }

  if (inCode) flushCode();
  flushParagraph();
  flushList();

  return html.join("");
}

function isTableStart(lines, index) {
  const current = lines[index]?.trim() || "";
  const next = lines[index + 1]?.trim() || "";
  return current.includes("|") && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(next);
}

function collectTable(lines, startIndex) {
  const rows = [];
  let index = startIndex;
  while (index < lines.length && lines[index].trim().includes("|")) {
    if (index !== startIndex + 1) {
      rows.push(splitTableRow(lines[index]));
    }
    index += 1;
  }
  return { rows, nextIndex: index };
}

function splitTableRow(line) {
  const text = trimOuterTablePipes(line.trim());
  const cells = [];
  let cell = "";
  let inMath = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (char === "$" && !isEscapedAt(text, index)) {
      inMath = !inMath;
      cell += char;
      continue;
    }

    if (char === "|" && !inMath && !isEscapedAt(text, index)) {
      cells.push(cell.trim());
      cell = "";
      continue;
    }

    cell += char;
  }

  cells.push(cell.trim());
  return cells;
}

function trimOuterTablePipes(line) {
  let text = line;
  if (text.startsWith("|")) {
    text = text.slice(1);
  }
  if (text.endsWith("|") && !isEscapedAt(text, text.length - 1)) {
    text = text.slice(0, -1);
  }
  return text;
}

function isEscapedAt(text, index) {
  let slashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) {
    slashCount += 1;
  }
  return slashCount % 2 === 1;
}

function renderTable(rows) {
  if (!rows.length) return "";

  if (!shouldRenderHeader(rows)) {
    const rowsHtml = rows
      .map((row) => `<tr>${row.map((cell) => `<td>${formatInline(cell)}</td>`).join("")}</tr>`)
      .join("");
    return `<div class="table-wrap"><table><tbody>${rowsHtml}</tbody></table></div>`;
  }

  const [header, ...body] = rows;
  const headerHtml = header.map((cell) => `<th>${formatInline(cell)}</th>`).join("");
  const bodyHtml = body
    .map((row) => `<tr>${row.map((cell) => `<td>${formatInline(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`;
}

function shouldRenderHeader(rows) {
  if (rows.length < 2) return false;
  const firstRow = rows[0];
  if (firstRow.some((cell) => !cell.trim())) return false;
  if (firstRow.some((cell) => cell.includes("$") || /\\(?:int|frac|sqrt|sum|prod|lim)\b/.test(cell))) return false;
  if (firstRow.every((cell) => /^[\d\s.,<>+\-*/=()[\]{}]+$/.test(cell))) return false;
  return true;
}

function collectHtmlTable(lines, startIndex) {
  const chunks = [];
  let index = startIndex;
  while (index < lines.length) {
    chunks.push(lines[index]);
    if (lines[index].includes("</table>")) {
      index += 1;
      break;
    }
    index += 1;
  }
  return { html: chunks.join("\n"), nextIndex: index };
}

function sanitizeTableHtml(tableHtml) {
  const template = document.createElement("template");
  template.innerHTML = tableHtml.trim();
  const table = template.content.querySelector("table");
  if (!table) {
    return `<pre><code>${escapeHtml(tableHtml)}</code></pre>`;
  }
  return `<div class="table-wrap">${sanitizeTableElement(table)}</div>`;
}

function sanitizeTableElement(table) {
  const pieces = ["<table>"];
  for (const child of table.childNodes) {
    pieces.push(sanitizeTableChild(child));
  }
  pieces.push("</table>");
  return pieces.join("");
}

function sanitizeTableChild(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent || "");
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const tag = node.tagName.toLowerCase();
  if (!["thead", "tbody", "tfoot", "tr", "th", "td", "caption", "br"].includes(tag)) {
    return Array.from(node.childNodes).map(sanitizeTableChild).join("");
  }

  if (tag === "br") {
    return "<br>";
  }

  const attrs = [];
  if (tag === "td" || tag === "th") {
    const rowspan = safeSpan(node.getAttribute("rowspan"));
    const colspan = safeSpan(node.getAttribute("colspan"));
    if (rowspan) attrs.push(`rowspan="${rowspan}"`);
    if (colspan) attrs.push(`colspan="${colspan}"`);
  }

  const attrText = attrs.length ? ` ${attrs.join(" ")}` : "";
  const content = Array.from(node.childNodes).map(sanitizeTableChild).join("");
  return `<${tag}${attrText}>${content}</${tag}>`;
}

function safeSpan(value) {
  if (!value || !/^\d+$/.test(value)) return "";
  return String(Math.min(99, Math.max(1, Number(value))));
}

function formatInline(text) {
  return escapeHtml(normalizeInlineLatex(text))
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<span class="image-token">Image: $1</span>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function normalizeInlineLatex(text) {
  return text
    .replace(/\\(arctg|arcctg|arcsen|tg|ctg|sen)(?=[A-Za-z0-9\\{(]|[\s^_]|$)/g, "\\operatorname{$1}")
    .replace(/\\mod\s+(?=(?:\\left\s*)?\()/g, "\\operatorname{mod}")
    .replace(/\\mod\s+(?=\\frac|[A-Za-z0-9])/g, "\\operatorname{mod} ")
    .replace(/\\ln\\left\\\|([\s\S]*?)\\right\\\|/g, "\\ln\\left|$1\\right|")
    .replace(/\\ln\\\|([^$\n]*?)\\\|/g, "\\ln\\left|$1\\right|");
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
