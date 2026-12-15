import os
import tempfile
from pathlib import Path
from typing import Optional

EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


class PhotoStore:
    def __init__(self, root: Path) -> None:
        self.root = Path(root)

    def ensure_ready(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)

    def relative_path(self, sha256: str, media_type: str) -> str:
        return f"{sha256[:2]}/{sha256}.{EXTENSIONS[media_type]}"

    def save(self, sha256: str, media_type: str, data: bytes) -> str:
        relative = self.relative_path(sha256, media_type)
        target = self.root / relative
        if target.exists():
            return relative
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".upload-")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return relative

    def resolve(self, relative: str) -> Optional[Path]:
        root = self.root.resolve()
        path = (root / relative).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            return None
        return path

    def is_writable(self) -> bool:
        return self.root.is_dir() and os.access(self.root, os.W_OK)
