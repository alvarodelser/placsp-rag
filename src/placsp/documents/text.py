"""A published file as plain text and, for PDFs, its ruled tables as rows."""
import io
import logging
import re
import zipfile

from lxml import etree

MAX_TABLE_PAGES = 25
MAX_PAGE_OBJECTS = 15_000       # a drawing, not a table
logging.getLogger("pdfminer").setLevel(logging.ERROR)


def sniff(data: bytes) -> str:
    if data[:1024].lstrip().startswith(b"%PDF"):
        return "pdf"
    if data.startswith(b"PK\x03\x04"):
        try:
            return "docx" if "word/document.xml" in zipfile.ZipFile(io.BytesIO(data)).namelist() else "zip"
        except zipfile.BadZipFile:
            return "other"
    head = data[:600].lstrip().lower()
    return "html" if head.startswith((b"<!doctype html", b"<html")) else "other"


def tidy(s: str) -> str:
    s = s.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n").replace("￾", "-").replace("\xa0", " ")
    s = s.replace("​", "")
    return re.sub(r"\n\s*\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", s)).strip()


def pdf_pages(data: bytes, max_pages: int | None = None) -> tuple[list[str], int]:
    """(text of each page read, pages in the file)."""
    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(data)
    try:
        n = len(doc)
        out = []
        for i in range(min(n, max_pages or n)):
            page = doc[i]
            tp = page.get_textpage()
            out.append(tidy(tp.get_text_bounded()))
            tp.close()
            page.close()
        return out, n
    finally:
        doc.close()


def pdf_tables(data: bytes) -> list[list[list[str]]]:
    """Every ruled table, each a list of rows of cells."""
    import pdfplumber
    out = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages[:MAX_TABLE_PAGES]:
            if len(page.lines) + len(page.rects) + len(page.curves) > MAX_PAGE_OBJECTS:
                continue
            for t in page.extract_tables():
                rows = [[tidy(c or "") for c in r] for r in t]
                if len(rows) > 1 and max(len(r) for r in rows) > 1:
                    out.append(rows)
            page.close()
    return out


def docx_text(data: bytes) -> str:
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml"),
                            parser=etree.XMLParser(resolve_entities=False, huge_tree=False))
    return tidy("\n".join("".join(t.text or "" for t in p.iter(w + "t")) for p in root.iter(w + "p")))
