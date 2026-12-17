from cryogate.shake_cv import analyze, synthetic_photo


def test_pass_when_test_vial_stays_cloudy():
    r, png = analyze(synthetic_photo(control_clear=0.5, test_clear=0.0))
    assert r.verdict == "PASS", r
    assert r.settling_ratio <= 0.35
    assert png.startswith(b"\x89PNG")


def test_fail_when_test_vial_settles_like_control():
    r, _ = analyze(synthetic_photo(control_clear=0.5, test_clear=0.48))
    assert r.verdict == "FAIL", r
    assert r.settling_ratio >= 0.85


def test_partial_settling_is_a_fail():
    r, _ = analyze(synthetic_photo(control_clear=0.5, test_clear=0.35))
    assert r.verdict == "FAIL"


def test_low_contrast_is_inconclusive():
    r, _ = analyze(synthetic_photo(control_clear=0.5, test_clear=0.0, contrast=0.02))
    assert r.verdict == "INCONCLUSIVE_LOW_CONTRAST"


def test_unsettled_control_is_inconclusive():
    r, _ = analyze(synthetic_photo(control_clear=0.05, test_clear=0.0))
    assert r.verdict == "INCONCLUSIVE_CONTROL_NOT_SETTLED"


def test_garbage_bytes():
    r, png = analyze(b"not an image")
    assert r.verdict == "INCONCLUSIVE_BAD_IMAGE" and png is None
