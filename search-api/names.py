"""Spelling correction for company and contracting-authority search terms.

Weaviate's BM25 only matches exact words, so «acsiona» finds nothing. The organisation names
live in Neo4j with a Lucene full-text index (graph_api.FULLTEXT), and Lucene does fuzzy matching
(`word~2`: up to two edits, Levenshtein). A term is corrected in two steps:

1. ask the index for the names closest to the term, fuzzily;
2. replace each word of the term that appears in none of those names by the closest word of
   those names, when it is within a few edits (max_edits).

The corrected text then goes to BM25 as before, and the API reports the correction so the UI can
say «buscando "acciona" (corregido de "acsiona")». Without Neo4j the term is used as typed.
"""
import re
import unicodedata
from functools import lru_cache

_WORD = re.compile(r"[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñÇç]+")
POOL = 30  # names asked of the index per term


def fold(s: str) -> str:
    """Lowercase, without accents."""
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def max_edits(word: str) -> int:
    """How many typos a word may carry and still be corrected: none in short words (too many
    near neighbours), one up to six letters, two beyond."""
    n = len(word)
    return 0 if n < 4 else 1 if n <= 6 else 2


def words(text: str) -> list[str]:
    return _WORD.findall(text or "")


def lucene_fuzzy(text: str) -> str | None:
    """A full-text query that finds names containing any word of `text`, as a prefix or within
    max_edits typos; Lucene scores names matching more words higher. Only letters and digits get
    through, so nothing typed is Lucene syntax."""
    parts = []
    for w in (fold(w) for w in words(text)[:8]):
        e = max_edits(w)
        parts.append(f"({w}* OR {w}~{e})" if e else f"{w}*")
    return " OR ".join(parts) or None


def correct_words(typed: list[str], names: list[str]) -> list[str]:
    """Each typed word, or the nearest word of `names` when the typed one is in none of them
    (not even as the start of a word) and the nearest is within max_edits."""
    vocab = list(dict.fromkeys(fold(w) for n in names for w in words(n)))
    out = []
    for w in typed:
        f = fold(w)
        if not vocab or any(v.startswith(f) for v in vocab):
            out.append(w)
            continue
        best = min(vocab, key=lambda v: (levenshtein(f, v), -len(v)))
        out.append(best if levenshtein(f, best) <= max_edits(f) else w)
    return out


_NAMES = """
CALL db.index.fulltext.queryNodes($index, $q, {limit: $pool}) YIELD node, score
WHERE ($kind = 'company' AND node:Company) OR ($kind = 'authority' AND node:Authority)
RETURN coalesce(node.canonical_name, node.name) AS name
"""


def candidate_names(text: str, kind: str) -> list[str] | None:
    """Names of the organisations of `kind` closest to `text`, or None when Neo4j cannot be asked."""
    import graph_api  # late: keeps this module importable (and testable) without the driver
    q = lucene_fuzzy(text)
    if not q:
        return []
    try:
        with graph_api.get_driver().session() as s:
            if not graph_api._ensure_fulltext(s):
                return None
            return [r["name"] for r in s.run(_NAMES, index=graph_api.FULLTEXT, q=q, pool=POOL, kind=kind)
                    if r["name"]]
    except Exception:  # noqa: BLE001 — not configured (HTTPException) or a driver error
        return None


@lru_cache(maxsize=512)
def correct(text: str, kind: str) -> str:
    """`text` with its misspelled words replaced, or unchanged (also when it is a NIF / id)."""
    import graph_shape
    if graph_shape.looks_like_id(text):
        return text
    typed = words(text)
    if not typed:
        return text
    names = candidate_names(text, kind)
    if not names:
        return text
    fixed = correct_words(typed, names)
    return text if fixed == typed else " ".join(fixed)
