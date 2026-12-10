"""OpenStreetMap playgrounds: which ones the map leaves out.

The map shows playgrounds anyone may use for free. An OSM playground that is private, for
customers, indoors or charges a fee is kept in the data with status "excluded", which
docs/data.md describes. pg import-legacy applies the rule, and OSM sync will too.
"""

from collections.abc import Mapping

# access values that keep the public out. permissive, yes and no tag at all stay.
NOT_PUBLIC = frozenset({"private", "customers", "no", "residents", "students", "permit"})


def left_out(tags: Mapping[str, str | None]) -> str | None:
    """Why the map leaves out an OSM playground with these tags, as the tag that decides
    it, such as "access=private", or None when the map shows it."""
    access = tags.get("access")
    if access in NOT_PUBLIC:
        return f"access={access}"
    indoor = tags.get("indoor")
    if indoor is not None and indoor != "no":
        return f"indoor={indoor}"
    if tags.get("location") == "indoor":
        return "location=indoor"
    if tags.get("fee") == "yes":
        return "fee=yes"
    return None
