from pathlib import Path

import cv2
import numpy as np
import pytest

from cryogate.shake_cv import analyze, synthetic_photo

# Real phone photos of the Shake Test stand-in, taken 0, 2, 5 and 10 minutes after shaking.
# Set A: frozen-and-settling control on the left (chalk in water), never-frozen vial on the right
#        (milk in water, stays cloudy)  -> should PASS once the control has settled.
# Set B: both glasses settle like a frozen vial (chalk in water)  -> should FAIL.
# At 0 minutes nothing has settled yet, so the only honest answer is "wait and retake".
FIXTURES = Path(__file__).parent / "fixtures" / "shake"
EXPECTED = {
    "a-0min": "INCONCLUSIVE_CONTROL_NOT_SETTLED", "a-2min": "PASS", "a-5min": "PASS", "a-10min": "PASS",
    "b-0min": "INCONCLUSIVE_CONTROL_NOT_SETTLED", "b-2min": "FAIL", "b-5min": "FAIL", "b-10min": "FAIL",
}


def _photo(name: str) -> bytes:
    return (FIXTURES / f"{name}.jpg").read_bytes()


def _reencode(img, quality=90) -> bytes:
    ok, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    assert ok
    return jpg.tobytes()


@pytest.mark.parametrize("name,expected", EXPECTED.items())
def test_real_photo(name, expected):
    r, png = analyze(_photo(name))
    assert r.verdict == expected, r
    assert png.startswith(b"\x89PNG")


@pytest.mark.parametrize("name", [n for n, v in EXPECTED.items() if v in ("PASS", "FAIL")])
@pytest.mark.parametrize("change", ["darker", "brighter", "smaller", "tilted", "shifted", "noisy"])
def test_real_photo_survives_everyday_changes(name, change):
    img = cv2.imdecode(np.frombuffer(_photo(name), np.uint8), cv2.IMREAD_COLOR)
    h, w = img.shape[:2]
    if change == "darker":
        img = np.clip(255 * (img / 255.0) ** 1.6, 0, 255).astype(np.uint8)
    elif change == "brighter":
        img = np.clip(255 * (img / 255.0) ** 0.6, 0, 255).astype(np.uint8)
    elif change == "smaller":
        img = cv2.resize(img, (640, 480))
    elif change == "tilted":
        img = cv2.warpAffine(img, cv2.getRotationMatrix2D((w / 2, h / 2), 3, 1.0), (w, h), borderMode=cv2.BORDER_REFLECT)
    elif change == "shifted":
        img = img[:, int(w * 0.04):]
    elif change == "noisy":
        img = np.clip(img + np.random.default_rng(1).normal(0, 8, img.shape), 0, 255).astype(np.uint8)
    r, _ = analyze(_reencode(img, 60))
    assert r.verdict == EXPECTED[name], (change, r)


def test_cloudiness_tracks_settling_over_time():
    """The frozen control gets clearer minute by minute; the never-frozen vial in set A stays cloudy."""
    readings = [analyze(_photo(f"a-{m}min"))[0] for m in (0, 2, 5, 10)]
    control = [r.control_cloudiness for r in readings]
    assert control == sorted(control, reverse=True)
    assert all(r.test_cloudiness > 0.8 for r in readings)


def test_swapped_vials_never_pass():
    img = cv2.imdecode(np.frombuffer(_photo("a-5min"), np.uint8), cv2.IMREAD_COLOR)
    r, _ = analyze(_reencode(cv2.flip(img, 1)))
    assert r.verdict == "INCONCLUSIVE_CONTROL_NOT_SETTLED"
    assert "left" in r.message


def test_synthetic_pass():
    r, png = analyze(synthetic_photo(control_clear=0.8, test_clear=0.0))
    assert r.verdict == "PASS", r
    assert png.startswith(b"\x89PNG")


def test_synthetic_fail():
    r, _ = analyze(synthetic_photo(control_clear=0.8, test_clear=0.75))
    assert r.verdict == "FAIL", r


def test_partly_settled_test_vial_is_not_a_pass():
    r, _ = analyze(synthetic_photo(control_clear=0.8, test_clear=0.55))
    assert r.verdict != "PASS", r


def test_low_contrast_is_inconclusive():
    r, _ = analyze(synthetic_photo(control_clear=0.8, test_clear=0.0, contrast=0.05))
    assert r.verdict == "INCONCLUSIVE_LOW_CONTRAST"


def test_unsettled_control_is_inconclusive():
    r, _ = analyze(synthetic_photo(control_clear=0.05, test_clear=0.0))
    assert r.verdict == "INCONCLUSIVE_CONTROL_NOT_SETTLED"


def test_empty_frame_finds_no_vial():
    img = np.full((900, 1200, 3), 18, np.uint8)
    img[400:800, 150:450] = 200  # only one glass, on the left
    r, _ = analyze(_reencode(img))
    assert r.verdict == "INCONCLUSIVE_NO_VIAL"


def test_garbage_bytes():
    r, png = analyze(b"not an image")
    assert r.verdict == "INCONCLUSIVE_BAD_IMAGE" and png is None
