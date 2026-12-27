"""
Church exterior photograph — review candidate preparation (v2).

Review material only: nothing here touches `public/images/people/`. The live
asset is verified by hash before and after this script runs.

Candidates produced into docs/reviews/exterior/:

  church-premises-bright-candidate.webp        the ORIGINAL night photograph,
                                               re-graded to be as bright,
                                               clean and attractive as an
                                               honest photographic pass allows
                                               (the previous candidate's cast
                                               and smear corrected)
  church-premises-sunny-candidate.webp         the owner-supplied genuine
                                               daylight photograph of the
                                               premises, professionally
                                               polished
  church-premises-sunny-candidate-480w.webp    480px-wide version of the same
  before-after-church-premises-v2.jpg          the review sheet

No generative fill, no element added/removed/moved, no sky replacement, no
upscaling, no crop of the source content.
"""

from PIL import Image, ImageEnhance, ImageFilter, ImageOps, ImageDraw
import numpy as np
import hashlib
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]
EXT = ROOT / "docs" / "reviews" / "exterior"
PUBLIC = ROOT / "public" / "images" / "people" / "church-premises.webp"
SUNNY_SRC = pathlib.Path("/tmp/arena-coding-uploads/WhatsApp Image 2026-12-27 at 13.02.45.jpeg")

ORIGINAL_SHA = "88397eebc9ec2884"


def sha(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stats(im: Image.Image) -> dict:
    y = np.asarray(im.convert("L"), dtype=np.float64) / 255.0
    return {
        "mean": float(y.mean()),
        "median": float(np.median(y)),
        "shadow_share": float((y < 0.15).mean() * 100),
        "clip": float((y > 0.98).mean() * 100),
    }


# --------------------------------------------------------------------------
# Candidate B — the night original, re-graded bright and clean.
# --------------------------------------------------------------------------
def edge_mask(y: np.ndarray, dilate: int = 3) -> np.ndarray:
    """
    1.0 where structure lives (keep sharp), 0.0 in flat areas (denoise).

    The gradient is measured on a *blurred* copy of the luminance so phone
    grain — which is one-pixel-scale structure everywhere — does not count as
    edges; only real features (roof line, brick courses, the car, the person)
    do.
    """
    y_blur = np.asarray(
        Image.fromarray((y * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)),
        dtype=np.float64,
    ) / 255.0
    gy = np.abs(np.diff(y_blur, axis=0, prepend=y_blur[:1]))
    gx = np.abs(np.diff(y_blur, axis=1, prepend=y_blur[:, :1]))
    grad = np.hypot(gx, gy)
    mask = np.clip((grad - 0.015) / 0.045, 0, 1)
    m = Image.fromarray((mask * 255).astype(np.uint8))
    m = m.filter(ImageFilter.MaxFilter(dilate * 2 + 1))
    m = m.filter(ImageFilter.GaussianBlur(1.5))
    return np.asarray(m, dtype=np.float64) / 255.0


def tone_curve(x: np.ndarray) -> np.ndarray:
    """
    The grade that opens the night frame: black-point lift, strong midtone
    gain, soft highlight shoulder. Control points chosen against the original
    histogram so the forecourt, the car and the wall all read, while the sky
    stays a night sky and the floodlit wall keeps its snap.
    """
    xs = np.array([0.00, 0.04, 0.12, 0.25, 0.42, 0.60, 0.80, 1.00])
    ys = np.array([0.030, 0.150, 0.360, 0.590, 0.775, 0.880, 0.945, 0.990])
    return np.interp(x, xs, ys)


def bright_night_candidate(src: Image.Image) -> Image.Image:
    im = src.convert("RGB")
    arr = np.asarray(im, dtype=np.float64) / 255.0

    # --- 1. chroma denoise -------------------------------------------------
    # Colour noise lives in the shadows of a phone night shot; it is what
    # turned the previous candidate purple. Median the chroma channels only.
    ycbcr = np.asarray(im.convert("YCbCr"), dtype=np.float64)
    Y, Cb, Cr = ycbcr[..., 0], ycbcr[..., 1], ycbcr[..., 2]
    cb_im = Image.fromarray(Cb.astype(np.uint8)).filter(ImageFilter.MedianFilter(9))
    cr_im = Image.fromarray(Cr.astype(np.uint8)).filter(ImageFilter.MedianFilter(9))
    Cb_c, Cr_c = np.asarray(cb_im, dtype=np.float64), np.asarray(cr_im, dtype=np.float64)
    # In the darkest regions pull the chroma toward neutral as well, so no
    # residual tint can amplify when the shadows lift.
    lum01 = Y / 255.0
    dark = np.clip((0.35 - lum01) / 0.35, 0, 1)
    neutral_cb, neutral_cr = 128.0, 128.0
    Cb2 = Cb_c * (1 - dark * 0.5) + neutral_cb * dark * 0.5
    Cr2 = Cr_c * (1 - dark * 0.5) + neutral_cr * dark * 0.5

    # --- 2. luminance denoise, two-scale and edge-aware ---------------------
    # Phone night grain is strong, so flat areas get a median filter (which
    # removes speckle outright rather than averaging it into mush) and deep
    # dark areas an even stronger one, while structure keeps its detail.
    y01 = Y / 255.0
    emask = edge_mask(y01)
    Y_img = Image.fromarray(Y.astype(np.uint8))
    fine = np.asarray(Y_img.filter(ImageFilter.GaussianBlur(1.2)), dtype=np.float64)
    med = np.asarray(Y_img.filter(ImageFilter.MedianFilter(9)), dtype=np.float64)
    flatness = np.clip(1.0 - emask * 2.4, 0, 1)      # 1.0 away from structure
    Y2 = fine * (1 - flatness) + med * flatness
    # Where the frame is genuinely dark and flat, medians with a wider window.
    deep = np.clip((0.32 - y01) / 0.32, 0, 1) * flatness
    med9 = np.asarray(Y_img.filter(ImageFilter.MedianFilter(13)), dtype=np.float64)
    Y2 = Y2 * (1 - deep * 0.92) + med9 * deep * 0.92
    Y2 = np.clip(Y2, 0, 255)

    # Rebuild the RGB image from the denoised YCbCr planes. The planes must be
    # merged in "YCbCr" mode and *then* converted — merging them straight into
    # "RGB" would reinterpret the chroma planes as colour channels and wreck
    # every hue (the teal version of this candidate).
    work = Image.merge(
        "YCbCr",
        [
            Image.fromarray(np.clip(Y2, 0, 255).astype(np.uint8)),
            Image.fromarray(np.clip(Cb2, 0, 255).astype(np.uint8)),
            Image.fromarray(np.clip(Cr2, 0, 255).astype(np.uint8)),
        ],
    ).convert("RGB")

    # --- 2b. RGB speckle pass on the flat, dark ground -----------------------
    # What is left after the YCbCr pass is joint colour+lay speckle: the green
    # and pink dots in the forecourt. A per-channel median blended in only
    # where there is no real structure (and more strongly towards the bottom
    # of the frame, which is all forecourt) removes it without touching the
    # building.
    w, h = work.size
    arr = np.asarray(work, dtype=np.float64)
    med_rgb = np.asarray(work.filter(ImageFilter.MedianFilter(7)), dtype=np.float64)
    row = np.linspace(0.0, 1.0, h)[:, None]
    ground = np.clip((row - 0.40) / 0.35, 0, 1)          # stronger to the bottom
    weight = np.clip(flatness * 1.35, 0, 1) * (0.55 + 0.45 * ground)
    arr = arr * (1 - weight[..., None]) + med_rgb * weight[..., None]
    work = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    # --- 3. the grade -------------------------------------------------------
    arr = np.asarray(work, dtype=np.float64) / 255.0
    graded = tone_curve(arr)

    # --- 4. cast control ----------------------------------------------------
    # Warm the midtones toward the sunny reference's daylight warmth (the
    # floodlit wall should read as rendered plaster over brick, not violet),
    # and keep the lifted shadows neutral.
    lum = graded.mean(axis=-1)
    mid = np.clip((lum - 0.18) / 0.5, 0, 1)
    shadow = np.clip((0.30 - lum) / 0.30, 0, 1)
    graded[..., 0] += 0.015 * mid          # a touch of red into the lit wall
    graded[..., 2] -= 0.022 * mid          # pull the blue/violet back
    # shadows: a tiny blue lift, enough to feel like evening air, not purple
    graded[..., 2] += 0.010 * shadow
    graded = np.clip(graded, 0, 1)

    out = Image.fromarray((graded * 255).astype(np.uint8))

    # --- 5. chroma restoration + clarity + edge-masked sharpening -----------
    out = ImageEnhance.Color(out).enhance(1.12)
    # Local contrast at a wide radius puts body back into the wall and roof;
    # the threshold keeps low-amplitude grain out of the response.
    out = out.filter(ImageFilter.UnsharpMask(radius=14, percent=42, threshold=6))
    # Detail sharpening only where structure lives — sharpening the sky and
    # the forecourt would amplify exactly the grain the denoise removed.
    sharp = out.filter(ImageFilter.UnsharpMask(radius=2.0, percent=150, threshold=3))
    smask = np.clip(emask * 1.6, 0, 1)[..., None]
    base = np.asarray(out, dtype=np.float64)
    detail = np.asarray(sharp, dtype=np.float64)
    merged = base * (1 - smask) + detail * smask
    out = Image.fromarray(np.clip(merged, 0, 255).astype(np.uint8))
    return out


# --------------------------------------------------------------------------
# Candidate A — the owner-supplied daylight photograph, polished.
# --------------------------------------------------------------------------
def sunny_candidate(src: Image.Image) -> Image.Image:
    im = src.convert("RGB")
    # Gentle global polish only — the photograph is already well exposed.
    im = ImageEnhance.Brightness(im).enhance(1.03)
    im = ImageEnhance.Contrast(im).enhance(1.05)
    im = ImageEnhance.Color(im).enhance(1.07)
    # Clarity then edge sharpening, exactly as the night pass, milder.
    im = im.filter(ImageFilter.UnsharpMask(radius=16, percent=38, threshold=4))
    im = im.filter(ImageFilter.UnsharpMask(radius=2.2, percent=120, threshold=3))
    return im


# --------------------------------------------------------------------------
# Review sheet + placement crops
# --------------------------------------------------------------------------
def cover_crop(im: Image.Image, frame_w: int, frame_h: int) -> Image.Image:
    """The gallery cell's object-cover geometry, centred — same as the component."""
    sw, sh = im.size
    scale = max(frame_w / sw, frame_h / sh)
    nw, nh = round(sw * scale), round(sh * scale)
    im2 = im.resize((nw, nh), Image.LANCZOS)
    left = (nw - frame_w) // 2
    top = (nh - frame_h) // 2
    return im2.crop((left, top, left + frame_w, top + frame_h))


def label(draw, xy, text):
    draw.text((xy[0] + 2, xy[1] + 2), text, fill=(255, 255, 255))
    draw.text(xy, text, fill=(10, 14, 26))


def main():
    # The original must be exactly the asset that is live, before and after.
    before = sha(PUBLIC)
    assert before.startswith(ORIGINAL_SHA), f"live asset hash changed: {before}"

    original = Image.open(PUBLIC)
    previous = Image.open(EXT / "church-premises-enhanced-candidate.webp")
    sunny_src = Image.open(SUNNY_SRC)

    bright = bright_night_candidate(original)
    sunny = sunny_candidate(sunny_src)

    o_stats, p_stats, b_stats, s_stats = (
        stats(original), stats(previous), stats(bright), stats(sunny)
    )

    bright.save(EXT / "church-premises-bright-candidate.webp", quality=86, method=6)
    sunny.save(EXT / "church-premises-sunny-candidate.webp", quality=88, method=6)
    sunny.resize((480, round(sunny.height * 480 / sunny.width)), Image.LANCZOS).save(
        EXT / "church-premises-sunny-candidate-480w.webp", quality=84, method=6
    )

    # ---- the sheet ---------------------------------------------------------
    pad, col_h = 18, 400
    def at_h(im, h):
        return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)

    fulls = [
        (at_h(original, col_h), "ORIGINAL — live asset (night)"),
        (at_h(previous, col_h), "Previous candidate v1 (night lift)"),
        (at_h(bright, col_h), "NEW bright candidate (same night photo)"),
        (at_h(sunny, col_h), "NEW sunny candidate (genuine day photo)"),
    ]
    row_w = sum(im.width for im, _ in fulls) + pad * (len(fulls) + 1)
    row_h = col_h + 26

    # 1:1 details: doorway band of the night frames, door band of the day one.
    def detail(im, box, h=250):
        c = im.crop(box)
        return at_h(c, h)

    d_box_night = (150, 380, 560, 640)      # doorway, windows, car nose
    d_box_day = (430, 430, 1110, 790)       # sliding door, windows, AC unit
    details = [
        (detail(original, d_box_night), "ORIGINAL 1:1"),
        (detail(previous, d_box_night), "v1 1:1 — note the violet cast"),
        (detail(bright, d_box_night), "NEW bright 1:1"),
        (detail(sunny, d_box_day), "NEW sunny 1:1"),
    ]
    det_w = sum(im.width for im, _ in details) + pad * (len(details) + 1)
    det_h = 250 + 26

    # Placement crops: the gallery cell on a phone (2x) and on desktop.
    phone_cells, desk_cells = [], []
    for src, name in [(original, "original"), (previous, "v1"), (bright, "new bright"), (sunny, "new sunny")]:
        phone_cells.append((cover_crop(src, 338, 254), f"{name} — phone cell 2x"))
        desk_cells.append((cover_crop(src, 320, 240), f"{name} — desktop cell"))
    crop_w = sum(im.width for im, _ in phone_cells) + pad * (len(phone_cells) + 1)
    crop_h = 254 + 26 + 240 + 26

    W = max(row_w, det_w, crop_w) + pad * 2
    H = pad * 2 + row_h + det_h + crop_h + 60
    sheet = Image.new("RGB", (W, H), (251, 252, 253))
    draw = ImageDraw.Draw(sheet)

    y = pad
    x = pad
    for im, cap in fulls:
        sheet.paste(im, (x, y))
        label(draw, (x, y + col_h + 4), cap)
        x += im.width + pad
    y += row_h + 18

    x = pad
    for im, cap in details:
        sheet.paste(im, (x, y))
        label(draw, (x, y + 250 + 4), cap)
        x += im.width + pad
    y += det_h + 18

    x = pad
    for im, cap in phone_cells:
        sheet.paste(im, (x, y))
        label(draw, (x, y + 254 + 4), cap)
        x += im.width + pad
    y += 254 + 26 + 8
    x = pad
    for im, cap in desk_cells:
        sheet.paste(im, (x, y))
        label(draw, (x, y + 240 + 4), cap)
        x += im.width + pad

    sheet.save(EXT / "before-after-church-premises-v2.jpg", quality=90)

    after = sha(PUBLIC)
    assert after == before, "the live asset was modified!"

    for name, s in [("original", o_stats), ("previous v1", p_stats),
                    ("new bright", b_stats), ("new sunny", s_stats)]:
        print(f"{name:12} mean {s['mean']:.3f}  median {s['median']:.3f}  "
              f"shadow% {s['shadow_share']:.2f}  clip% {s['clip']:.3f}")
    print("bright size", (EXT / 'church-premises-bright-candidate.webp').stat().st_size)
    print("sunny size", (EXT / 'church-premises-sunny-candidate.webp').stat().st_size)
    print("sunny dims", sunny.size, "bright dims", bright.size)
    print("live asset sha256", after[:16], "— unchanged")
    print("sheet size", (EXT / 'before-after-church-premises-v2.jpg').stat().st_size)


if __name__ == "__main__":
    main()
