"""Spanish tax ids: cleaning and check character (DNI, NIE, and the NIF of legal entities)."""
import re

_DNI = "TRWAGMYFPDXBNJZSQVHLCKE"
_CTRL = "JABCDEFGHI"
_ENTITY = re.compile(r"[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]")


def clean(s: str | None) -> str | None:
    """Upper-case letters and digits, without the ES country prefix or the zeros PLACSP pads with
    (ES000A10886539)."""
    out = re.sub(r"[^0-9A-Z]", "", (s or "").upper())
    m = re.fullmatch(r"ES0*([A-Z]\d{7}[0-9A-Z]|\d{8}[A-Z])", out)
    return (m.group(1) if m else out) or None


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
