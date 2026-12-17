"""The profile pages of an órgano de contratación (#/organo/<id>) and an empresa (#/empresa/<nif>): what the
graph's rows add up to. Pure functions over plain dicts, so they are tested without Neo4j (graph_api runs the
queries).

Amounts: a lot's amount is what its winners were awarded (the sum of their WON amounts); a contract's is the
sum of its lots'. A contract (or lot) classified under several CPV codes counts in each sector it touches, but
only once in any total: the sunburst's centre and the KPIs count distinct contracts and lots.
"""
from collections import defaultdict
from statistics import median

TOP_COUNTERPARTS = 200   # rows of "A quién adjudica" / "De quién depende"
LIST_MAX = 200           # rows of each contract list in the company's Licitaciones tab

# How many offers a lot drew, in the buckets "Cuánta competencia" shows.
BID_BUCKETS = [("1", "Una sola oferta", 1, 1), ("2-3", "2 o 3 ofertas", 2, 3), ("4-5", "4 o 5 ofertas", 4, 5),
               ("6+", "6 o más", 6, None)]


def _num(x) -> float:
    try:
        return float(x) if x is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


def _share(rows: list[dict]) -> list[dict]:
    """Each row's part of the whole, by contracts (n) and by amount (eur), as 0–1."""
    tn = sum(r["n"] for r in rows) or 0
    te = sum(r["eur"] for r in rows) or 0
    for r in rows:
        r["share_n"] = r["n"] / tn if tn else 0.0
        r["share_eur"] = r["eur"] / te if te else 0.0
    return rows


def sunburst(items: list[dict]) -> dict:
    """CPV divisions (2 digits) and, inside each, groups (3 digits), from `items` that are each one contract
    {id, eur, cpv: [codes]} (or a lot: anything counted once). A sector's n is how many items touch it and
    its eur their amount, each item once per sector; the totals count each item once, so the sectors may add
    up to more than the total. Items without a CPV are counted in the totals only.
    `leaves` are the 5-digit prefixes, counted the same way: the chart sizes these and sums them up its
    rings (2 → 3 → 4 → 5 digits), so each ring adds up to its parent.
    {total: {n, eur}, divisions: [{code, n, eur, groups: [{code, n, eur}]}], leaves: [{code, n, eur}]},
    largest (by n) first."""
    div_ids: dict[str, dict] = defaultdict(dict)
    grp_ids: dict[str, dict] = defaultdict(dict)
    leaf_ids: dict[str, dict] = defaultdict(dict)
    seen: dict = {}
    for it in items:
        seen[it["id"]] = _num(it.get("eur"))
        codes = {str(c) for c in (it.get("cpv") or []) if c and len(str(c)) >= 3}
        for c in codes:
            div_ids[c[:2]][it["id"]] = _num(it.get("eur"))
            grp_ids[c[:3]][it["id"]] = _num(it.get("eur"))
            leaf_ids[c[:5].ljust(5, "0")][it["id"]] = _num(it.get("eur"))
    divisions = []
    for d, ids in div_ids.items():
        groups = [{"code": g, "n": len(gi), "eur": sum(gi.values())} for g, gi in grp_ids.items() if g[:2] == d]
        groups.sort(key=lambda x: (-x["n"], -x["eur"], x["code"]))
        divisions.append({"code": d, "n": len(ids), "eur": sum(ids.values()), "groups": groups})
    divisions.sort(key=lambda x: (-x["n"], -x["eur"], x["code"]))
    leaves = [{"code": c, "n": len(ids), "eur": sum(ids.values())} for c, ids in leaf_ids.items()]
    leaves.sort(key=lambda x: (-x["n"], -x["eur"], x["code"]))
    return {"total": {"n": len(seen), "eur": sum(seen.values())}, "divisions": divisions, "leaves": leaves}


def _lots(rows: list[dict]) -> dict:
    """Per-lot rows (one per lot of the authority's contracts) → {lot_key: lot}, winners deduplicated."""
    lots: dict[str, dict] = {}
    for r in rows:
        k = r["lot_key"]
        lo = lots.setdefault(k, {**r, "winners": {}, "cpv": set()})
        for w in r.get("winners") or []:
            if w and w.get("nif"):
                lo["winners"][w["nif"]] = w
        lo["cpv"].update(c for c in (r.get("cpv") or []) if c)
    for lo in lots.values():
        lo["eur"] = sum(_num(w.get("amount")) for w in lo["winners"].values())
    return lots


def authority_profile(au: dict, rows: list[dict], tree: bool = False) -> dict:
    """An authority's page from its node and one row per lot of its contracts:
    {sid, lot_key, procedure_code, n_bids, sme_awarded, cpv: [codes], winners: [{nif, name, amount}], by?}.
    Only awarded lots (with a winner) count: the graph holds awarded contracts. `tree`: the rows cover the
    órgano and those that depend on it (PART_OF), `by` naming which of them tendered each; a contract has one
    órgano, so nothing is counted twice. `scope` says which: {tree, authorities: how many tendered}."""
    lots = {k: lo for k, lo in _lots(rows).items() if lo["winners"]}
    contracts: dict[str, dict] = {}
    for lo in lots.values():
        ct = contracts.setdefault(lo["sid"], {"id": lo["sid"], "eur": 0.0, "cpv": set(), "procedure": lo.get("procedure_code")})
        ct["eur"] += lo["eur"]
        ct["cpv"] |= lo["cpv"]

    # Who it awards to: contracts (distinct) and amount won, per company.
    comp: dict[str, dict] = {}
    for lo in lots.values():
        for w in lo["winners"].values():
            c = comp.setdefault(w["nif"], {"id": w["nif"], "name": w.get("name") or w["nif"], "sids": set(), "eur": 0.0})
            c["sids"].add(lo["sid"])
            c["eur"] += _num(w.get("amount"))
    companies = [{"id": c["id"], "name": c["name"], "n": len(c["sids"]), "eur": c["eur"]} for c in comp.values()]
    companies.sort(key=lambda c: (-c["eur"], -c["n"], c["name"]))

    # By procedure: contracts and amount.
    proc: dict[str, dict] = {}
    for ct in contracts.values():
        p = proc.setdefault(str(ct["procedure"] or ""), {"code": ct["procedure"] or None, "n": 0, "eur": 0.0})
        p["n"] += 1
        p["eur"] += ct["eur"]
    procedures = _share(sorted(proc.values(), key=lambda x: -x["n"]))

    return {
        "kind": "authority", "id": au.get("id"), "name": au.get("name") or au.get("id"),
        "org_top_level": au.get("org_top_level"),
        "kpis": {"contracts": len(contracts), "awarded": sum(c["eur"] for c in contracts.values()),
                 "companies": len(companies)},
        "companies": companies[:TOP_COUNTERPARTS], "n_companies": len(companies),
        "cpv": sunburst([{**c, "cpv": sorted(c["cpv"])} for c in contracts.values()]),
        "how": {"procedures": procedures, "competition": competition(lots.values()), "sme": sme(lots.values())},
        "scope": {"tree": tree, "authorities": len({lo["by"] for lo in lots.values() if lo.get("by")}) or (1 if lots else 0)},
    }


def competition(lots) -> dict:
    """How many offers its lots drew: lots (and their amount) in each bucket, of the lots whose count is
    known, and the median. {known: {n, eur}, buckets: [{key, label, n, eur, share_n, share_eur}], median}."""
    known = [lo for lo in lots if lo.get("n_bids") is not None and _num(lo.get("n_bids")) >= 1]
    buckets = []
    for key, label, lo_, hi in BID_BUCKETS:
        xs = [lo for lo in known if _num(lo["n_bids"]) >= lo_ and (hi is None or _num(lo["n_bids"]) <= hi)]
        buckets.append({"key": key, "label": label, "n": len(xs), "eur": sum(lo["eur"] for lo in xs)})
    return {"known": {"n": len(known), "eur": sum(lo["eur"] for lo in known)}, "buckets": _share(buckets),
            "median": median(_num(lo["n_bids"]) for lo in known) if known else None}


def sme(lots) -> dict:
    """Lots awarded to a pyme, of those where the feed says: {known: {n, eur}, yes: {n, eur}}."""
    known = [lo for lo in lots if lo.get("sme_awarded") is not None]
    yes = [lo for lo in known if lo["sme_awarded"]]
    return {"known": {"n": len(known), "eur": sum(lo["eur"] for lo in known)},
            "yes": {"n": len(yes), "eur": sum(lo["eur"] for lo in yes)}}


def company_profile(co: dict, rows: list[dict]) -> dict:
    """A company's page from its node and one row per (contract, lot) it won or bid on:
    {sid, title, date, authority_id, authority_name, lot_key (None for a bid on the whole contract),
    won (bool), amount (what it was awarded there), name (as written there), cpv: [codes of that lot, or of
    the contract's lots for a bid on the whole contract]}."""
    cts: dict[str, dict] = {}
    names: dict[str, int] = defaultdict(int)
    for r in rows:
        ct = cts.setdefault(r["sid"], {"id": r["sid"], "title": r.get("title"), "date": r.get("date"),
                                       "authority_id": r.get("authority_id"), "authority_name": r.get("authority_name"),
                                       "channel": r.get("channel"), "admin": r.get("admin"),
                                       "won": False, "lots": {}, "cpv": set(), "won_cpv": set()})
        key = r.get("lot_key") or ""
        lot = ct["lots"].setdefault(key, {"won": False, "eur": 0.0})
        if r.get("won"):
            ct["won"] = lot["won"] = True
            lot["eur"] = max(lot["eur"], _num(r.get("amount")))
            ct["won_cpv"].update(c for c in (r.get("cpv") or []) if c)
        ct["cpv"].update(c for c in (r.get("cpv") or []) if c)
        if r.get("won") and r.get("name"):
            names[r["name"].strip()] += 1
    for ct in cts.values():
        ct["eur"] = sum(lo["eur"] for lo in ct["lots"].values() if lo["won"])
    won = [ct for ct in cts.values() if ct["won"]]
    # Bids known to have been lost (a lot, or a whole contract): only then is a success rate more than
    # "it won what it won".
    bid_data = any(not lo["won"] for ct in cts.values() for lo in ct["lots"].values())

    clients: dict[str, dict] = {}
    for ct in won:
        if not ct["authority_id"]:
            continue
        c = clients.setdefault(ct["authority_id"], {"id": ct["authority_id"], "name": ct["authority_name"] or ct["authority_id"], "n": 0, "eur": 0.0})
        c["n"] += 1
        c["eur"] += ct["eur"]
    authorities = sorted(clients.values(), key=lambda c: (-c["eur"], -c["n"], c["name"]))

    burst = sunburst([{"id": ct["id"], "eur": ct["eur"], "cpv": sorted(ct["won_cpv"])} for ct in won])
    if bid_data:   # in each division: of the contracts it took part in, how many it won
        took: dict[str, set] = defaultdict(set)
        for ct in cts.values():
            for d in {c[:2] for c in ct["cpv"] if len(c) >= 2}:
                took[d].add(ct["id"])
        for d in burst["divisions"]:
            d["took_part"] = len(took.get(d["code"], ()))

    def listed(xs):
        xs = sorted(xs, key=lambda c: (c["date"] or ""), reverse=True)[:LIST_MAX]
        return [{"id": c["id"], "title": c["title"], "date": c["date"], "authority_id": c["authority_id"],
                 "authority_name": c["authority_name"], "eur": c["eur"] if c["won"] else None} for c in xs]

    aliases = [n for n, _ in sorted(names.items(), key=lambda x: -x[1])]
    enc = encargos(won)
    name = co.get("canonical_name") or (aliases[0] if aliases else co.get("nif"))
    lost = [ct for ct in cts.values() if not ct["won"]]
    return {
        "kind": "company", "id": co.get("nif"), "name": name, "is_ute": co.get("is_ute"),
        "aliases": [a for a in aliases if a.casefold() != (name or "").casefold()][:5],
        "kpis": {"won": len(won), "awarded": sum(ct["eur"] for ct in won), "took_part": len(cts) if bid_data else None,
                 "authorities": len(authorities)},
        "authorities": authorities[:TOP_COUNTERPARTS], "n_authorities": len(authorities),
        "cpv": burst, "bid_data": bid_data,
        "contracts": {"won": listed(won), "lost": listed(lost), "n_won": len(won), "n_lost": len(lost)},
        "register": {k: co[k] for k in ("invente", "invente_type") if co.get(k)} or None,
        "encargos": enc,
    }


ENCARGO_CHANNEL = "propios"   # Contract.category: the feed of encargos a medios propios (staging/sources.py)


def encargos(won: list[dict]) -> dict | None:
    """Of the contracts a company won, the encargos a medios propios (a public body doing work for the
    administration that owns it, with no bidding): how many, what share, and by administration (the DIR3 root
    of the órgano, else the órgano). None when it has none."""
    enc = [ct for ct in won if ct.get("channel") == ENCARGO_CHANNEL]
    if not enc:
        return None
    by: dict[str, dict] = {}
    for ct in enc:
        name = ct.get("admin") or ct.get("authority_name") or ct.get("authority_id") or "Sin órgano"
        a = by.setdefault(name, {"name": name, "n": 0, "eur": 0.0})
        a["n"] += 1
        a["eur"] += ct["eur"]
    tn, te = len(won), sum(ct["eur"] for ct in won)
    n, eur = len(enc), sum(ct["eur"] for ct in enc)
    return {"n": n, "eur": eur, "share_n": n / tn if tn else 0, "share_eur": eur / te if te else 0,
            "by_admin": _share(sorted(by.values(), key=lambda a: (-a["eur"], -a["n"], a["name"])))}


def rivals_by_bids(rows: list[dict]) -> list[dict]:
    """Head to head, from one row per (rival, lot or contract both took part in) with who won it:
    {nif, name, is_ute, me_won, they_won}. Most lots together first."""
    out: dict[str, dict] = {}
    for r in rows:
        o = out.setdefault(r["nif"], {"id": r["nif"], "name": r.get("name") or r["nif"], "is_ute": r.get("is_ute"),
                                      "together": 0, "me_won": 0, "they_won": 0})
        o["together"] += 1
        o["me_won"] += 1 if r.get("me_won") else 0
        o["they_won"] += 1 if r.get("they_won") else 0
    return sorted(out.values(), key=lambda o: (-o["together"], -o["they_won"], o["name"]))


def rivals_by_similar(nif: str, hits_per_contract: list[list[dict]]) -> list[dict]:
    """Who wins the licitaciones most like this company's: for each of its contracts, the nearest others (by
    their stored vectors), each {adjudicatario_nif, adjudicatario, title, _similarity}. Per rival: how many
    such contracts, their mean similarity, the closest one's title. Its own wins are left out."""
    out: dict[str, dict] = {}
    for hits in hits_per_contract:
        for h in hits:
            other = (h.get("adjudicatario_nif") or "").replace(" ", "").replace("-", "").replace(".", "").upper()
            if not other or other == nif:
                continue
            o = out.setdefault(other, {"id": other, "name": h.get("adjudicatario") or other, "n": 0, "sim": 0.0,
                                       "best": None, "best_sim": -1.0, "best_id": None, "seen": set()})
            hid = h.get("_id") or h.get("syndication_id") or h.get("title")
            if hid in o["seen"]:          # near several of its contracts: one contract still
                continue
            o["seen"].add(hid)
            s = _num(h.get("_similarity"))
            o["n"] += 1
            o["sim"] += s
            if s > o["best_sim"]:
                o["best_sim"], o["best"], o["best_id"] = s, h.get("title"), h.get("_id") or h.get("syndication_id")
    rows = [{"id": o["id"], "name": o["name"], "contracts": o["n"], "similarity": round(o["sim"] / o["n"], 3),
             "example": o["best"], "example_id": o["best_id"]} for o in out.values()]
    return sorted(rows, key=lambda o: (-o["contracts"], -o["similarity"], o["name"]))
