"""search-api/data_checks.py — do the órgano, empresa and licitación pages tell the truth?

For a sample of órganos (or the ids given), this asks the running API for the pages' data, recounts the same
figures straight from Neo4j with simpler queries, and checks that:
  órgano      the KPIs equal the recount (contracts, importe, empresas); the sunburst's centre equals the
              KPIs; its contracts carry CPV codes (coverage); the shares of «Cómo adjudica» add up; «Con sus
              dependientes» never counts less than the órgano alone; the registers say where it sits
  empresa     (the órgano's first adjudicataria) the same: KPIs vs recount, centre vs KPIs, success ≤ 100 %
  licitación  (a few contracts of the órgano) the search index and the graph agree: same órgano, the
              index's adjudicataria among the graph's winners, importe adjudicado, and every CPV of the index
              on the graph's lots
Each finding is an error (the page shows something false) or a warning (likely a data gap). Run it in
the API's container, where Neo4j and the API are at hand:

    docker exec placsp-search-api python data_checks.py --sample 40
    docker exec placsp-search-api python data_checks.py --authority LA0000760 -v

Exit status 1 when any error is found. The checks themselves are pure functions (check_*), tested without
Neo4j in test_data_checks.py.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict

TOL = 0.005          # relative tolerance between two amounts
CPV_MIN = 0.9        # below this share of contracts with a CPV, the sunburst is missing a part


def _num(x) -> float:
    try:
        return float(x) if x is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


def close(a, b, tol: float = TOL) -> bool:
    a, b = _num(a), _num(b)
    return abs(a - b) <= tol * max(abs(a), abs(b), 1.0)


def _eur(x) -> str:
    return f"{_num(x):,.0f} €".replace(",", ".")


# ── The checks: (level, code, message) for each finding ──────────────────────────────────────────────

def check_authority(p: dict, rc: dict, tree: dict | None = None, structure: dict | None = None) -> list[tuple]:
    """`p`: /api/graph/profile for the órgano; `rc`: the recount {contracts, awarded, companies, with_cpv};
    `tree`: the same profile with scope=tree; `structure`: /api/graph/structure (None when it 404s)."""
    out = []
    k = p["kpis"]
    if k["contracts"] != rc["contracts"]:
        out.append(("error", "A-contracts", f"KPI contratos {k['contracts']} ≠ recuento {rc['contracts']}"))
    if not close(k["awarded"], rc["awarded"]):
        out.append(("error", "A-awarded", f"KPI importe {_eur(k['awarded'])} ≠ recuento {_eur(rc['awarded'])}"))
    if k["companies"] != rc["companies"] or p.get("n_companies") != k["companies"]:
        out.append(("error", "A-companies", f"KPI empresas {k['companies']}, lista {p.get('n_companies')}, recuento {rc['companies']}"))
    out += _sunburst(p.get("cpv") or {}, k["contracts"], k["awarded"], "A")
    out += _coverage(rc, "A")
    out += _how(p.get("how") or {})
    top = p.get("companies") or []
    if sum(_num(c["eur"]) for c in top) > _num(k["awarded"]) * (1 + TOL) + 1:
        out.append(("error", "A-top-sum", "Las empresas de la lista suman más que el importe adjudicado"))
    if tree:
        tk = tree["kpis"]
        if tk["contracts"] < k["contracts"] or _num(tk["awarded"]) + 1 < _num(k["awarded"]):
            out.append(("error", "A-tree", f"Con sus dependientes cuenta menos: {tk['contracts']} contratos frente a {k['contracts']}"))
    if structure is None:
        out.append(("warn", "A-register", "Sin datos de los registros (DIR3): no hay Jerarquía ni Dependencias"))
    elif not (structure.get("parents") or structure.get("children_total") or structure.get("ancestors")):
        reg = structure.get("register") or {}
        out.append(("warn", "A-register", "En los registros sin padre ni dependientes" + ("" if reg.get("dir3") else " (sin DIR3 casado)")))
    return out


def check_company(p: dict, rc: dict) -> list[tuple]:
    """`p`: /api/graph/profile for the empresa; `rc`: the recount {won, awarded, authorities, with_cpv, contracts}."""
    out = []
    k = p["kpis"]
    if k["won"] != rc["won"]:
        out.append(("error", "E-won", f"KPI contratos ganados {k['won']} ≠ recuento {rc['won']}"))
    if not close(k["awarded"], rc["awarded"]):
        out.append(("error", "E-awarded", f"KPI importe {_eur(k['awarded'])} ≠ recuento {_eur(rc['awarded'])}"))
    if k["authorities"] != rc["authorities"] or p.get("n_authorities") != k["authorities"]:
        out.append(("error", "E-authorities", f"KPI órganos {k['authorities']}, lista {p.get('n_authorities')}, recuento {rc['authorities']}"))
    if k.get("took_part") is not None and k["took_part"] < k["won"]:
        out.append(("error", "E-success", f"Tasa de éxito por encima del 100 %: ganó {k['won']} de {k['took_part']}"))
    if (p.get("contracts") or {}).get("n_won", k["won"]) != k["won"]:
        out.append(("error", "E-list", f"La pestaña Licitaciones dice {p['contracts']['n_won']} ganadas y el KPI {k['won']}"))
    out += _sunburst(p.get("cpv") or {}, k["won"], k["awarded"], "E")
    out += _coverage({"contracts": rc["won"], "with_cpv": rc["with_cpv"]}, "E")
    return out


def check_licitacion(r: dict) -> list[tuple]:
    """`r`: /api/licitacion/<id> ({doc, award}): the index's record against the graph's."""
    out = []
    doc, aw = r.get("doc") or {}, r.get("award")
    nif = (doc.get("adjudicatario_nif") or "").replace("-", "").replace(".", "").replace(" ", "").upper()
    if not aw:
        if nif:
            out.append(("warn", "L-graph", "Adjudicada en el índice pero no está en el grafo"))
        return out
    if (aw.get("authority") or {}).get("id") != doc.get("contracting_authority_id"):
        out.append(("error", "L-authority", f"Órgano: índice {doc.get('contracting_authority_id')} ≠ grafo {(aw.get('authority') or {}).get('id')}"))
    winners = {w.get("id") or w.get("nif") for lo in aw.get("lots") or [] for w in lo.get("winners") or []}
    if nif and nif not in winners:
        out.append(("error", "L-winner", f"La adjudicataria del índice ({nif}) no está entre las del grafo"))
    if doc.get("awarded_amount") and aw.get("awarded") and not close(doc["awarded_amount"], aw["awarded"], 0.02):
        out.append(("warn", "L-awarded", f"Importe adjudicado: índice {_eur(doc['awarded_amount'])}, grafo {_eur(aw['awarded'])}"))
    missing = sorted(set(doc.get("cpv") or []) - set(aw.get("cpv") or []))
    if missing:
        lvl = "error" if not aw.get("cpv") else "warn"
        out.append((lvl, "L-cpv", f"CPV del índice sin lote en el grafo: {', '.join(missing[:5])}"
                    + (" (ningún lote tiene CPV)" if not aw.get("cpv") else "")))
    return out


def _sunburst(cpv: dict, n: int, eur, pre: str) -> list[tuple]:
    out = []
    total = cpv.get("total") or {}
    if total.get("n") != n or not close(total.get("eur"), eur):
        out.append(("error", f"{pre}-cpv-total", f"Centro del sunburst {total.get('n')} / {_eur(total.get('eur'))} ≠ KPIs {n} / {_eur(eur)}"))
    for d in cpv.get("divisions") or []:
        if d["n"] > n:
            out.append(("error", f"{pre}-cpv-div", f"División {d['code']} con más contratos ({d['n']}) que el total ({n})"))
    return out


def _coverage(rc: dict, pre: str) -> list[tuple]:
    n, c = rc.get("contracts") or 0, rc.get("with_cpv") or 0
    if not n:
        return []
    if c == 0:
        return [("error", f"{pre}-cpv-none", f"Ninguno de sus {n} contratos tiene CPV en el grafo: «Sin códigos CPV»")]
    if c / n < CPV_MIN:
        return [("warn", f"{pre}-cpv-gap", f"Solo {c} de {n} contratos con CPV en el grafo ({c / n:.0%})")]
    return []


def _how(how: dict) -> list[tuple]:
    out = []
    procs = how.get("procedures") or []
    for key in ("share_n", "share_eur"):
        s = sum(_num(x.get(key)) for x in procs)
        if any(_num(x.get(key[6:])) for x in procs) and not close(s, 1.0, 0.01):   # share_n ↔ n, share_eur ↔ eur
            out.append(("error", "A-proc-shares", f"Las partes por procedimiento ({key}) suman {s:.3f}"))
    comp = how.get("competition") or {}
    if comp.get("buckets") is not None and sum(b["n"] for b in comp["buckets"]) != (comp.get("known") or {}).get("n", 0):
        out.append(("error", "A-competition", "Los tramos de ofertas no suman los lotes con el dato"))
    sme = how.get("sme") or {}
    if (sme.get("yes") or {}).get("n", 0) > (sme.get("known") or {}).get("n", 0):
        out.append(("error", "A-sme", "Más lotes a pymes que lotes con el dato"))
    return out


# ── Talking to Neo4j and to the API ──────────────────────────────────────────────────────────────────

_RC_AUTHORITY = """
MATCH (au:Authority {id: $id})
OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)-[:HAS_LOT]->(lo:Lot)<-[w:WON]-(co:Company)
WITH ct, lo, co, w, EXISTS { (lo)-[:CLASSIFIED_AS]->(:Cpv) } AS has_cpv
RETURN count(DISTINCT ct) AS contracts, count(DISTINCT co) AS companies, sum(w.amount) AS awarded,
       count(DISTINCT CASE WHEN has_cpv THEN ct END) AS with_cpv
"""
_RC_COMPANY = """
MATCH (co:Company {nif: $id})
CALL {
  WITH co
  OPTIONAL MATCH (co)-[w:WON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
  RETURN collect(DISTINCT ct) AS by_lot, sum(w.amount) AS awarded,
         collect(DISTINCT CASE WHEN EXISTS { (lo)-[:CLASSIFIED_AS]->(:Cpv) } THEN ct END) AS with_cpv
}
CALL {
  WITH co
  OPTIONAL MATCH (co)-[b:BID_ON]->(ct:Contract) WHERE b.outcome = 'won'
  RETURN collect(DISTINCT ct) AS by_bid
}
WITH by_lot, awarded, with_cpv, [c IN by_bid WHERE NOT c IN by_lot] + by_lot AS won
CALL {
  WITH won
  UNWIND won AS ct
  MATCH (au:Authority)-[:TENDERED]->(ct)
  RETURN count(DISTINCT au) AS authorities
}
RETURN size(won) AS won, awarded, authorities, size(with_cpv) AS with_cpv
"""
_SAMPLE = """
MATCH (au:Authority) WHERE EXISTS { (au)-[:TENDERED]->(:Contract) }
WITH au, rand() AS r ORDER BY r LIMIT $n
RETURN au.id AS id
"""
_CONTRACTS = """
MATCH (:Authority {id: $id})-[:TENDERED]->(ct:Contract)
WITH ct, rand() AS r ORDER BY r LIMIT $n
RETURN ct.syndication_id AS sid
"""


def _cypher(q: str, **params) -> list[dict]:
    from graph_api import _read   # here, so the checks import without Neo4j
    return _read(q, **params)


def _get(api: str, path: str, **params):
    url = f"{api}{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
    try:
        with urllib.request.urlopen(url, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def audit(api: str, ids: list[str], per_authority: int = 3, verbose: bool = False) -> list[dict]:
    """Every finding, as {page, id, level, code, message}."""
    found = []

    def add(page, id_, rows):
        for level, code, msg in rows:
            found.append({"page": page, "id": id_, "level": level, "code": code, "message": msg})
            if verbose:
                print(f"  {level:5} {page:10} {id_:24} {code:14} {msg}")

    for i, aid in enumerate(ids, 1):
        p = _get(api, "/api/graph/profile", kind="authority", id=aid)
        if not p:
            add("órgano", aid, [("error", "A-404", "La página del órgano no carga (404)")])
            continue
        rc = _cypher(_RC_AUTHORITY, id=aid)[0]
        structure = _get(api, "/api/graph/structure", kind="authority", id=aid)
        tree = _get(api, "/api/graph/profile", kind="authority", id=aid, scope="tree") if (structure or {}).get("children_total") else None
        add("órgano", aid, check_authority(p, rc, tree, structure))
        if p.get("companies"):
            nif = p["companies"][0]["id"]
            cp = _get(api, "/api/graph/profile", kind="company", id=nif)
            if cp:
                add("empresa", nif, check_company(cp, _cypher(_RC_COMPANY, id=nif)[0]))
        for row in _cypher(_CONTRACTS, id=aid, n=per_authority):
            lr = _get(api, f"/api/licitacion/{urllib.parse.quote(row['sid'], safe='')}")
            if lr is None:
                add("licitación", row["sid"], [("warn", "L-index", "En el grafo pero no en el índice de búsqueda")])
            else:
                add("licitación", row["sid"], check_licitacion(lr))
        if not verbose and i % 10 == 0:
            print(f"… {i} de {len(ids)} órganos", file=sys.stderr)
    return found


def summary(found: list[dict], pages: Counter) -> str:
    lines = ["Revisadas: " + ", ".join(f"{n} {k}" for k, n in pages.items())]
    by = defaultdict(list)
    for f in found:
        by[(f["level"], f["code"])].append(f)
    if not by:
        return "\n".join(lines + ["Sin hallazgos."])
    for (level, code), xs in sorted(by.items(), key=lambda kv: (kv[0][0] != "error", -len(kv[1]))):
        ex = xs[0]
        lines.append(f"{level.upper():5} {code:14} ×{len(xs):<4} p. ej. {ex['page']} {ex['id']}: {ex['message']}")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--api", default=os.environ.get("CHECK_API", "http://localhost:8092"))
    ap.add_argument("--authority", action="append", default=[], help="an órgano's id (repeatable)")
    ap.add_argument("--sample", type=int, default=0, help="this many órganos at random")
    ap.add_argument("--contracts", type=int, default=3, help="licitaciones checked per órgano")
    ap.add_argument("--json", action="store_true", help="every finding as JSON lines")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args(argv)
    ids = a.authority + [r["id"] for r in (_cypher(_SAMPLE, n=a.sample) if a.sample else [])]
    if not ids:
        ap.error("give --authority or --sample")
    found = audit(a.api.rstrip("/"), ids, a.contracts, a.verbose)
    if a.json:
        for f in found:
            print(json.dumps(f, ensure_ascii=False))
    else:
        print(summary(found, Counter({"órganos": len(ids)})))
    return 1 if any(f["level"] == "error" for f in found) else 0


if __name__ == "__main__":
    sys.exit(main())
