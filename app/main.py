from __future__ import annotations

import asyncio
import os
import re
import shutil
import tempfile
import uuid
from dataclasses import dataclass
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import fitz
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles


BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
JOBS_DIR = Path(os.getenv("GLMOCR_JOBS_DIR", tempfile.gettempdir())) / "glmocr-web-jobs"
OCR_CONFIG = Path(os.getenv("GLMOCR_CONFIG", BASE_DIR / "config" / "glmocr-ollama.yaml"))
RENDER_ZOOM = float(os.getenv("GLMOCR_RENDER_ZOOM", "2.0"))


@dataclass
class PageResult:
    number: int
    image_path: Path
    markdown: str


app = FastAPI(title="GLM-OCR PDF to Markdown")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.on_event("startup")
def ensure_job_dir() -> None:
    JOBS_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/", response_class=HTMLResponse)
def index() -> str:
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


@app.post("/api/convert")
async def convert_pdf(file: UploadFile = File(...)) -> JSONResponse:
    if file.content_type not in {"application/pdf", "application/octet-stream"}:
        raise HTTPException(status_code=400, detail="Carica un file PDF.")
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Il file deve avere estensione .pdf.")

    job_id = uuid.uuid4().hex
    job_dir = JOBS_DIR / job_id
    pages_dir = job_dir / "pages"
    pages_dir.mkdir(parents=True)

    pdf_path = job_dir / "source.pdf"
    with pdf_path.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    try:
        page_images = await asyncio.to_thread(render_pdf_pages, pdf_path, pages_dir)
        ocr_result = await asyncio.to_thread(run_glmocr, pdf_path)
        markdown = normalize_simple_html_tables(extract_markdown(ocr_result))
        markdown = prepend_detected_pdf_title(pdf_path, markdown)
        page_results = build_page_results(page_images, ocr_result)

        markdown_path = job_dir / "result.md"
        markdown_path.write_text(build_markdown(file.filename, markdown), encoding="utf-8")

        return JSONResponse(
            {
                "job_id": job_id,
                "filename": file.filename,
                "page_count": len(page_results),
                "markdown": markdown,
                "download_url": f"/api/jobs/{job_id}/download",
                "pages": [
                    {
                        "number": item.number,
                        "image_url": f"/api/jobs/{job_id}/pages/{item.number}",
                        "markdown": item.markdown,
                    }
                    for item in page_results
                ],
            }
        )
    except Exception as exc:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/jobs/{job_id}/pages/{page_number}")
def page_image(job_id: str, page_number: int) -> FileResponse:
    image_path = safe_job_dir(job_id) / "pages" / f"page-{page_number:04d}.png"
    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Pagina non trovata.")
    return FileResponse(image_path, media_type="image/png")


@app.get("/api/jobs/{job_id}/download")
def download_markdown(job_id: str) -> FileResponse:
    markdown_path = safe_job_dir(job_id) / "result.md"
    if not markdown_path.exists():
        raise HTTPException(status_code=404, detail="Markdown non trovato.")
    return FileResponse(
        markdown_path,
        media_type="text/markdown; charset=utf-8",
        filename="glm-ocr-result.md",
    )


def safe_job_dir(job_id: str) -> Path:
    if not job_id.isalnum():
        raise HTTPException(status_code=404, detail="Job non trovato.")
    job_dir = JOBS_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job non trovato.")
    return job_dir


def render_pdf_pages(pdf_path: Path, output_dir: Path) -> list[Path]:
    page_paths: list[Path] = []
    with fitz.open(pdf_path) as document:
        if document.page_count == 0:
            raise ValueError("Il PDF non contiene pagine.")

        matrix = fitz.Matrix(RENDER_ZOOM, RENDER_ZOOM)
        for index, page in enumerate(document, start=1):
            pixmap = page.get_pixmap(matrix=matrix, alpha=False)
            page_path = output_dir / f"page-{index:04d}.png"
            pixmap.save(page_path)
            page_paths.append(page_path)

    return page_paths


def run_glmocr(pdf_path: Path) -> Any:
    try:
        from glmocr import parse
    except ImportError as exc:
        raise RuntimeError(
            "Il pacchetto glmocr non e' installato nell'ambiente Python attivo."
        ) from exc

    if not OCR_CONFIG.exists():
        raise RuntimeError(f"Config GLM-OCR non trovata: {OCR_CONFIG}")

    return parse(
        str(pdf_path),
        config_path=str(OCR_CONFIG),
        save_layout_visualization=False,
    )


def extract_markdown(result: Any) -> str:
    if isinstance(result, str):
        return result.strip()

    for attr in ("markdown_result", "markdown", "md", "text", "content"):
        value = getattr(result, attr, None)
        if isinstance(value, str):
            return value.strip()

    if isinstance(result, dict):
        for key in ("markdown", "md", "text", "content"):
            value = result.get(key)
            if isinstance(value, str):
                return value.strip()

    if hasattr(result, "to_markdown"):
        value = result.to_markdown()
        if isinstance(value, str):
            return value.strip()

    return str(result).strip()


def build_page_results(page_images: list[Path], result: Any) -> list[PageResult]:
    page_markdowns = page_markdown_from_json(getattr(result, "json_result", None))
    return [
        PageResult(
            number=index,
            image_path=image_path,
            markdown=page_markdowns[index - 1] if index <= len(page_markdowns) else "",
        )
        for index, image_path in enumerate(page_images, start=1)
    ]


def page_markdown_from_json(json_result: Any) -> list[str]:
    if not isinstance(json_result, list):
        return []

    page_markdowns: list[str] = []
    for page in json_result:
        if not isinstance(page, list):
            page_markdowns.append("")
            continue

        chunks = []
        for region in page:
            if not isinstance(region, dict):
                continue
            content = region.get("content")
            if isinstance(content, str) and content.strip():
                chunks.append(normalize_simple_html_tables(content.strip()))
            elif region.get("image_path"):
                chunks.append(f"![Image]({region['image_path']})")
        page_markdowns.append("\n\n".join(chunks))

    return page_markdowns


def build_markdown(filename: str, markdown: str) -> str:
    chunks = [f"# {Path(filename).stem}", ""]
    if markdown.strip():
        chunks.append(markdown.strip())
    return "\n".join(chunks).strip() + "\n"


def prepend_detected_pdf_title(pdf_path: Path, markdown: str) -> str:
    title = detect_pdf_title(pdf_path)
    if not title:
        return markdown

    normalized_title = normalize_title_for_compare(title)
    normalized_markdown = normalize_title_for_compare(markdown[:1000])
    if normalized_title in normalized_markdown:
        return markdown

    return f"## {title}\n\n{markdown.strip()}".strip()


def detect_pdf_title(pdf_path: Path) -> str | None:
    try:
        with fitz.open(pdf_path) as document:
            if document.page_count == 0:
                return None
            lines = [line.strip() for line in document[0].get_text().splitlines()]
    except Exception:
        return None

    for line in lines[:12]:
        if is_probable_document_title(line):
            return line
    return None


def is_probable_document_title(line: str) -> bool:
    if not 4 <= len(line) <= 90:
        return False
    if not re.search(r"[A-Za-zÀ-ÿ]", line):
        return False
    if re.search(r"[=∫√{}()[\]\\]", line):
        return False
    words = re.findall(r"[A-Za-zÀ-ÿ]+", line)
    if not words:
        return False
    uppercase_words = [word for word in words if word.upper() == word]
    return len(uppercase_words) / len(words) >= 0.6


def normalize_title_for_compare(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().casefold()


class HtmlTableToMarkdownParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.rows: list[list[str]] = []
        self.current_row: list[str] | None = None
        self.current_cell: list[str] | None = None
        self.is_complex = False
        self.table_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attrs_dict = {name.lower(): value for name, value in attrs}

        if tag == "table":
            self.table_depth += 1
            if self.table_depth > 1:
                self.is_complex = True
            return

        if tag == "tr":
            self.current_row = []
            return

        if tag in {"td", "th"}:
            if attrs_dict.get("rowspan") or attrs_dict.get("colspan"):
                self.is_complex = True
            self.current_cell = []
            return

        if tag == "br" and self.current_cell is not None:
            self.current_cell.append("<br>")

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "table":
            self.table_depth = max(0, self.table_depth - 1)
            return

        if tag in {"td", "th"} and self.current_cell is not None:
            if self.current_row is not None:
                cell = normalize_cell_text("".join(self.current_cell))
                self.current_row.append(cell)
            self.current_cell = None
            return

        if tag == "tr" and self.current_row is not None:
            if self.current_row:
                self.rows.append(self.current_row)
            self.current_row = None

    def handle_data(self, data: str) -> None:
        if self.current_cell is not None:
            self.current_cell.append(data)

    def handle_entityref(self, name: str) -> None:
        if self.current_cell is not None:
            self.current_cell.append(unescape(f"&{name};"))

    def handle_charref(self, name: str) -> None:
        if self.current_cell is not None:
            self.current_cell.append(unescape(f"&#{name};"))


def normalize_simple_html_tables(markdown: str) -> str:
    markdown = normalize_latex_formulas(markdown)
    markdown = re.sub(
        r"<table\b[\s\S]*?</table>",
        lambda match: html_table_to_markdown(match.group(0)),
        markdown,
        flags=re.IGNORECASE,
    )
    return normalize_inline_key_value_tables(markdown)


def normalize_latex_formulas(markdown: str) -> str:
    markdown = normalize_custom_latex_operators(markdown)
    markdown = re.sub(
        r"\\mod\s+(?=(?:\\left\s*)?\()",
        r"\\operatorname{mod}",
        markdown,
    )
    markdown = re.sub(
        r"\\mod\s+(?=\\frac|[A-Za-z0-9])",
        r"\\operatorname{mod} ",
        markdown,
    )
    markdown = re.sub(
        r"\\ln\\left\\\|([\s\S]*?)\\right\\\|",
        r"\\ln\\left|\1\\right|",
        markdown,
    )
    markdown = re.sub(
        r"\\ln\\\|([^$\n]*?)\\\|",
        r"\\ln\\left|\1\\right|",
        markdown,
    )
    return markdown


def normalize_custom_latex_operators(markdown: str) -> str:
    operator_names = "arctg|arcctg|arcsen|tg|ctg|sen"
    return re.sub(
        rf"\\({operator_names})(?=[A-Za-z0-9\\{{(]|[\s^_]|$)",
        lambda match: rf"\operatorname{{{match.group(1)}}}",
        markdown,
    )


def normalize_inline_key_value_tables(markdown: str) -> str:
    lines = markdown.splitlines()
    output: list[str] = []
    index = 0

    while index < len(lines):
        current = lines[index].strip()
        next_index = index + 1
        while next_index < len(lines) and not lines[next_index].strip():
            next_index += 1
        next_line = lines[next_index].strip() if next_index < len(lines) else ""
        table = key_value_lines_to_markdown(current, next_line)
        if table:
            output.extend(table)
            index = next_index + 1
            continue
        output.append(lines[index])
        index += 1

    return "\n".join(output)


def key_value_lines_to_markdown(first: str, second: str) -> list[str] | None:
    first_parts = first.split()
    second_parts = second.split()
    if len(first_parts) < 3 or len(first_parts) != len(second_parts):
        return None
    if not first_parts[0].isalpha() or not second_parts[0].isalpha():
        return None
    if not all(is_tableish_value(value) for value in first_parts[1:] + second_parts[1:]):
        return None

    rows = [
        markdown_table_row(first_parts),
        markdown_table_row(["---"] * len(first_parts)),
        markdown_table_row(second_parts),
    ]
    return rows


def is_tableish_value(value: str) -> bool:
    return bool(re.fullmatch(r"[<>]?\d+(?:[.,]\d+)?(?:-\d+(?:[.,]\d+)?)?", value))


def html_table_to_markdown(table_html: str) -> str:
    parser = HtmlTableToMarkdownParser()
    try:
        parser.feed(table_html)
        parser.close()
    except Exception:
        return table_html

    if parser.is_complex or len(parser.rows) < 2:
        return table_html

    column_count = len(parser.rows[0])
    if column_count == 0 or any(len(row) != column_count for row in parser.rows):
        return table_html

    header = markdown_table_row(parser.rows[0])
    separator = markdown_table_row(["---"] * column_count)
    body = [markdown_table_row(row) for row in parser.rows[1:]]
    return "\n".join([header, separator, *body])


def markdown_table_row(cells: list[str]) -> str:
    return "| " + " | ".join(escape_markdown_table_cell(cell) for cell in cells) + " |"


def normalize_cell_text(text: str) -> str:
    text = unescape(text)
    text = re.sub(r"\s*<br>\s*", "<br>", text)
    text = re.sub(r"[ \t\r\n]+", " ", text)
    return text.strip()


def escape_markdown_table_cell(text: str) -> str:
    return text.replace("|", r"\|")
