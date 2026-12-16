"""Spanish tax ids: cleaning and check character (DNI, NIE, and the NIF of legal entities)."""
import re

_DNI = "TRWAGMYFPDXBNJZSQVHLCKE"
_CTRL = "JABCDEFGHI"
_ENTITY = re.compile(r"[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]")


_PADDED = re.compile(r"([A-Z])0(\d{7}[0-9A-Z])|0(\d{8}[A-Z])")


def clean(s: str | None) -> str | None:
    """Upper-case letters and digits, without the ES country prefix or the zeros PLACSP pads with
    (ES000A10886539). An invalid id one character too long loses the zero after its letter, or before
    a DNI (A080641780, 018022297A), if that gives a valid one: a zero elsewhere would pass the check
    by chance one time in ten, so only that position is tried."""
    out = re.sub(r"[^0-9A-Z]", "", (s or "").upper())
    m = re.fullmatch(r"ES0*([A-Z]\d{7}[0-9A-Z]|\d{8}[A-Z])", out)
    out = m.group(1) if m else out
    if not is_valid(out) and (m := _PADDED.fullmatch(out)):
        shorter = "".join(g for g in m.groups() if g)
        if is_valid(shorter):
            return shorter
    return out or None


def is_valid(nif: str | None) -> bool:
    """A cleaned id with a right check character: legal entity, DNI or NIE."""
    return is_entity(nif) or is_person(nif)


def is_entity(nif: str | None) -> bool:
    """A legal entity's NIF (company, association, UTE, public body...) with a right check character."""
    if not nif or not _ENTITY.fullmatch(nif):
        return False
    odd = sum(sum(divmod(int(d) * 2, 10)) for d in nif[1:8:2])
    c = (10 - (odd + sum(int(d) for d in nif[2:8:2])) % 10) % 10
    if nif[0] in "ABEH":
        return nif[8] == str(c)
    if nif[0] in "NPQRSW":
        return nif[8] == _CTRL[c]
    return nif[8] in (str(c), _CTRL[c])


def is_person(nif: str | None) -> bool:
    """A DNI or NIE with a right check letter."""
    if not nif or not re.fullmatch(r"[0-9XYZ]\d{7}[A-Z]", nif):
        return False
    n = nif[:8].replace("X", "0", 1).replace("Y", "1", 1).replace("Z", "2", 1) if nif[0] in "XYZ" else nif[:8]
    return nif[8] == _DNI[int(n) % 23]
