"""Award resolution (text and ruled tables) -> the companies that bid, by rule.

A bidder is taken from a table with a bidders column, from a valid company NIF in the text, or from a
company name in a passage about the bidders that is a known company's name. Individuals are left out: a
DNI in a resolution is as often a representative's or a civil servant's as a bidder's. What is doubtful
is not decided here: `check` compares the result with the feed (bids received, winner) and says whether
it can be used.
"""
import re
import unicodedata
from dataclasses import dataclass, field

from placsp.core.nif import clean, is_entity

PARSER_VERSION = "1"

_FORM = (r"(?:S\.? ?L\.? ?U\.?|S\.? ?L\.? ?L\.?|S\.? ?L\.? ?P\.?(?: ?U\.?)?|S\.? ?L\.? ?N\.? ?E\.?|S\.? ?L\.?|S\.? ?A\.? ?U\.?|S\.? ?A\.? ?L\.?|"
         r"S\.? ?A\.?|S\.? ?COOP\.?(?: ?[A-Z]\.?){0,4}|S\.? ?C\.? ?A\.?|S\.? ?R\.? ?L\.?|A\.? ?I\.? ?E\.?|SOCIEDAD LIMITADA(?: UNIPERSONAL| PROFESIONAL| LABORAL)?|"
         r"SOCIEDAD AN[OÓ]NIMA(?: UNIPERSONAL)?|SOCIEDAD COOPERATIVA)")
_NAME_END = re.compile(rf"(?<![\w.])({_FORM})(?![\w])", re.I)
_NIF = re.compile(r"(?<![0-9A-Z])(?:ES0*)?([ABCDEFGHJNPQRSUVW])[ \-.]{0,2}(\d(?:[ .]?\d){6})[ \-.]{0,2}([0-9A-J])(?![0-9A-Z])")
_HEAD_BIDDER = re.compile(r"licitador|empresa|ofertante|raz[oó]n social|candidat|proponente|contratista|entidad|denominaci", re.I)
_HEAD_SCORE = re.compile(r"(?:total|final|global)\D{0,20}(?:punt|valora|ptos)|(?:punt|valora|ptos)\w*\W{0,3}(?:\w+\W+){0,2}?(?:total|final|global)|^\s*total\s*$", re.I)
_HEAD_PARTIAL = re.compile(r"criterio|sobre\b|juicio|f[oó]rmula|autom[aá]tic|parcial|t[eé]cnic|econ[oó]mic|iva|€|importe|precio", re.I)
_HEAD_PRICE = re.compile(r"oferta econ|precio|importe|^\s*oferta\s*$|presupuesto ofert|proposici[oó]n econ|\bbase imponible\b", re.I)
_HEAD_WITH_VAT = re.compile(r"(?:con|incluid\w|\+)\s*(?:el\s*)?i\.?[vg]\.?[ai]|i\.?v\.?a\.?\s*incl|^\s*i\.?v\.?a\.?|punt|valora", re.I)
_HEAD_RANK = re.compile(r"^\s*(?:orden|puesto|posici[oó]n|clasificaci[oó]n|n\.?\s?º?\s*orden)\s*$", re.I)
_HEAD_NIF = re.compile(r"\b(?:n\.?\s?i\.?\s?f|c\.?\s?i\.?\s?f)\b", re.I)
# Passages where a company is named for another reason than bidding.
_NOT_BIDDER = re.compile(r"VATES|\baval\b|avalad|cauci[oó]n|asegurador|seguros? y reaseguros|entidad financiera|\bbanco\b|"
                         r"CERTIFICAD|firmad[oa] (?:por|digital)|autoridad de certificaci|subcontrat|carta de pago|plataforma de licitaci|"
                         r"registro mercantil|fabricante|marca comercial|proyecto redactado|redactad[oa] por", re.I)
_BID_PASSAGE = re.compile(r"licitador|ofertas? (?:presentad|recibid|admitid|econ|de la empresa)|proposicion|empresas? (?:presentad|licitador|que|admitid|siguiente|invitad)|"
                          r"han presentado|presentan? oferta|puntuaci|clasificaci[oó]n|concurr|orden decreciente|valoraci[oó]n", re.I)
_EXCL = re.compile(r"\bexclu(?:id[oa]s?|ir|y[eé]\w*|si[oó]n)\b|\bno admitid[oa]s?\b|\binadmi\w+|\brechaz\w+|\bretirad[oa]\b|\bdesistid[oa]\b", re.I)
_VAT_EXCL = re.compile(r"(?:I\.?V\.?A\.?|I\.?G\.?I\.?C\.?|impuestos?|tributos|BI)\W{0,3}(?:\(?\d{1,2}\W{0,2}%\)?\W{0,2})?\s*(?:no\s+)?(?:excluid[oa]s?|excl\.?)|exclu(?:id[oa]s?|yendo)\s+(?:el\s+)?(?:I\.?V\.?A|I\.?G\.?I\.?C|impuestos?)", re.I)
_NO_EXCL = re.compile(r"(?:sin|ning[uú]n\w*|no (?:procede|hay|existe\w*|se ha\w*))[^.\n]{0,40}exclu\w+", re.I)
_MONEY = re.compile(r"(\d{1,3}(?:[. ]\d{3})+(?:,\d{1,4})?|\d+(?:,\d{1,4})?)\s*(?:€|euros?)?", re.I)
_EDGE = re.compile(r"^(?:[\W_]+|(?:[A-Z]\d{7}[0-9A-J]|\d{8}[A-Z]|empresas?|licitadora?s?|sociedad(?! (?:limitada|an[oó]nima|cooperativa))|mercantil|entidad|adjudicatari[ao]|oferta|propuesta|a favor|lote|n[ºo.]{1,2}|"
                   r"raz[oó]n social|denominaci[oó]n|titular|nif|cif|n\.i\.f\.?|c\.i\.f\.?|de|del|la|el|los|las|por|a|y|con|que|es|por la|presentad[ao]|denominada|\d{1,2}[ºª.)\-]*)(?=[\W_]))+", re.I)


@dataclass
class Bid:
    name: str | None = None
    nif: str | None = None
    price: float | None = None
    score: float | None = None
    rank: int | None = None
    excluded: bool = False
    detail: list = field(default_factory=list)      # [{"column", "value"}] of the table rows about the bidder
    evidence: set = field(default_factory=set)      # table | nif | name
    members: list = field(default_factory=list)     # NIFs of a UTE's members

    @property
    def key(self) -> str:
        return name_key(self.name)


def _flat(s: str) -> str:
    s = "".join(c for c in unicodedata.normalize("NFKD", s.upper()) if not unicodedata.combining(c))
    return s


_SUFFIX = {"SL", "SLU", "SLL", "SLP", "SLPU", "SLNE", "SA", "SAU", "SAL", "SCA", "SRL", "SCOOP", "COOP", "AIE", "SME", "MP",
           "SC", "CB", "UNIPERSONAL", "LIMITADA", "ANONIMA", "SOCIEDAD", "LABORAL", "PROFESIONAL", "COOPERATIVA", "EN", "LIQUIDACION"}


def name_key(s: str | None) -> str:
    """Name without accents, punctuation and the legal form at its end."""
    if not s:
        return ""
    s = _flat(s).strip(" .,-")
    m = None
    for m in _NAME_END.finditer(s):
        pass
    if m and m.end() >= len(s) - 2 and m.start() > 2:
        s = s[:m.start()]
    toks, cur = [], ""
    for t in re.sub(r"[^0-9A-Z]+", " ", s).split():
        if len(t) == 1:
            cur += t
            continue
        if cur:
            toks.append(cur)
            cur = ""
        toks.append(t)
    if cur:
        toks.append(cur)
    while len(toks) > 1 and toks[-1] in _SUFFIX:
        toks.pop()
    return " ".join(toks)


def amount(s: str | None) -> float | None:
    """The one number of a cell ("27.442,42 €", "69,15"); None when there are several or none."""
    t = re.sub(r"(?<=[\d.,]) (?=[\d.,])", "", (s or "").replace("\n", " ")).strip()
    m = re.fullmatch(r"-?\s*(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(?:€|euros?|eur|puntos?|ptos?\.?|pts?\.?|p\.?)?\s*\.?", t, re.I)
    if not m:
        return None
    n = m.group(1)
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", n) or "," in n:
        n = n.replace(".", "").replace(",", ".")
    return float(n)


def _nifs(s: str):
    for m in _NIF.finditer(s):
        n = clean("".join(m.groups()))
        if m.group(1) == "F" and re.search(r"[CN]\.?\s?I\.?\s?$", s[max(0, m.start() - 6):m.start()]):
            continue        # "C.I.F 90245556": the F is not part of the number
        if is_entity(n):
            yield n, m.start(), m.end()


def _company_name(s: str, end: int) -> str | None:
    """The name that ends with the legal form ending at `end`: back to a line start, bullet or label."""
    chunk = s[max(0, end - 130):end]
    chunk = re.split(r"[;:•·|•\"“”»«]|\n\s*\n|\.\s+(?=[A-ZÁÉÍÓÚ][a-záéíóú])|\d{1,2}[ªº)]\s|(?<!\w)-\s|\s-(?!\w)", chunk)[-1]
    lines = chunk.split("\n")
    name = lines[-1]
    # the name may start on the line before, when the last line alone is little more than the form
    if len(lines) > 1 and len(name_key(name).replace(" ", "")) < 4:
        name = lines[-2] + " " + name
    words = name.strip().split()
    # drop a leading sentence: keep from the first word of the run of capitalised words before the form
    keep, lower = [], 0
    for w in reversed(words):
        core = re.sub(r"[^\wÁÉÍÓÚÜÑáéíóúüñ]", "", w)
        small = core.islower() and core not in {"y", "e", "de", "del", "la", "las", "los", "el", "i", "en", "and", "para", "of"}
        if small and not (len(words) <= 5 and not keep[1:]):
            break
        keep.append(w)
    name = " ".join(reversed(keep))
    prev = None
    while prev != name:
        prev, name = name, _EDGE.sub("", name).strip(" ,.-–")
    name = re.sub(r"\s+", " ", name)
    return name if len(name_key(name)) >= 3 else None


def _names(s: str):
    """(name, start, end) of every company name with a legal form."""
    for m in _NAME_END.finditer(s):
        n = _company_name(s, m.end())
        if n and len(re.sub(r"\W", "", n)) > len(re.sub(r"\W", "", m.group(1))):
            yield n, m.start(), m.end()


def _near(s: str, a: int, b: int, before: int, after: int) -> str:
    """The passage around s[a:b], within its paragraph."""
    return re.split(r"\n\s*\n", s[max(0, a - before):a])[-1] + s[a:b] + re.split(r"\n\s*\n", s[b:b + after])[0]


def _from_tables(tables: list) -> list[Bid]:
    out = []
    for rows in tables:
        head_i = col = None
        for i, r in enumerate(rows[:3]):
            hits = [j for j, c in enumerate(r) if c and len(c) < 60 and _HEAD_BIDDER.search(c)]
            if hits and sum(bool(c) for c in r) > 1:
                head_i, col = i, hits[0]
                break
        if head_i is None:
            continue
        head = [re.sub(r"\s+", " ", c) for c in rows[head_i]]
        # two bidder columns with other words under them (a table of criteria): not a list of bidders
        for r in rows[head_i + 1:]:
            if col >= len(r) or not r[col]:
                continue
            cell = re.sub(r"\s+", " ", r[col])
            row_txt = " | ".join(re.sub(r"\s+", " ", c) for c in r)
            nifs = [n for c in r for n, _, _ in _nifs(re.sub(r"\s+", "", c) if len(c) < 20 else c)]
            form = next((True for _ in _NAME_END.finditer(cell)), False)
            if len(cell) > 110 or not (nifs or form):
                continue
            if _NOT_BIDDER.search(row_txt) or len(set(nifs)) > 1:
                continue
            name = _NIF.sub("", cell).strip(" -,.()")
            ends = list(_NAME_END.finditer(name))
            if ends:
                name = name[:ends[-1].end()]
            name = re.sub(r"^\W*\d{1,3}\s*[.\-)ºª]+\s*", "", name)
            if nifs and nifs[0][0] in "PQS":
                continue
            b = Bid(name=name or None, nif=nifs[0] if nifs else None, evidence={"table"})
            for j, c in enumerate(r):
                h = head[j] if j < len(head) else ""
                if j == col or not c or not h:
                    continue
                c1 = re.sub(r"\s+", " ", c)
                b.detail.append({"column": h[:80], "value": c1[:80]})
                v = amount(c1)
                if v is None or _HEAD_NIF.search(h):
                    continue
                if _HEAD_RANK.search(h) and v == int(v) and v < 100:
                    b.rank = int(v)
                elif _HEAD_SCORE.search(h) and not _HEAD_PARTIAL.search(h) and 0 <= v <= 200 and "€" not in c1:
                    b.score = max(v, b.score or 0)
                elif _HEAD_PRICE.search(h) and not _HEAD_WITH_VAT.search(h) and v > 200 and b.price is None:
                    b.price = v
            b.excluded = bool(_EXCL.search(_NO_EXCL.sub(" ", _VAT_EXCL.sub(" ", row_txt))))
            out.append(b)
    return out


def _line(text: str, a: int, b: int) -> str:
    e = text.find("\n", b)
    return text[text.rfind("\n", 0, a) + 1:e if e >= 0 else len(text)]


def _name_beside(text: str, a: int, b: int, lo: int, hi: int) -> str | None:
    """The company name that goes with the NIF at text[a:b], never across another NIF (lo, hi): on its line,
    before it unless the NIF opens the line or item; else just above; else just below."""
    start = text.rfind("\n", 0, a) + 1
    lead = re.sub(r"(?i)\b[nc]\.?\s?i\.?\s?f\.?", "", text[start:a]).strip(" -–•·\uf0b7\t(:.,;ºª0123456789/|")
    opens = not lead or lo > start and not re.search(r"[A-Za-zÁ-ú]{3}", re.sub(r"(?i)\b[nc]\.?i\.?f\.?", "", text[lo:a]))
    end = text.find("\n", b)
    end = len(text) if end < 0 else end
    above = [n for n, _, e in _names(text[max(lo, a - 140):a]) if min(a - max(lo, a - 140), 140) - e <= 45]
    same = [n for n, _, _ in _names(text[b:min(hi, end)])]
    below = [n for n, st, _ in _names(text[b:min(hi, b + 130)]) if not re.search(r"\n\s*\n|[;•]", text[b:b + st])]
    if opens and same:
        return same[0]
    return above[-1] if above else same[0] if same else below[0] if below else None


def _from_nifs(text: str) -> list[Bid]:
    out = []
    found = list(_nifs(text))
    for i, (nif, a, b) in enumerate(found):
        if nif[0] in "PQS":
            continue
        ctx = _near(text, a, b, 90, 60)
        if _NOT_BIDDER.search(ctx):
            continue
        # NIF-NIF UTE ...: the members of a joint venture
        nxt = found[i + 1] if i + 1 < len(found) else None
        prv = found[i - 1] if i else None
        pair = (nxt and nxt[1] - b <= 3 and nxt[0] != nif) or (prv and a - prv[2] <= 3 and prv[0] != nif)
        if pair and re.search(r"\bU\.?T\.?E\b", ctx, re.I):
            if nxt and nxt[1] - b <= 3:
                members = [nif, nxt[0]]
                m = re.search(r"U\.?T\.?E\.?[^\n]{3,90}", text[b:b + 160], re.I)
                out.append(Bid(name=re.sub(r"\s+", " ", m.group(0)).strip() if m else "UTE", evidence={"nif"}, members=members))
            continue
        if re.search(r"\bU\.?T\.?E\b", _line(text, a, b)):     # a member of a joint venture, not the bidder
            continue
        name = _name_beside(text, a, b, prv[2] if prv else 0, nxt[1] if nxt else len(text))
        out.append(Bid(name=name, nif=nif, evidence={"nif"}))
    return out


def _from_names(text: str, known: dict) -> list[Bid]:
    out, last = [], -10_000
    marks = [m.start() for m in _BID_PASSAGE.finditer(text)]
    k = 0
    for name, a, b in _names(text):
        while k < len(marks) and marks[k] <= a:
            last = marks[k]
            k += 1
        if re.search(r"\bU\.?T\.?E\b", _line(text, a, b)):
            continue
        if a - last > 700 or _NOT_BIDDER.search(_near(text, a, b, 60, 30)):
            continue
        nifs = known.get(name_key(name))
        if nifs:
            out.append(Bid(name=name, nif=next(iter(nifs)) if len(nifs) == 1 else None, evidence={"name"}))
    return out


def _same(a: Bid, b: Bid) -> bool:
    if a.nif and b.nif:
        return a.nif == b.nif
    ka, kb = a.key, b.key
    if not ka or not kb:
        return False
    if ka == kb or ka.replace(" ", "") == kb.replace(" ", ""):
        return True
    short, long_ = sorted((ka, kb), key=len)        # a name cut by the table or repeated with its trade name
    return len(short) >= 8 and (long_.startswith(short + " ") or long_.replace(" ", "").startswith(short.replace(" ", "")) and len(short) >= 12)


def _merge(bids: list[Bid]) -> list[Bid]:
    out: list[Bid] = []
    for b in bids:
        hit = next((o for o in out if _same(o, b)), None)
        if hit is None:
            out.append(b)
            continue
        hit.nif = hit.nif or b.nif
        if b.name and (not hit.name or len(b.name) > len(hit.name) and "table" not in hit.evidence):
            hit.name = b.name
        for f in ("price", "score", "rank"):
            if getattr(hit, f) is None:
                setattr(hit, f, getattr(b, f))
        hit.excluded = hit.excluded or b.excluded
        hit.detail += [d for d in b.detail if d not in hit.detail]
        hit.evidence |= b.evidence
    return out


def _excluded_in_text(text: str, b: Bid) -> bool:
    t = _flat(_NO_EXCL.sub(" ", _VAT_EXCL.sub(" ", text)))
    key = [w for w in b.key.split() if len(w) > 2][:3]
    if not key:
        return False
    name = r"[^\w]{1,4}".join(map(re.escape, key))
    e = r"EXCLU(?:IR|SION|IDO|IDA|YE|YENDO)\b"
    return bool(re.search(rf"{e}[^.;]{{0,90}}\b{name}", t) or
                re.search(rf"\b{name}[^.;\n]{{0,80}}(?:\n[^.;\n]{{0,60}})?\b(?:QUEDA |SIENDO |ES |HA SIDO |:|-)?\s*EXCLUID[OA]\b", t))


_SMALL = {"DE", "DEL", "LA", "LAS", "EL", "LOS", "Y", "E", "I", "EN"}


def loose_key(s: str | None) -> str:
    return "".join(w for w in name_key(s).split() if w not in _SMALL)


def is_winner(b: Bid, winners) -> bool:
    """The feed's winner, by NIF or name. The feed masks some NIFs ("****5360*"), so either is enough."""
    nifs, keys = {clean(n) for _, n in winners} - {None}, {loose_key(n) for n, _ in winners} - {""}
    return bool(b.nif and b.nif in nifs) or loose_key(b.name) in keys


def _is_fragment(b: Bid, others: list[Bid]) -> bool:
    """A name found by itself that is the tail of another bidder's name, or its initials."""
    if b.evidence - {"name", "table"} or not b.key:
        return False
    k = b.key.replace(" ", "")
    for o in others:
        ok = o.key.replace(" ", "")
        if o is b or not ok or ok == k:
            continue
        if ok.endswith(k) and "name" in b.evidence:
            return True
        if k.isalpha() and 3 <= len(k) <= 6 and len(o.key.split()) >= 3 and \
                k in ("".join(w[0] for w in o.key.split()), "".join(w[0] for w in o.key.split() if len(w) > 2)):
            return True
    return False


def parse(text: str, tables: list, known: dict, buyer_nifs: set, winners: list = ()) -> list[Bid]:
    """known: name_key -> NIFs of the companies seen in the feed. buyer_nifs: never bidders here.
    winners: (name, NIF) the feed publishes for this tender: a name shared by several NIFs is theirs here."""
    mine = {name_key(n): clean(f) for n, f in winners if n and is_entity(clean(f))}

    def nifs_of(key):
        return {mine[key]} if key in mine else known.get(key) or set()

    bids = _from_tables(tables) + _from_nifs(text) + _from_names(text, {**known, **{k: {v} for k, v in mine.items()}})
    for b in bids:
        of = nifs_of(b.key)
        if b.nif and of and b.nif not in of and len(b.evidence & {"nif"}):      # the name beside it is another company's
            b.name = None
        elif not b.nif and not b.members and len(of) == 1:
            b.nif = next(iter(of))
            b.evidence.add("name")
    bids = _merge([b for b in bids if not (b.nif and b.nif in buyer_nifs)])
    bids = _merge([b for b in bids if not _is_fragment(b, bids)])
    for b in bids:
        b.excluded = b.excluded or _excluded_in_text(text, b)
    return bids


def check(bids: list[Bid], text: str, winners: list[tuple[str | None, str | None]], max_bids: float | None) -> str:
    """ok, or why the parse must not be used: no_text, none, excess (more bidders than bids received),
    unchecked (the feed has neither winner nor bids to compare with) or
    winner_absent (the feed's winner is nowhere in the document, so it may be about another award)."""
    if len(text) < 200:
        return "no_text"
    if winners:
        flat, compact = _flat(text), re.sub(r"[^0-9A-Z]", "", _flat(text))
        def seen(name, nif):
            n, k = clean(nif), name_key(name).replace(" ", "")
            return bool(n and n in compact) or bool(len(k) >= 4 and k in compact) or any(b.nif and b.nif == n for b in bids)
        if not any(seen(*w) for w in winners):
            return "winner_absent"
    if not bids:
        return "none"
    if not winners and not max_bids:
        return "unchecked"
    if max_bids and sum(not b.excluded for b in bids) > max_bids:      # the feed may not count excluded bids
        return "excess"
    return "ok"


def validate_figures(bids: list[Bid], winners: list[tuple[str | None, str | None]], amounts: list[float]) -> None:
    """Keep prices and scores only when the feed's winner confirms the columns read: its price is an awarded
    amount, its total score the best of those admitted. The table rows stay in `detail` either way."""
    won = [b for b in bids if is_winner(b, winners)]
    if not any(b.price and any(abs(b.price - a) <= 0.01 * a for a in amounts) for b in won):
        for b in bids:
            b.price = None
    best = max((b.score for b in bids if b.score is not None and not b.excluded), default=None)
    # a winner read as excluded leaves no admitted score to compare with: nothing is confirmed
    if len(won) != 1 or won[0].score is None or best is None or won[0].score < best:
        for b in bids:
            b.score = b.rank = None
