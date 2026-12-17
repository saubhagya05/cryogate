"""Deterministic OpenCV reading of a WHO Shake Test photo.

The photo shows two vials side by side against a dark background, some time after shaking:
LEFT  = CONTROL (deliberately frozen, same lot)    RIGHT = TEST (the suspect vial).
A freeze-damaged suspension flocculates and settles fast, leaving a dark, clear band at the top.
An undamaged suspension stays cloudy (bright) for longer.

Both vials are measured in the same frame, so room lighting cancels out: the control vial sets the
brightness scale. This module RECORDS and MEASURES the comparison; it does not replace the trained
health worker, and the pharmacist confirms the result.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict

import cv2
import numpy as np

WIDTH = 960
DEFAULT_BOXES = {"control": (0.10, 0.10, 0.30, 0.80), "test": (0.60, 0.10, 0.30, 0.80)}  # x, y, w, h fractions
PASS_MAX_SETTLING_RATIO = 0.55
PASS_MIN_TURBIDITY_RETENTION = 1.25
MIN_CONTRAST = 15.0
MIN_CONTROL_CLEAR = 0.20


@dataclass
class ShakeReading:
    verdict: str  # PASS, FAIL, INCONCLUSIVE_LOW_CONTRAST, INCONCLUSIVE_CONTROL_NOT_SETTLED, INCONCLUSIVE_BAD_IMAGE
    passed: bool | None
    control_clear_fraction: float | None = None
    test_clear_fraction: float | None = None
    settling_ratio: float | None = None
    turbidity_retention: float | None = None
    contrast: float | None = None
    message: str = ""

    def to_dict(self) -> dict:
        d = asdict(self)
        for k, v in d.items():
            if isinstance(v, float):
                d[k] = round(v, 3)
        return d


def _box_px(img_shape, frac):
    h, w = img_shape[:2]
    x, y, bw, bh = frac
    x0, y0 = int(round(x * w)), int(round(y * h))
    return x0, y0, max(8, int(round(bw * w))), max(16, int(round(bh * h)))


def _profile(gray, box):
    """Median brightness per row over the central 40% of the box (rejects glass-edge glare)."""
    x, y, w, h = box
    sx0 = x + int(w * 0.30)
    sx1 = max(sx0 + 1, x + int(w * 0.70))
    strip = gray[y:y + h, sx0:sx1]
    return np.median(strip, axis=1).astype(np.float64)


def _background(gray, cbox, tbox):
    """Median brightness of the dark backdrop between the two vials (same vertical span)."""
    x0, x1 = cbox[0] + cbox[2] + 6, tbox[0] - 6
    y0, y1 = min(cbox[1], tbox[1]), max(cbox[1] + cbox[3], tbox[1] + tbox[3])
    if x1 - x0 < 4:
        x0, x1 = 2, max(6, cbox[0] - 2)
    return float(np.median(gray[y0:y1, x0:x1]))


def _clear_fraction(profile, thresh, gap_rows):
    """Depth of the continuous dark (clear supernatant) band from the top, within the top 80%."""
    limit = int(len(profile) * 0.80)
    depth, misses = 0, 0
    for i in range(limit):
        if profile[i] < thresh:
            depth, misses = i + 1, 0
        else:
            misses += 1
            if misses > gap_rows:
                break
    return depth / len(profile)


def _upper_turbidity(profile, dark, bright):
    top = profile[: max(1, int(len(profile) * 0.40))]
    return float(np.clip((top - dark) / max(bright - dark, 1e-6), 0, 1).mean())


def analyze(image_bytes: bytes, boxes: dict | None = None) -> tuple[ShakeReading, bytes | None]:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.shape[0] < 64 or img.shape[1] < 64:
        return ShakeReading("INCONCLUSIVE_BAD_IMAGE", None, message="The photo could not be read."), None
    scale = WIDTH / img.shape[1]
    img = cv2.resize(img, (WIDTH, int(round(img.shape[0] * scale))), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (7, 7), 0)
    boxes = {**DEFAULT_BOXES, **(boxes or {})}
    cbox, tbox = _box_px(img.shape, boxes["control"]), _box_px(img.shape, boxes["test"])
    cprof, tprof = _profile(gray, cbox), _profile(gray, tbox)

    bg = _background(gray, cbox, tbox)
    dark = min(float(np.percentile(cprof, 10)), bg)
    bright = float(np.percentile(cprof, 90))
    contrast = bright - dark
    if contrast < MIN_CONTRAST:
        r = ShakeReading("INCONCLUSIVE_LOW_CONTRAST", None, contrast=contrast,
                         message="Too little contrast. Use a dark background and light from the front, then retake.")
        return r, _annotate(img, cbox, tbox, None, None, r)
    thresh = dark + 0.40 * contrast
    gap = max(2, int(len(cprof) * 0.01))
    cc = _clear_fraction(cprof, thresh, gap)
    tc = _clear_fraction(tprof, thresh, gap)
    if cc < MIN_CONTROL_CLEAR:
        r = ShakeReading("INCONCLUSIVE_CONTROL_NOT_SETTLED", None, cc, tc, contrast=contrast,
                         message="The frozen control has not settled yet. Wait 30 seconds and retake.")
        return r, _annotate(img, cbox, tbox, cc, tc, r)
    ratio = tc / max(cc, 0.01)
    retention = _upper_turbidity(tprof, dark, bright) / max(_upper_turbidity(cprof, dark, bright), 0.05)
    passed = ratio <= PASS_MAX_SETTLING_RATIO and retention >= PASS_MIN_TURBIDITY_RETENTION
    r = ShakeReading(
        "PASS" if passed else "FAIL", passed, cc, tc, ratio, retention, contrast,
        "The test vial stayed cloudier than the frozen control." if passed
        else "The test vial settled like the frozen control.",
    )
    return r, _annotate(img, cbox, tbox, cc, tc, r)


def _annotate(img, cbox, tbox, cc, tc, r: ShakeReading) -> bytes:
    out = img.copy()
    good, bad, amber, white = (129, 185, 16), (68, 68, 239), (11, 158, 245), (240, 240, 240)
    colour = good if r.verdict == "PASS" else bad if r.verdict == "FAIL" else amber
    for (x, y, w, h), label, frac in ((cbox, "CONTROL (FROZEN)", cc), (tbox, "TEST (SUSPECT)", tc)):
        cv2.rectangle(out, (x, y), (x + w, y + h), white, 2)
        cv2.putText(out, label, (x, max(18, y - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, white, 2, cv2.LINE_AA)
        if frac is not None:
            yy = y + int(frac * h)
            for xx in range(x, x + w, 14):
                cv2.line(out, (xx, yy), (min(xx + 8, x + w), yy), (212, 182, 6), 2)
            cv2.putText(out, f"Clear band {frac * 100:.0f}%", (x, min(out.shape[0] - 6, y + h + 22)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, white, 2, cv2.LINE_AA)
    cv2.rectangle(out, (0, 0), (out.shape[1], 34), (20, 11, 7), -1)
    text = f"VERDICT: {r.verdict}"
    if r.settling_ratio is not None:
        text += f"   settling ratio {r.settling_ratio:.2f}   turbidity retention {r.turbidity_retention:.2f}"
    cv2.putText(out, text, (10, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.6, colour, 2, cv2.LINE_AA)
    ok, png = cv2.imencode(".png", out)
    return png.tobytes() if ok else b""


def synthetic_photo(control_clear: float, test_clear: float, test_cloud: float = 1.0, w=1200, h=900,
                    contrast: float = 1.0) -> bytes:
    """Draw a stand-in photo for tests: dark background, two vials, clear band at the top of each."""
    rng = np.random.default_rng(7)
    img = np.full((h, w, 3), 18, np.uint8)

    def vial(x0, x1, clear, cloud):
        y0, y1 = int(h * 0.10), int(h * 0.90)
        col_h = y1 - y0
        cut = y0 + int(col_h * clear)
        img[y0:cut, x0:x1] = int(28 + 10 * contrast)  # clear supernatant: dark, glass shows a little
        body = int(18 + (200 * cloud) * contrast)
        img[cut:y1, x0:x1] = min(body, 255)
        sed = int(y1 - col_h * 0.08)
        img[sed:y1, x0:x1] = min(int(18 + 230 * contrast), 255)
        img[y0:y1, x0:x0 + 6] = 235  # glass-edge glare that the central strip must ignore

    vial(int(w * 0.10), int(w * 0.40), control_clear, 1.0)
    vial(int(w * 0.60), int(w * 0.90), test_clear, test_cloud)
    noise = rng.normal(0, 4, img.shape)
    img = np.clip(img.astype(np.float64) + noise, 0, 255).astype(np.uint8)
    ok, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return jpg.tobytes()
