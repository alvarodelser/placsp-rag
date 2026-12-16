"""Random register links to check by hand (spec 2026-12-01, §9): one CSV per rule, the feed's name
next to the register's. Mark the `ok` column y/n; a name rule under 95% right is disabled.

    python scripts/sample_register_links.py [data_dir] [out_dir] [per_rule]
"""
import os
import sys

import duckdb

from placsp.staging.registers import registers_dir

SAMPLES = {"dir3_name": ("dir3", "name", 100), "dir3_name_core": ("dir3", "name_core", 100),
           "invente_name": ("invente", "name", 100), "dir3_parent": ("dir3", "parent", 100),
           "invente_nif": ("invente", "nif", 50), "dir3_nif": ("dir3", "nif", 50)}


def main(data_dir="data", out_dir="register_samples", per_rule=None):
    os.makedirs(out_dir, exist_ok=True)
    cur = lambda t: f"read_parquet('{os.path.join(data_dir, 'current', t + '.parquet')}')"
    reg = registers_dir(data_dir)
    con = duckdb.connect()
    con.execute("SELECT setseed(0.42)")
    for name, (register, method, n) in SAMPLES.items():
        n = int(per_rule or n)
        target = (f"""LEFT JOIN read_parquet('{reg}/public_unit.parquet') t ON t.dir3 = r.code
                      LEFT JOIN read_parquet('{reg}/public_unit.parquet') root ON root.dir3 = t.root"""
                  if register == "dir3" else
                  f"LEFT JOIN read_parquet('{reg}/public_entity.parquet') t ON t.invente = r.code")
        extra = "root.name AS register_root," if register == "dir3" else "t.type_code AS invente_type,"
        path = os.path.join(out_dir, f"{name}.csv")
        con.execute(f"""
            COPY (SELECT '' AS ok, a.name AS feed_name, array_to_string(a.parent_names, ' | ') AS feed_parents,
                         a.nif AS feed_nif, r.code, t.name AS register_name, {extra} t.nif AS register_nif,
                         a.tenders, a.authority_key
                  FROM {cur('authority_register')} r JOIN {cur('authority')} a USING (authority_key) {target}
                  WHERE r.register = '{register}' AND r.method = '{method}' AND r.status = 'linked'
                  ORDER BY random() LIMIT {n})
            TO '{path}' (HEADER, DELIMITER ',')""")
        print(path)


if __name__ == "__main__":
    main(*sys.argv[1:])
