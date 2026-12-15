import io

import pytest
from PIL import Image

from domain.images import MAX_PIXELS, ImageTooLargeError, InvalidImageError, prepare_image, sniff_media_type
from tests.conftest import make_image

MAX_SIDE = 1568


@pytest.mark.parametrize(
    ("fmt", "media_type"),
    [("JPEG", "image/jpeg"), ("PNG", "image/png"), ("WEBP", "image/webp")],
)
def test_sniff_detects_real_formats(fmt, media_type):
    assert sniff_media_type(make_image(fmt)) == media_type


@pytest.mark.parametrize(
    "data",
    [b"", b"GIF89a" + b"\x00" * 20, b"%PDF-1.7", b"RIFF\x00\x00\x00\x00WAVE", b"<svg></svg>", b"\xff\xd8"],
)
def test_sniff_rejects_other_content(data):
    assert sniff_media_type(data) is None


def test_large_image_is_resized_to_long_side():
    prepared = prepare_image(make_image("JPEG", size=(4000, 3000)), "image/jpeg", MAX_SIDE)
    assert max(prepared.width, prepared.height) == MAX_SIDE
    with Image.open(io.BytesIO(prepared.data)) as img:
        assert img.size == (MAX_SIDE, 1176)
        assert img.format == "JPEG"


def test_portrait_png_keeps_aspect_ratio():
    prepared = prepare_image(make_image("PNG", size=(1000, 3000)), "image/png", MAX_SIDE)
    assert (prepared.width, prepared.height) == (523, MAX_SIDE)


def test_small_image_is_not_upscaled_and_flagged():
    prepared = prepare_image(make_image("WEBP", size=(320, 240)), "image/webp", MAX_SIDE)
    assert (prepared.width, prepared.height) == (320, 240)
    assert "low_resolution" in prepared.quality_issues


def test_dark_image_is_flagged():
    prepared = prepare_image(make_image(color=(5, 5, 5)), "image/jpeg", MAX_SIDE)
    assert "too_dark" in prepared.quality_issues


def test_good_image_has_no_issues():
    assert prepare_image(make_image(), "image/jpeg", MAX_SIDE).quality_issues == ()


def test_exif_is_stripped_and_orientation_applied():
    exif = Image.Exif()
    exif[0x0112] = 6
    exif[0x010F] = "PhoneMaker"
    data = make_image("JPEG", size=(800, 600), exif=exif.tobytes())
    prepared = prepare_image(data, "image/jpeg", MAX_SIDE)
    assert (prepared.width, prepared.height) == (600, 800)
    with Image.open(io.BytesIO(prepared.data)) as img:
        assert not img.getexif()


def test_transparent_png_keeps_alpha():
    prepared = prepare_image(make_image("PNG", mode="RGBA", color=(200, 0, 0, 128)), "image/png", MAX_SIDE)
    with Image.open(io.BytesIO(prepared.data)) as img:
        assert img.mode == "RGBA"


@pytest.mark.parametrize("mode", ["L", "P", "CMYK", "I;16"])
def test_unusual_modes_are_converted(mode):
    fmt = "JPEG" if mode == "CMYK" else "PNG"
    media_type = "image/jpeg" if fmt == "JPEG" else "image/png"
    prepared = prepare_image(make_image(fmt, mode=mode, color=0), media_type, MAX_SIDE)
    with Image.open(io.BytesIO(prepared.data)) as img:
        assert img.mode in ("RGB", "RGBA")


def test_sha256_is_computed_on_original_bytes():
    data = make_image()
    a = prepare_image(data, "image/jpeg", MAX_SIDE)
    b = prepare_image(data, "image/jpeg", MAX_SIDE)
    assert a.sha256 == b.sha256
    assert len(a.sha256) == 64


@pytest.mark.parametrize(("fmt", "media_type"), [("PNG", "image/png"), ("WEBP", "image/webp")])
def test_too_many_pixels_is_rejected_before_decoding(fmt, media_type):
    side = int(MAX_PIXELS[media_type] ** 0.5) + 1
    data = make_image(fmt, size=(side, side), mode="L", color=0)
    with pytest.raises(ImageTooLargeError) as exc:
        prepare_image(data, media_type, MAX_SIDE)
    assert exc.value.max_pixels == MAX_PIXELS[media_type]


def test_pixel_limits_are_stricter_for_formats_without_draft_decoding():
    assert MAX_PIXELS["image/webp"] < MAX_PIXELS["image/png"] < MAX_PIXELS["image/jpeg"]


@pytest.mark.parametrize(
    ("data", "media_type"),
    [
        (b"\xff\xd8\xff\xe0" + b"\x00" * 100, "image/jpeg"),
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * 100, "image/png"),
        (make_image("PNG"), "image/jpeg"),
        (make_image()[:200], "image/jpeg"),
        (make_image(), "image/gif"),
    ],
)
def test_broken_images_raise(data, media_type):
    with pytest.raises(InvalidImageError):
        prepare_image(data, media_type, MAX_SIDE)
