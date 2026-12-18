"""Deterministic OpenCV reading of a WHO Shake Test photo.

The photo shows two vials side by side against a dark background, some minutes after shaking:
LEFT  = CONTROL (deliberately frozen, same lot)    RIGHT = TEST (the vial from the suspect box).
A freeze-damaged suspension clumps and settles fast, so the liquid goes clear and the dark background
shows through it. An undamaged suspension stays cloudy (bright) for much longer.

How it reads a photo (tuned and tested on real phone photos, see tests/fixtures/shake):
1. In a strip down the middle of each guide box, find the vial: its rim (first bright row from the top)
   and the base of the liquid (bottom of the lowest substantial bright stretch, i.e. the sediment or the
   cloudy liquid, ignoring thin reflections at the edge of the frame).
2. Measure cloudiness in a band through the middle of the vial, where there is always liquid and never
   the empty glass above it: 0 = as dark as the backdrop (clear), 1 = as bright as the brightest liquid
   in the photo.
3. Compare the two vials in the same frame, so room lighting cancels out:
   - test has cleared, as much as the control or more -> FAIL (it settled like a frozen vial)
   - control still cloudy                -> too early, wait and retake (never a guess)
   - test clearly cloudier than control  -> PASS (the box vial settled more slowly: not frozen)
   - anything in between                 -> borderline, retake in a few minutes
   A left/right swap (left cloudy, right clear) is caught first and asks the user to check.

It records and measures the comparison; it does not replace the trained health worker, and a
pharmacist confirms the result.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict

import cv2
import numpy as np

WIDTH = 960
DEFAULT_BOXES = {"control": (0.10, 0.02, 0.30, 0.96), "test": (0.60, 0.02, 0.30, 0.96)}  # x, y, w, h fractions
BAND = (0.40, 0.72)  # measured part of the vial, as fractions from rim to liquid base
MIN_CONTRAST = 40.0  # brightest liquid minus backdrop, on 0-255
CONTROL_SETTLED_MAX = 0.70  # control cloudiness at or below this: it has settled enough to compare
PASS_MIN_GAP = 0.25  # test must be this much cloudier than the control ...
PASS_MIN_TEST = 0.55  # ... and clearly cloudy itself
FAIL_MAX_GAP = 0.12  # test no more than this cloudier than the control ...
FAIL_MAX_TEST = 0.60  # ... and visibly cleared itself: it settled like the frozen one


TITLES = {"PASS": "PASSED", "FAIL": "FAILED", "INCONCLUSIVE_CONTROL_NOT_SETTLED": "TOO EARLY TO TELL",
          "INCONCLUSIVE_BORDERLINE": "TOO CLOSE TO CALL"}


@dataclass
class ShakeReading:
    # PASS, FAIL, INCONCLUSIVE_LOW_CONTRAST, INCONCLUSIVE_CONTROL_NOT_SETTLED, INCONCLUSIVE_BORDERLINE,
    # INCONCLUSIVE_NO_VIAL, INCONCLUSIVE_BAD_IMAGE
    verdict: str
    passed: bool | None
    control_cloudiness: float | None = None
    test_cloudiness: float | None = None
    control_clear_fraction: float | None = None  # 1 - cloudiness, kept for older clients
    test_clear_fraction: float | None = None
    settling_ratio: float | None = None  # test clarity / control clarity (low = test settled less)
    turbidity_retention: float | None = None  # test cloudiness / control cloudiness
    contrast: float | None = None
    message: str = ""

    def to_dict(self) -> dict:
        d = asdict(self)
        for k, v in d.items():
            if isinstance(v, float):
                d[k] = round(v, 3)
        return d


@dataclass
class _Vial:
    box: tuple[int, int, int, int]
    rim: int
    base: int
    band: tuple[int, int]
    cloudiness: float


def _box_px(img_shape, frac):
    h, w = img_shape[:2]
    x, y, bw, bh = frac
    x0, y0 = int(round(x * w)), int(round(y * h))
    return x0, y0, max(8, int(round(bw * w))), max(16, min(h - y0, int(round(bh * h))))


def _profile(gray, box):
    """Median brightness per row over the central 40% of the box (rejects glass-edge glare)."""
    x, y, w, h = box
    sx0 = x + int(w * 0.30)
    sx1 = max(sx0 + 1, x + int(w * 0.70))
    return np.median(gray[y:y + h, sx0:sx1], axis=1).astype(np.float64)


def _runs(mask):
    """(start, end) index pairs of consecutive True values."""
    out, start = [], None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i - 1))
            start = None
    if start is not None:
        out.append((start, len(mask) - 1))
    return out


def _find_vial(profile, bg, contrast):
    """Rim = first bright row from the top; base = end of the lowest bright stretch long enough to be
    liquid or sediment (thin reflections at the frame edge are ignored)."""
    n = len(profile)
    above = profile > bg + 0.30 * contrast
    if not above.any():
        return None
    rim = int(np.argmax(above))
    min_run = max(6, int(n * 0.02))
    runs = [r for r in _runs(profile > bg + 0.45 * contrast) if r[1] - r[0] + 1 >= min_run and r[1] > rim]
    if not runs:
        return None
    base = runs[-1][1]
    if base - rim < n * 0.15:
        return None
    return rim, base


def _background(gray, cbox, tbox):
    """Dark backdrop between the two vials, upper half of the frame."""
    x0, x1 = cbox[0] + cbox[2] + 6, tbox[0] - 6
    if x1 - x0 < 4:
        x0, x1 = 2, max(6, cbox[0] - 2)
    return float(np.percentile(gray[: gray.shape[0] // 2, x0:x1], 30))


def analyze(image_bytes: bytes, boxes: dict | None = None) -> tuple[ShakeReading, bytes | None]:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.shape[0] < 64 or img.shape[1] < 64:
        return ShakeReading("INCONCLUSIVE_BAD_IMAGE", None, message="The photo could not be read."), None
    scale = WIDTH / img.shape[1]
    img = cv2.resize(img, (WIDTH, int(round(img.shape[0] * scale))), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    boxes = {**DEFAULT_BOXES, **(boxes or {})}
    cbox, tbox = _box_px(img.shape, boxes["control"]), _box_px(img.shape, boxes["test"])
    cprof, tprof = _profile(gray, cbox), _profile(gray, tbox)

    bg = min(_background(gray, cbox, tbox), float(np.percentile(cprof, 5)), float(np.percentile(tprof, 5)))
    bright = float(np.percentile(np.concatenate([cprof, tprof]), 99))
    contrast = bright - bg
    if contrast < MIN_CONTRAST:
        r = ShakeReading("INCONCLUSIVE_LOW_CONTRAST", None, contrast=contrast,
                         message="Too little contrast. Put the vials on something dark, light them from the front, and retake.")
        return r, _annotate(img, cbox, tbox, None, None, r)

    vials = []
    for box, prof in ((cbox, cprof), (tbox, tprof)):
        found = _find_vial(prof, bg, contrast)
        if not found:
            r = ShakeReading("INCONCLUSIVE_NO_VIAL", None, contrast=contrast,
                             message="Couldn't find both vials. Put the frozen one in the left box and the other in the right box.")
            return r, _annotate(img, cbox, tbox, None, None, r)
        rim, base = found
        h = base - rim
        b0, b1 = rim + int(BAND[0] * h), rim + int(BAND[1] * h)
        cloud = float(np.clip((np.median(prof[b0:b1]) - bg) / contrast, 0, 1))
        vials.append(_Vial(box, box[1] + rim, box[1] + base, (box[1] + b0, box[1] + b1), cloud))
    c, t = vials
    tc, tt = c.cloudiness, t.cloudiness
    fields = dict(control_cloudiness=tc, test_cloudiness=tt, control_clear_fraction=1 - tc, test_clear_fraction=1 - tt,
                  settling_ratio=(1 - tt) / max(1 - tc, 0.05), turbidity_retention=tt / max(tc, 0.05), contrast=contrast)

    if tc > CONTROL_SETTLED_MAX and tt < tc - 0.30:
        r = ShakeReading("INCONCLUSIVE_CONTROL_NOT_SETTLED", None, **fields,
                         message="The left vial is still cloudy but the right one has cleared. Is the frozen vial on the left?")
    elif tt <= FAIL_MAX_TEST and tt - tc <= FAIL_MAX_GAP:
        # The box vial has itself cleared, at least as much as the frozen one: it settled like a frozen vial.
        r = ShakeReading("FAIL", False, **fields, message="The vial from the box cleared just like the frozen one.")
    elif tc > CONTROL_SETTLED_MAX:
        r = ShakeReading("INCONCLUSIVE_CONTROL_NOT_SETTLED", None, **fields,
                         message="The frozen vial hasn't settled yet. Wait a few minutes, then take another photo.")
    elif tt - tc >= PASS_MIN_GAP and tt >= PASS_MIN_TEST:
        r = ShakeReading("PASS", True, **fields, message="The vial from the box stayed cloudy while the frozen one cleared.")
    else:
        r = ShakeReading("INCONCLUSIVE_BORDERLINE", None, **fields,
                         message="Too close to call. Wait two minutes and take another photo.")
    return r, _annotate(img, cbox, tbox, c, t, r)


def _annotate(img, cbox, tbox, c: _Vial | None, t: _Vial | None, r: ShakeReading) -> bytes:
    out = img.copy()
    good, bad, amber, white, ice = (129, 242, 110), (138, 122, 255), (102, 209, 255), (245, 245, 245), (255, 233, 139)
    colour = good if r.verdict == "PASS" else bad if r.verdict == "FAIL" else amber
    for box, label, v in ((cbox, "FROZEN (control)", c), (tbox, "FROM THE BOX", t)):
        x, y, w, h = box
        cv2.rectangle(out, (x, y), (x + w, y + h), white, 1)
        if v is None:
            cv2.putText(out, label, (x + 6, y + 24), cv2.FONT_HERSHEY_SIMPLEX, 0.6, white, 2, cv2.LINE_AA)
            continue
        for yy in (v.rim, v.base):
            for xx in range(x, x + w, 14):
                cv2.line(out, (xx, yy), (min(xx + 8, x + w), yy), ice, 2)
        sx0, sx1 = x + int(w * 0.30), x + int(w * 0.70)
        cv2.rectangle(out, (sx0, v.band[0]), (sx1, v.band[1]), ice, 2)
        text_y = max(48, v.rim - 34)
        cv2.putText(out, label, (x + 6, text_y), cv2.FONT_HERSHEY_SIMPLEX, 0.6, white, 2, cv2.LINE_AA)
        cv2.putText(out, f"cloudiness {v.cloudiness * 100:.0f}%", (x + 6, text_y + 24), cv2.FONT_HERSHEY_SIMPLEX,
                    0.6, ice, 2, cv2.LINE_AA)
    cv2.rectangle(out, (0, 0), (out.shape[1], 36), (24, 14, 8), -1)
    cv2.putText(out, f"SHAKE TEST: {TITLES.get(r.verdict, 'RETAKE THE PHOTO')}", (12, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, colour, 2,
                cv2.LINE_AA)
    ok, png = cv2.imencode(".png", out)
    return png.tobytes() if ok else b""


def synthetic_photo(control_clear: float, test_clear: float, test_cloud: float = 1.0, w=1200, h=900,
                    contrast: float = 1.0) -> bytes:
    """A stand-in photo shaped like the real ones: dark backdrop, two glasses with a bright rim, empty glass,
    liquid that has cleared from the top by `*_clear` (0 = still fully cloudy), sediment at the bottom, and a
    thin bright reflection at the bottom edge of the frame."""
    rng = np.random.default_rng(7)
    bg = 18
    img = np.full((h, w, 3), bg, np.uint8)

    def level(v):
        return int(np.clip(bg + (v - bg) * contrast, 0, 255))

    def glass(x0, x1, clear, cloud):
        rim, surface, base = int(h * 0.45), int(h * 0.58), int(h * 0.93)
        img[rim:rim + 4, x0:x1] = level(150)  # rim highlight
        img[rim + 4:surface, x0:x1] = level(55)  # empty glass above the liquid
        cut = surface + int((base - surface) * clear)
        img[surface:cut, x0:x1] = level(80)  # cleared liquid: backdrop seen through water
        img[cut:base, x0:x1] = level(int(80 + 140 * cloud))  # still-cloudy liquid
        img[base - int(h * 0.03):base, x0:x1] = level(225)  # sediment
        img[rim:base, x0:x0 + 6] = level(235)  # glass-edge glare the central strip must ignore

    glass(int(w * 0.10), int(w * 0.40), control_clear, 1.0)
    glass(int(w * 0.60), int(w * 0.90), test_clear, test_cloud)
    img[h - 4:h, :] = level(160)  # thin reflection at the frame edge
    noise = rng.normal(0, 4, img.shape)
    img = np.clip(img.astype(np.float64) + noise, 0, 255).astype(np.uint8)
    ok, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return jpg.tobytes()
