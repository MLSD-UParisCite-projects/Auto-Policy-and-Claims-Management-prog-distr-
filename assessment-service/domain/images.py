import hashlib
import io
from dataclasses import dataclass
from typing import Optional, Tuple

from PIL import Image, ImageOps, ImageStat, UnidentifiedImageError

PIL_FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
MAX_PIXELS = {"image/jpeg": 50_000_000, "image/png": 24_000_000, "image/webp": 16_000_000}
LOW_RESOLUTION_SIDE = 640
DARK_LUMINANCE = 40


class InvalidImageError(ValueError):
    pass


class ImageTooLargeError(InvalidImageError):
    def __init__(self, max_pixels: int) -> None:
        super().__init__("image has too many pixels")
        self.max_pixels = max_pixels


@dataclass(frozen=True)
class PreparedImage:
    data: bytes
    media_type: str
    width: int
    height: int
    sha256: str
    quality_issues: Tuple[str, ...]


def sniff_media_type(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _flatten(img: Image.Image, media_type: str) -> Image.Image:
    has_alpha = img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info)
    if has_alpha and media_type != "image/jpeg":
        return img.convert("RGBA")
    return img.convert("RGB")


def _quality_issues(img: Image.Image, original_size: Tuple[int, int]) -> Tuple[str, ...]:
    issues = []
    if max(original_size) < LOW_RESOLUTION_SIDE:
        issues.append("low_resolution")
    if ImageStat.Stat(img.convert("L")).mean[0] < DARK_LUMINANCE:
        issues.append("too_dark")
    return tuple(issues)


def prepare_image(data: bytes, media_type: str, max_side: int) -> PreparedImage:
    pil_format = PIL_FORMATS.get(media_type)
    if pil_format is None:
        raise InvalidImageError("unsupported media type")
    try:
        with Image.open(io.BytesIO(data), formats=[pil_format]) as source:
            original_size = source.size
            if source.width * source.height > MAX_PIXELS[media_type]:
                raise ImageTooLargeError(MAX_PIXELS[media_type])
            if pil_format == "JPEG":
                source.draft("RGB", (max_side, max_side))
            source.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            img = _flatten(ImageOps.exif_transpose(source), media_type)
            out = io.BytesIO()
            if pil_format == "PNG":
                img.save(out, format=pil_format)
            else:
                img.save(out, format=pil_format, quality=85)
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidImageError("image cannot be decoded") from exc
    return PreparedImage(
        data=out.getvalue(),
        media_type=media_type,
        width=img.width,
        height=img.height,
        sha256=hashlib.sha256(data).hexdigest(),
        quality_issues=_quality_issues(img, original_size),
    )
