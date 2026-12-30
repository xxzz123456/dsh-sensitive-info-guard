#!/usr/bin/env python3
"""Offline text extraction probe for common user-supplied document types.

Supported: .txt .md .csv .docx .xlsx .xlsm .pptx .pdf
No network access. No files are modified; optional --out writes JSON to a file.

Usage:
    python extract_documents.py fixtures/sample.docx fixtures/sample.pdf
    python extract_documents.py --out results/documents.json fixtures/*

The JSON result records warnings and whether images/blank pages mean the scan is
incomplete. A caller implementing privacy screening must fail closed when
scanComplete is false or when this process returns a non-zero exit code.
"""
from __future__ import annotations

import argparse
import codecs
import csv
import io
import json
import re
import sys
import time
import zipfile
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree as ET

MAX_ZIP_PART_BYTES = 64 * 1024 * 1024
MAX_TOTAL_XML_BYTES = 128 * 1024 * 1024
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
MEDIA_OCR_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".tif", ".tiff"}


class ExtractionError(Exception):
    pass


def save_media(archive: zipfile.ZipFile, names: list[str], media_dir: str | None) -> list[dict]:
    """Write embedded images for OCR in the caller's private temporary directory."""
    if not media_dir:
        return []
    out_dir = Path(media_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = []
    for index, name in enumerate(names):
        try:
            data = read_zip_part(archive, name)
        except Exception as exc:
            saved.append({"name": name, "error": f"{type(exc).__name__}: {exc}", "ocrCapable": False})
            continue
        ext = Path(name).suffix.lower()
        safe = f"{index:03d}-" + re.sub(r"[^A-Za-z0-9._-]", "_", Path(name).name)
        target = out_dir / safe
        target.write_bytes(data)
        saved.append({
            "name": name,
            "path": str(target),
            "ext": ext,
            "bytes": len(data),
            "ocrCapable": ext in MEDIA_OCR_EXTS,
        })
    return saved


def drawing_text(archive: zipfile.ZipFile, part: str) -> list[str]:
    root = ET.fromstring(read_zip_part(archive, part))
    lines = []
    for node in root.iter():
        if node.tag == A + "t" and node.text and node.text.strip():
            lines.append(node.text.strip())
    return lines


def decode_text_bytes(data: bytes) -> tuple[str, str]:
    """Decode plain text with BOM awareness and Chinese Windows fallbacks."""
    if data.startswith(codecs.BOM_UTF8):
        return data.decode("utf-8-sig"), "utf-8-sig"
    if data.startswith(codecs.BOM_UTF16_LE) or data.startswith(codecs.BOM_UTF16_BE):
        return data.decode("utf-16"), "utf-16"
    for encoding in ("utf-8", "gb18030"):
        try:
            return data.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    raise ExtractionError("Cannot decode text as UTF-8 or GB18030.")


def extract_text_file(path: Path, media_dir: str | None = None) -> dict:
    data = path.read_bytes()
    text, encoding = decode_text_bytes(data)
    suffix = path.suffix.lower()
    meta = {"encoding": encoding}
    method = f"direct read ({encoding})"
    if suffix == ".csv":
        rows = list(csv.reader(io.StringIO(text, newline="")))
        meta["rows"] = len(rows)
        # Tabs/newlines keep cell boundaries while preserving every character.
        text = "\n".join("\t".join(cell for cell in row) for row in rows)
        method += " + csv.reader"
    return {"text": text, "units": [{"where": None, "text": text}], "method": method, "meta": meta, "warnings": []}


def open_office_zip(path: Path) -> tuple[zipfile.ZipFile, list[str], list[str]]:
    try:
        archive = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError) as exc:
        raise ExtractionError(f"Not a readable Office zip package: {exc}") from exc
    infos = archive.infolist()
    total = sum(info.file_size for info in infos)
    if total > MAX_TOTAL_XML_BYTES:
        archive.close()
        raise ExtractionError(
            f"Uncompressed package size {total} exceeds safety limit {MAX_TOTAL_XML_BYTES}."
        )
    names = [info.filename for info in infos]
    media = [
        name for name in names
        if name.startswith(("word/media/", "xl/media/", "ppt/media/"))
        and not name.endswith("/")
    ]
    return archive, names, media


def read_zip_part(archive: zipfile.ZipFile, name: str) -> bytes:
    info = archive.getinfo(name)
    if info.file_size > MAX_ZIP_PART_BYTES:
        raise ExtractionError(
            f"Package part {name} is too large ({info.file_size} bytes)."
        )
    return archive.read(name)


def extract_docx(path: Path, media_dir: str | None = None) -> dict:
    """Read every WordprocessingML text run, including headers/footers/notes.

    Direct XML traversal also catches text boxes that python-docx's
    document.paragraphs API does not expose. Document order across parts is:
    body, headers, footers, footnotes, endnotes, comments.
    """
    archive, names, media = open_office_zip(path)
    try:
        if "word/document.xml" not in names:
            raise ExtractionError("DOCX package has no word/document.xml.")
        parts = ["word/document.xml"]
        for pattern in (
            r"word/header\d*\.xml", r"word/footer\d*\.xml", r"word/footnotes\.xml",
            r"word/endnotes\.xml", r"word/comments\.xml",
        ):
            parts.extend(sorted(name for name in names if re.fullmatch(pattern, name)))
        # Preserve the primary body first, then supporting parts.
        parts = list(dict.fromkeys(parts))
        all_lines: list[str] = []
        units: list[dict] = []
        part_labels = {
            "word/document.xml": "正文",
        }
        for part in parts:
            root = ET.fromstring(read_zip_part(archive, part))
            label = part_labels.get(part)
            if label is None:
                if "header" in part:
                    label = "页眉"
                elif "footer" in part:
                    label = "页脚"
                elif "footnotes" in part:
                    label = "脚注"
                elif "endnotes" in part:
                    label = "尾注"
                elif "comments" in part:
                    label = "批注"
                else:
                    label = Path(part).name
            paragraph_no = 0
            for paragraph in root.iter(W + "p"):
                chars: list[str] = []
                for node in paragraph.iter():
                    if node.tag in (W + "t", W + "delText"):
                        chars.append(node.text or "")
                    elif node.tag == W + "tab":
                        chars.append("\t")
                    elif node.tag in (W + "br", W + "cr"):
                        chars.append("\n")
                line = "".join(chars)
                if line.strip():
                    paragraph_no += 1
                    all_lines.append(line)
                    units.append({"where": f"{label} 第{paragraph_no}段", "text": line})
        # Charts and SmartArt in DrawingML parts: read their visible text too.
        extra_parts = []
        for name in names:
            if re.fullmatch(r"word/(?:charts|diagrams)/[^/]+\.xml", name):
                extra_parts.append(name)
        for part in sorted(extra_parts):
            lines = drawing_text(archive, part)
            if lines:
                units.append({"where": f"图表 {Path(part).name}", "text": "\n".join(lines)})
        unresolved = sorted(name for name in names if name.startswith("word/embeddings/"))
        saved_media = save_media(archive, media, media_dir)
        warnings = []
        if media:
            warnings.append(
                f"{len(media)} embedded media file(s) require OCR; "
                "the caller must OCR them for a complete scan."
            )
        return {
            "text": "\n".join(all_lines),
            "units": units,
            "method": "zip+xml WordprocessingML w:t traversal",
            "meta": {"parts": parts, "mediaFiles": media, "media": saved_media, "unresolved": unresolved},
            "warnings": warnings,
        }
    finally:
        archive.close()


def column_letter(index: int) -> str:
    letters = ""
    while index > 0:
        index, remainder = divmod(index - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def extract_xlsx(path: Path, media_dir: str | None = None) -> dict:
    from openpyxl import load_workbook

    archive, names, media = open_office_zip(path)
    saved_media = save_media(archive, media, media_dir)
    unresolved = sorted(
        name for name in names
        if name.startswith("xl/embeddings/") or name.startswith("xl/activeX/")
    )
    archive.close()
    try:
        workbook = load_workbook(
            filename=str(path), read_only=True, data_only=False, keep_links=False
        )
    except Exception as exc:
        raise ExtractionError(f"openpyxl could not open workbook: {exc}") from exc
    lines: list[str] = []
    units: list[dict] = []
    sheets = []
    has_formula = False
    try:
        for sheet in workbook.worksheets:
            hidden = sheet.sheet_state != "visible"
            lines.append(f"[工作表] {sheet.title}" + (" [hidden]" if hidden else ""))
            sheets.append({"name": sheet.title, "state": sheet.sheet_state})
            row_count = 0
            for row_index, row in enumerate(sheet.iter_rows(values_only=True), start=1):
                cells = ["" if value is None else str(value) for value in row]
                if any(cell.startswith("=") for cell in cells):
                    has_formula = True
                if any(cell.strip() for cell in cells):
                    row_text = "\t".join(cells).rstrip()
                    lines.append(row_text)
                    for col_index, cell_text in enumerate(cells, start=1):
                        if cell_text.strip():
                            units.append({
                                "where": f"工作表 {sheet.title}!{column_letter(col_index)}{row_index}",
                                "text": cell_text.strip(),
                                "structured": True,
                            })
                    row_count += 1
            sheets[-1]["nonEmptyRows"] = row_count
    finally:
        workbook.close()
    # Also read cached computed values for workbooks that contain formulas.
    if has_formula:
        try:
            cached = load_workbook(filename=str(path), read_only=True, data_only=True, keep_links=False)
            try:
                for sheet in cached.worksheets:
                    for row_index, row in enumerate(sheet.iter_rows(values_only=True), start=1):
                        cells = ["" if value is None else str(value) for value in row]
                        if any(cell.strip() for cell in cells):
                            for col_index, cell_text in enumerate(cells, start=1):
                                if cell_text.strip():
                                    units.append({
                                        "where": f"工作表 {sheet.title}!{column_letter(col_index)}{row_index}（缓存计算值）",
                                        "text": cell_text.strip(),
                                        "structured": True,
                                    })
            finally:
                cached.close()
        except Exception:
            pass
    warnings = []
    if media:
        warnings.append(
            f"{len(media)} embedded media file(s) / drawing(s) require OCR."
        )
    if has_formula:
        warnings.append("Formula cells are scanned as formulas, and cached computed values are scanned when present.")
    return {
        "text": "\n".join(lines),
        "units": units,
        "method": "openpyxl (read_only, data_only=False, keep_links=False)",
        "meta": {"sheets": sheets, "mediaFiles": media, "media": saved_media, "unresolved": unresolved, "hasFormula": has_formula},
        "warnings": warnings,
    }


def extract_pptx(path: Path, media_dir: str | None = None) -> dict:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    archive, names, media = open_office_zip(path)
    saved_media = save_media(archive, media, media_dir)
    unresolved = sorted(
        name for name in names
        if name.startswith("ppt/embeddings/") or name.startswith("ppt/activeX/")
    )
    chart_units: list[dict] = []
    for name in names:
        if re.fullmatch(r"ppt/(?:charts|diagrams)/[^/]+\.xml", name):
            chart_lines = drawing_text(archive, name)
            if chart_lines:
                chart_units.append({"where": f"图表 {Path(name).name}", "text": "\n".join(chart_lines)})
    archive.close()
    try:
        presentation = Presentation(str(path))
    except Exception as exc:
        raise ExtractionError(f"python-pptx could not open presentation: {exc}") from exc

    def shape_texts(shape):
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            for child in shape.shapes:
                yield from shape_texts(child)
            return
        if getattr(shape, "has_text_frame", False):
            text = shape.text_frame.text
            if text.strip():
                yield text
        if getattr(shape, "has_table", False):
            rows = []
            for row in shape.table.rows:
                rows.append("\t".join(cell.text for cell in row.cells))
            if any(row.strip() for row in rows):
                yield "\n".join(rows)
        # Charts and SmartArt are not covered by python-pptx's text APIs.

    lines: list[str] = []
    units: list[dict] = []
    slides_meta = []
    for index, slide in enumerate(presentation.slides, start=1):
        before = len(lines)
        for shape in slide.shapes:
            for text in shape_texts(shape):
                if text.strip():
                    lines.append(text)
                    units.append({"where": f"幻灯片 {index}", "text": text})
        notes_lines = []
        if getattr(slide, "has_notes_slide", False):
            notes_frame = slide.notes_slide.notes_text_frame
            if notes_frame is not None and notes_frame.text.strip():
                notes_lines = [notes_frame.text]
                lines.extend(notes_lines)
                units.append({"where": f"幻灯片 {index} 备注", "text": notes_frame.text})
        slides_meta.append({
            "slide": index,
            "extractedBlocks": len(lines) - before,
            "hasNotesText": bool(notes_lines),
        })
    units.extend(chart_units)
    warnings = []
    if media:
        warnings.append(
            f"{len(media)} embedded media file(s) require OCR; "
            "pictures may contain text not present above."
        )
    warnings.append("Chart and SmartArt text is read from their XML parts where available.")
    return {
        "text": "\n".join(lines),
        "units": units,
        "method": "python-pptx shapes/tables/notes",
        "meta": {"slides": slides_meta, "mediaFiles": media, "media": saved_media, "unresolved": unresolved},
        "warnings": warnings,
    }


def extract_pdf(path: Path, media_dir: str | None = None) -> dict:
    from pypdf import PdfReader

    try:
        reader = PdfReader(str(path), strict=False)
    except Exception as exc:
        raise ExtractionError(f"pypdf could not open PDF: {exc}") from exc
    if reader.is_encrypted:
        # An empty user password is common for "protected" PDFs; this is local
        # decryption only. A real password must never be guessed or fetched.
        try:
            opened = reader.decrypt("")
        except Exception as exc:
            raise ExtractionError(f"Encrypted PDF could not be opened: {exc}") from exc
        if not opened:
            raise ExtractionError("Encrypted PDF requires a password; refusing to scan.")

    pages = []
    units: list[dict] = []
    warnings = []
    text_pages = []
    needs_ocr_pages = []
    try:
        page_count = len(reader.pages)
    except Exception as exc:
        raise ExtractionError(f"Could not enumerate PDF pages: {exc}") from exc
    for index in range(page_count):
        page_number = index + 1
        try:
            page = reader.pages[index]
            text = page.extract_text() or ""
        except Exception as exc:
            raise ExtractionError(f"PDF page {page_number} text extraction failed: {exc}") from exc
        try:
            image_count = len(page.images)
        except Exception as exc:
            image_count = None
            warnings.append(f"Page {page_number}: image inspection failed ({exc}).")
        pages.append({"page": page_number, "chars": len(text), "images": image_count})
        text_pages.append(text)
        if text.strip():
            units.append({"where": f"第{page_number}页", "text": text})
        if not text.strip() and image_count != 0:
            needs_ocr_pages.append(page_number)
            warnings.append(
                f"Page {page_number}: no text layer"
                + (f", {image_count} image(s)" if image_count else "")
                + "; rasterization + OCR is required."
            )
        elif image_count:
            warnings.append(
                f"Page {page_number}: includes {image_count} image(s) whose contents "
                "are not covered by the text layer."
            )
    if not pages:
        raise ExtractionError("PDF has zero pages.")
    attachments = []
    try:
        attachments = sorted(str(key) for key in reader.attachments.keys())
    except Exception:
        attachments = []
    any_images = any(page.get("images") for page in pages)
    return {
        "text": "\n".join(text_pages),
        "units": units,
        "method": "pypdf page.extract_text()",
        "meta": {
            "pageCount": page_count,
            "pages": pages,
            "needsOcrPages": needs_ocr_pages,
            "anyImages": any_images,
            "attachments": attachments,
        },
        "warnings": warnings,
    }


EXTRACTORS = {
    ".txt": extract_text_file,
    ".md": extract_text_file,
    ".csv": extract_text_file,
    ".docx": extract_docx,
    ".xlsx": extract_xlsx,
    ".xlsm": extract_xlsx,
    ".pptx": extract_pptx,
    ".pdf": extract_pdf,
}


def extract(path_like: str | Path, media_dir: str | None = None) -> dict:
    started = time.perf_counter()
    path = Path(path_like).expanduser().resolve()
    suffix = path.suffix.lower()
    base = {
        "path": str(path),
        "fileName": path.name,
        "type": suffix,
    }
    if not path.is_file():
        return {**base, "ok": False, "error": "File does not exist or is not a regular file."}
    extractor = EXTRACTORS.get(suffix)
    if extractor is None:
        return {
            **base, "ok": False,
            "error": f"Unsupported document type '{suffix or '(none)'}'.",
        }
    try:
        try:
            result = extractor(path, media_dir)
        except TypeError:
            result = extractor(path)
    except Exception as exc:
        return {
            **base, "ok": False, "error": f"{type(exc).__name__}: {exc}",
            "elapsedMs": round((time.perf_counter() - started) * 1000, 2),
        }
    meta = result.get("meta", {})
    media = meta.get("mediaFiles") or []
    unresolved = meta.get("unresolved") or []
    unresolved_media = [item for item in (meta.get("media") or []) if item.get("ocrCapable") is False]
    if suffix == ".pdf":
        needs_ocr = bool(meta.get("needsOcrPages")) or bool(meta.get("anyImages"))
        scan_complete = not needs_ocr and not meta.get("attachments") and not any(
            page.get("images") is None for page in meta.get("pages", [])
        )
        needs_pdf_ocr = needs_ocr
        needs_media_ocr = False
    else:
        needs_ocr = bool(media)
        needs_pdf_ocr = False
        needs_media_ocr = bool(media)
        scan_complete = not needs_ocr and not unresolved
    media_items = meta.get("media") or []
    return {
        **base,
        "ok": True,
        "method": result["method"],
        "text": result["text"],
        "units": result.get("units") or [{"where": None, "text": result["text"]}],
        "charCount": len(result["text"]),
        "elapsedMs": round((time.perf_counter() - started) * 1000, 2),
        "warnings": result.get("warnings", []),
        "meta": meta,
        "media": media_items,
        "needsPdfOcr": needs_pdf_ocr,
        "needsMediaOcr": needs_media_ocr,
        "unresolved": unresolved + [
            f"PDF embedded attachment: {name}" for name in (meta.get("attachments") or [])
        ],
        "unresolvedMedia": unresolved_media,
        # False means "text was extracted, but some content still cannot be
        # screened by text extraction alone" (pictures, chart/SmartArt, blank
        # PDF pages). A privacy gate should fail closed or OCR those parts.
        "scanComplete": scan_complete,
        "needsOcr": needs_ocr,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", help="Files to extract (local paths only)")
    parser.add_argument("--out", type=Path, help="Write result JSON to this UTF-8 file")
    parser.add_argument("--media-dir", type=Path, help="Write embedded images here for local OCR")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    results = [extract(item, str(args.media_dir) if args.media_dir else None) for item in args.paths]
    report = {
        "ok": all(item.get("ok") for item in results),
        "python": sys.executable,
        "results": results,
    }
    encoded = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(encoded, encoding="utf-8")
    else:
        sys.stdout.write(encoded)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
