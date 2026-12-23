import argparse
import json
import sys
from pathlib import Path

from openapi_spec_validator import validate

from main import app

OUT_PATH = Path(__file__).resolve().parent.parent / "openapi.json"


def main() -> int:
    parser = argparse.ArgumentParser(description="Exporte et valide api-gateway/openapi.json pour Orval.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Vérifie que api-gateway/openapi.json est valide et à jour sans l'écraser.",
    )
    args = parser.parse_args()

    spec = app.openapi()
    validate(spec)
    rendered = json.dumps(spec, indent=2, sort_keys=True, ensure_ascii=False) + "\n"

    if args.check:
        if not OUT_PATH.exists():
            print(f"ERROR: {OUT_PATH} is missing. Run `python -m scripts.export_openapi`.", file=sys.stderr)
            return 1
        current = OUT_PATH.read_text(encoding="utf-8")
        if current != rendered:
            print(
                f"ERROR: {OUT_PATH} is out of date. Re-run `python -m scripts.export_openapi` and commit it.",
                file=sys.stderr,
            )
            return 1
        print(f"OK: {OUT_PATH} is valid OpenAPI and up to date.")
        return 0

    OUT_PATH.write_text(rendered, encoding="utf-8")
    print(f"Exported and validated {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
