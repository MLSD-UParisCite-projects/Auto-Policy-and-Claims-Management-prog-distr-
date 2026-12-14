from typing import Optional


def make_etag(version: int) -> str:
    return f'"{version}"'


def parse_if_match(header: str) -> Optional[list[str]]:
    tags = [t.strip() for t in header.split(",") if t.strip()]
    if any(t == "*" for t in tags):
        return None
    return [t.removeprefix("W/").strip('"') for t in tags]


def if_match_allows(header: str, version: int) -> bool:
    tags = parse_if_match(header)
    return tags is None or str(version) in tags
