import json
import os
import sys
from pathlib import Path

os.environ.setdefault("GRPC_ENABLED", "false")
os.environ.setdefault("EVENTS_ENABLED", "false")

from main import app  # noqa: E402

OUTPUT = Path(__file__).resolve().parent.parent / "openapi.json"


def render() -> str:
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def main() -> int:
    content = render()
    if "--check" in sys.argv:
        if not OUTPUT.exists() or OUTPUT.read_text() != content:
            print(f"{OUTPUT.name} is out of date: run python -m scripts.export_openapi", file=sys.stderr)
            return 1
        return 0
    OUTPUT.write_text(content)
    print(f"wrote {OUTPUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
