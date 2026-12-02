"""The parts of the pliegos kept as plain text: the clause that states the contract's object and the
opening of the document. Kept for experiments; nothing in the index or the graph reads them."""
import re

OPENING_CHARS = 8000
OBJECT_CHARS = 3000

_HEAD = re.compile(
    r"(?im)^[ \t]*(?:(?:cl[aá]usula|art[ií]culo|apartado)?[ \t]*(?:[IVX]{1,4}|[A-Z]|\d{1,2}(?:[.\-]\d{1,2})*|primer[ao])?"
    r"[ \t]*[ªº.\-–):]*[ \t]*)(?:definici[oó]n del |descripci[oó]n del )?objeto\b(?![ \t]+social)[^\n]{0,60}$")
_NEXT = re.compile(r"(?m)^[ \t]*(?:(?:CL[AÁ]USULA|ART[IÍ]CULO|Cl[aá]usula|Art[ií]culo)[ \t]+\w+|"
                   r"(?:\d{1,2}|[IVX]{1,4}|[A-Z])[ \t]*[.\-–)ªº]{1,3}[ \t]*[A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚa-z ]{5,})")
_INLINE = re.compile(r"(?i)(?:(?:tiene|tendr[aá]) (?:por|como) objeto|constituye el objeto|"
                     r"(?:es|ser[aá]) (?:el )?objeto (?:del|de este|de la)|el objeto (?:del|de este|de la|de) [^.\n]{0,80}?(?:es|consiste|son)\b)")
_TOC_RUN = re.compile(r"(?:^|\s)\d{1,2}(?:\.\d{1,2})*[.\-)]{0,2}\s+[A-ZÁÉÍÓÚ][a-záéíóúA-ZÁÉÍÓÚ]{3,}")
_TOC = re.compile(r"\.{4,}\s*\d|(?:\. ){4,}|_{4,}|\s\d{1,3}\s*$")


def objeto(text: str) -> str | None:
    """The clause under an "objeto" heading, else the passage that says what the object is."""
    best = ""
    for m in _HEAD.finditer(text):
        body = text[m.end():m.end() + OBJECT_CHARS + 800]
        if _TOC.search(m.group()) or _TOC.search(body.lstrip("\n").split("\n", 1)[0]):
            continue                        # a line of the table of contents
        if len(_TOC_RUN.findall(body[:350])) >= 3:
            continue                        # the same, without leaders
        n = _NEXT.search(body, 40)
        body = (body[:n.start()] if n else body).strip()
        if len(body) >= 80 and len(body) > len(best):
            best = body
        if len(best) > 300:
            break
    if not best:
        m = _INLINE.search(text)
        if m:
            start = max(text.rfind("\n\n", 0, m.start()), text.rfind(". ", 0, m.start()), m.start() - 300, 0)
            best = re.split(r"\n\s*\n", text[start:m.start() + 1500].strip(" .\n"))[0]
    return best[:OBJECT_CHARS].strip() or None


def opening(pages: list[str]) -> str | None:
    """The first OPENING_CHARS, without the pages that are a table of contents."""
    body = [p for p in pages if p and sum(bool(_TOC.search(l)) for l in p.split("\n")) < max(5, 0.4 * p.count("\n"))]
    return "\n\n".join(body)[:OPENING_CHARS].strip() or None
