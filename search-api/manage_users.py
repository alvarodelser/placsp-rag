"""Who may use the app (invite-only): the allowed emails, and the accounts made from them.

  python manage_users.py allow EMAIL [CIF] [NOTE]
                                              let EMAIL create an account (and sign in); with CIF, the
                                              account gets it (locked, not shown at sign-up)
  python manage_users.py remove EMAIL         take EMAIL off the list: no sign-in, no new tokens
  python manage_users.py reset EMAIL          forgotten password: delete EMAIL's account (saved items and
                                              history too) and keep it allowed, so they register again
  python manage_users.py list                 the allowed emails, whether each has registered, and the
                                              accounts not on the list (no access until allowed)

Company codes: whoever signs up with one gets its CIF (locked) and access, while seats remain.
  python manage_users.py code new CIF [SEATS] [NOTE]   make a code for CIF (5 seats by default); prints it
                                                       and its invite link (APP_URL/?invitacion=CODE)
  python manage_users.py code list                     every code: CIF, seats used, state, note, members
  python manage_users.py code seats CODE N             change how many people can sign up with CODE
  python manage_users.py code revoke CODE              no more sign-ups with CODE (its members keep access;
                                                       `remove EMAIL` takes one out)
  python manage_users.py cif EMAIL CIF|-               set (or, with -, clear) an account's CIF

Reads the same database as the API (USERS_DB, default users.db). In the container:
  docker compose exec placsp-search-api python manage_users.py allow persona@ejemplo.es
"""
import os
import sys

import nl_filter
import users


def invite_link(code: str) -> str:
    base = os.getenv("APP_URL", "").rstrip("/")
    return f"{base}/?invitacion={code}" if base else f"<APP_URL>/?invitacion={code}  (set APP_URL to get the full link)"


def code_cmd(conn, args: list[str]) -> int:
    sub = args[0] if args else ""
    if sub == "new" and len(args) >= 2:
        nif = args[1].strip().upper()
        if not nl_filter.NIF.fullmatch(nif):
            print(f"not a CIF/NIF: {nif}")
            return 2
        seats = int(args[2]) if len(args) >= 3 and args[2].isdigit() else 5
        note = " ".join(args[3:] if len(args) >= 3 and args[2].isdigit() else args[2:]) or None
        code = users.new_code(conn, nif, seats, note)
        print(f"{code}   CIF {nif} · {seats} seats{'  · ' + note if note else ''}")
        print(f"invite link: {invite_link(code)}")
    elif sub == "list":
        rows = users.list_codes(conn)
        for r in rows:
            state = "revoked " + r["revoked_at"][:10] if r["revoked_at"] else "active"
            print(f"{r['code']}  {r['company_nif']:10} {r['used']}/{r['seats']} seats  {state}{'  · ' + r['note'] if r['note'] else ''}")
            for m in conn.execute("SELECT email, is_active FROM users WHERE signup_code = ? ORDER BY email", (r["code"],)):
                print(f"    {m['email']}{'' if m['is_active'] else '  (removed)'}")
        print(f"{len(rows)} codes")
    elif sub == "seats" and len(args) == 3 and args[2].isdigit():
        print(("seats set: " if users.set_code_seats(conn, args[1], int(args[2])) else "no such code: ") + users.normalize_code(args[1]))
    elif sub == "revoke" and len(args) == 2:
        print(("revoked: " if users.revoke_code(conn, args[1]) else "no such active code: ") + users.normalize_code(args[1]))
    else:
        print(__doc__.strip())
        return 2
    return 0


def main(argv: list[str]) -> int:
    if len(argv) >= 2 and argv[1] in ("code", "cif"):
        conn = users.connect(os.getenv("USERS_DB", "users.db"))
        try:
            if argv[1] == "code":
                return code_cmd(conn, argv[2:])
            if len(argv) != 4:
                print(__doc__.strip())
                return 2
            nif = None if argv[3] == "-" else argv[3].strip().upper()
            if nif and not nl_filter.NIF.fullmatch(nif):
                print(f"not a CIF/NIF: {nif}")
                return 2
            ok = users.set_company_nif(conn, argv[2], nif)
            print((f"CIF {'cleared' if nif is None else 'set to ' + nif}: " if ok else "no account: ") + argv[2].strip().lower())
            return 0 if ok else 1
        finally:
            conn.close()
    if len(argv) < 2 or argv[1] not in ("allow", "remove", "reset", "list") or (argv[1] != "list" and len(argv) < 3):
        print(__doc__.strip())
        return 2
    conn = users.connect(os.getenv("USERS_DB", "users.db"))
    try:
        cmd = argv[1]
        if cmd == "allow":
            email = argv[2].strip().lower()
            if "@" not in email:
                print(f"not an email: {email}")
                return 2
            rest = argv[3:]
            nif = rest[0].strip().upper() if rest and nl_filter.NIF.fullmatch(rest[0].strip().upper()) else None
            note = " ".join(rest[1:] if nif else rest) or None
            users.allow_email(conn, email, note, nif)
            print(f"allowed: {email}{'  · CIF ' + nif if nif else ''}")
        elif cmd == "reset":
            email = argv[2].strip().lower()
            deleted = users.delete_user(conn, email)
            users.allow_email(conn, email)
            print(("account deleted, " if deleted else "no account, ") + f"allowed to register: {email}")
        elif cmd == "remove":
            print(("removed: " if users.disallow_email(conn, argv[2]) else "was not on the list: ") + argv[2].strip().lower())
        else:
            rows = users.list_allowed(conn)
            for r in rows:
                state = f"registered {r['registered_at'][:10]} as {r['display_name']}" if r["registered_at"] else "not registered yet"
                print(f"{r['email']:40} {state}{'  · CIF ' + r['company_nif'] if r['company_nif'] else ''}{'  · ' + r['note'] if r['note'] else ''}")
            print(f"{len(rows)} allowed")
            outside = conn.execute("SELECT email, display_name FROM users WHERE email NOT IN"
                                   " (SELECT email FROM allowed_emails) AND signup_code IS NULL ORDER BY email").fetchall()
            n_code = conn.execute("SELECT COUNT(*) FROM users WHERE signup_code IS NOT NULL AND is_active = 1").fetchone()[0]
            if n_code:
                print(f"{n_code} more came in with a company code (see: code list)")
            if outside:
                print(f"\n{len(outside)} accounts without access (allow them to let them back in):")
                for r in outside:
                    print(f"  {r['email']:38} {r['display_name']}")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
