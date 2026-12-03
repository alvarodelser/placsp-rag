"""data/documents.duckdb: which documents were fetched and the text kept of them; the bids parsed from it.

The PDFs are not kept. Identity numbers of individuals are removed from the text before it is stored.
`export` writes the tables people read (data/documents/*.parquet), so reading them never needs the
database, which one process at a time can write.
"""
import os
import re

import duckdb

from placsp.core.nif import is_person

SCHEMA = """
CREATE TABLE IF NOT EXISTS doc (
    key VARCHAR PRIMARY KEY, entry_id VARCHAR, kind VARCHAR, url VARCHAR, doc_date VARCHAR, status VARCHAR,
    attempts INTEGER, error VARCHAR, fmt VARCHAR, bytes BIGINT, pages INTEGER, fetched_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS award_text (key VARCHAR PRIMARY KEY, entry_id VARCHAR, text VARCHAR, tables VARCHAR, parsed VARCHAR);
CREATE TABLE IF NOT EXISTS pliego_text (
    key VARCHAR PRIMARY KEY, entry_id VARCHAR, kind VARCHAR, objeto VARCHAR, opening VARCHAR, chars BIGINT, pages INTEGER,
    version VARCHAR);
CREATE TABLE IF NOT EXISTS award (
    key VARCHAR PRIMARY KEY, entry_id VARCHAR, status VARCHAR, bids_received DOUBLE, bidders INTEGER, complete BOOLEAN);
CREATE TABLE IF NOT EXISTS bid (
    key VARCHAR, entry_id VARCHAR, idx INTEGER, name VARCHAR, nif VARCHAR, lot_id VARCHAR, outcome VARCHAR, price DOUBLE,
    score DOUBLE, rank INTEGER, evidence VARCHAR[], members VARCHAR[], detail VARCHAR);
CREATE TABLE IF NOT EXISTS cutoff (kind VARCHAR PRIMARY KEY, day VARCHAR, reason VARCHAR, checked_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS graph_state (entry_id VARCHAR PRIMARY KEY, fp VARCHAR, loaded_at TIMESTAMPTZ);
"""
_PERSON = re.compile(r"(?<![0-9A-Za-z])((?:[XYZ][\-.]?)?)(\d{1,2}[. ]?\d{3}[. ]?\d{3}|\d{7,8})[ \-.]{0,3}([A-Za-z])(?![0-9A-Za-z])")


def redact(text: str) -> str:
    """Without the DNI and NIE numbers in it (those whose check letter is right)."""
    def sub(m):
        n = (m.group(1)[:1] + re.sub(r"\D", "", m.group(2))).upper()
        n = n.zfill(8) + m.group(3).upper()
        return "[DNI]" if is_person(n) else m.group(0)
    return _PERSON.sub(sub, text)


class Busy(Exception):
    """Another process is writing the database."""


def connect(data_dir: str):
    try:
        con = duckdb.connect(os.path.join(data_dir, "documents.duckdb"))
    except duckdb.IOException as exc:
        if "lock" in str(exc).lower():
            raise Busy(str(exc)) from exc
        raise
    con.execute(SCHEMA)
    return con


def export(con, data_dir: str) -> dict:
    out = os.path.join(data_dir, "documents")
    os.makedirs(out, exist_ok=True)
    tables = {
        "pliego_text": "SELECT t.*, d.doc_date, d.url, d.fetched_at FROM pliego_text t JOIN doc d USING (key) ORDER BY entry_id, kind",
        "award": "SELECT a.*, d.doc_date, d.url FROM award a JOIN doc d USING (key) ORDER BY entry_id",
        "bid": "SELECT b.*, a.status AS award_status FROM bid b JOIN award a USING (key) ORDER BY b.entry_id, b.key, b.idx",
    }
    n = {}
    for name, sql in tables.items():
        path = os.path.join(out, name + ".parquet")
        con.execute(f"COPY ({sql}) TO '{path}.tmp' (FORMAT parquet, COMPRESSION zstd)")
        os.replace(path + ".tmp", path)
        n[name] = con.execute(f"SELECT count(*) FROM {name}").fetchone()[0]
    return n
