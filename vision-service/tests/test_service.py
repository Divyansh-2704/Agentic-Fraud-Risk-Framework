"""Runs the real models on the synthetic demo pictures (python download_models.py first).  pytest -q"""
import io
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))
DEMO = ROOT.parent / "server" / "demo-identity"

import engines  # noqa: E402
import main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

client = TestClient(main.app)
demo = lambda name: (DEMO / f"{name}.jpg").read_bytes()
FACE, SAME, OTHER = "8800501-face-reference", "8800501-face-same", "8800404-face-same"


def picture(arr_or_img, fmt="PNG") -> bytes:
    img = arr_or_img if isinstance(arr_or_img, Image.Image) else Image.fromarray(arr_or_img)
    out = io.BytesIO()
    img.save(out, fmt)
    return out.getvalue()


def compare(kind, probe, refs=(), **kw):
    files = [("probe", ("probe", probe))] + [("references", ("r", r)) for r in refs]
    return client.post("/compare", data={"kind": kind}, files=files, **kw)


def ok(*a, **kw):
    r = compare(*a, **kw)
    assert r.status_code == 200, r.text
    return r.json()


def test_health():
    r = client.get("/health").json()
    assert r["ok"] and set(r["engines"]) == {"face", "signature"}


def test_face_same_and_different_person():
    same = ok("face", demo(SAME), [demo(FACE)])
    other = ok("face", demo(OTHER), [demo(FACE)])
    assert same["found"] == other["found"] == 1
    assert same["detections"][0]["scores"][0] > 0.5 > other["detections"][0]["scores"][0]
    assert same["detections"][0]["crop"].startswith("data:image/jpeg;base64,")
    assert "embedding" not in str(same)  # never leaves the service


def test_no_face():
    r = ok("face", picture(np.full((600, 800, 3), 240, np.uint8)), [demo(FACE)])
    assert r["found"] == 0 and r["detections"] == []


def test_several_faces_are_all_returned():
    a, b = Image.open(io.BytesIO(demo(SAME))), Image.open(io.BytesIO(demo(OTHER)))
    both = Image.new("RGB", (1024, 512))
    both.paste(a, (0, 0)), both.paste(b, (512, 0))
    r = ok("face", picture(both, "JPEG"), [demo(FACE)])
    assert r["found"] == 2
    left = min(r["detections"], key=lambda d: d["box"][0])
    right = max(r["detections"], key=lambda d: d["box"][0])
    assert left["scores"][0] > 0.5 > right["scores"][0]


def test_sideways_and_small_or_blurred_faces():
    img = Image.open(io.BytesIO(demo(SAME)))
    assert ok("face", picture(img.rotate(90, expand=True)), [demo(FACE)])["detections"][0]["scores"][0] > 0.5
    tiny = Image.new("RGB", (500, 500), "white")
    tiny.paste(img.resize((90, 90)), (100, 100))
    assert "too_small" in ok("face", picture(tiny), [demo(FACE)])["detections"][0]["flags"]
    blurred = img.resize((28, 28)).resize((512, 512), Image.Resampling.BICUBIC)
    r = ok("face", picture(blurred), [demo(FACE)])
    assert r["found"] == 0 or "blurred" in r["detections"][0]["flags"]


def test_signature_on_a_form_as_picture_and_pdf():
    refs = [demo("8800501-signature-reference-1"), demo("8800501-signature-reference-2")]
    same = ok("signature", demo("8800501-form-same"), refs)
    other = ok("signature", demo("8800501-form-other"), refs)
    assert same["found"] == other["found"] == 1
    assert len(same["detections"][0]["scores"]) == 2
    assert max(same["detections"][0]["scores"]) > 0.65 > max(other["detections"][0]["scores"])
    form, blank = Image.open(io.BytesIO(demo("8800501-form-same"))), Image.new("RGB", (1000, 1414), "white")
    pdf = io.BytesIO()
    blank.save(pdf, "PDF", save_all=True, append_images=[form])
    r = ok("signature", pdf.getvalue(), refs)
    assert r["pages"] == 2 and [d["page"] for d in r["detections"]] == [2]
    assert max(r["detections"][0]["scores"]) > 0.65


def test_same_signature_at_low_resolution_and_black_and_white():
    """Evidence and reference scans rarely share a resolution: a rescan of the same signature must stay well above others."""
    eng = main.engine("signature")
    page = np.array(Image.open(io.BytesIO(demo("8800404-signature-reference-1"))).convert("RGB"))
    a = eng.describe(page).embedding
    small = np.array(Image.fromarray(page).resize((page.shape[1] * 45 // 100, page.shape[0] * 45 // 100), Image.Resampling.BOX))
    fax = np.array(Image.fromarray(page).convert("L").point(lambda v: 255 if v > 150 else 0).convert("RGB"))
    other = np.array(Image.open(io.BytesIO(demo("8800501-signature-reference-1"))).convert("RGB"))
    far = eng.similarity(a, eng.describe(other).embedding)
    for variant in (small, fax):
        assert eng.similarity(a, eng.describe(variant).embedding) > max(0.6, far + 0.1)


def test_empty_and_faint_paper_gives_no_signature_embedding():
    eng = main.engine("signature")
    for page in (np.full((200, 500, 3), 255, np.uint8), np.random.default_rng(1).integers(235, 256, (200, 500, 3), np.uint8)):
        f = eng.describe(page)
        assert f.embedding is None and "low_contrast" in f.flags


def test_bad_files():
    assert compare("face", b"not a picture").status_code == 415
    assert compare("face", b"%PDF-1.7 broken").status_code == 400
    assert compare("face", picture(np.zeros((9, 9, 3), np.uint8))[:40]).status_code == 415
    assert compare("voice", demo(FACE)).status_code == 400
    assert client.post("/compare", content=b"x").status_code == 400
    bomb = picture(Image.new("1", (12000, 12000)))  # tiny file, 144 megapixels
    assert len(bomb) < 100_000 and compare("face", bomb).status_code == 413


def test_size_limit_and_nothing_on_disk(monkeypatch):
    assert compare("face", b"\0" * (main.MAX_BODY + 1)).status_code == 413
    import tempfile

    def no_disk(*a, **k):
        raise AssertionError("an upload was written to disk")

    for name in ("TemporaryFile", "NamedTemporaryFile", "mkstemp"):
        monkeypatch.setattr(tempfile, name, no_disk)
    noise = np.random.default_rng(0).integers(0, 255, (1000, 1000, 3), np.uint8)  # about 3 MB as PNG
    data = picture(noise)
    assert len(data) > 2_000_000
    ok("face", data)


def test_token(monkeypatch):
    monkeypatch.setattr(main, "SERVICE_TOKEN", "secret")
    assert compare("face", demo(FACE)).status_code == 401
    assert compare("face", demo(FACE), headers={"X-Vision-Token": "wrong"}).status_code == 401
    assert compare("face", demo(FACE), headers={"X-Vision-Token": "secret"}).status_code == 200


def test_checkpoint_reader_refuses_code():
    import pickle

    import download_models

    class Evil:
        def __reduce__(self):
            return (print, ("ran",))

    with pytest.raises(pickle.UnpicklingError):
        download_models._SafeUnpickler(io.BytesIO(pickle.dumps(Evil()))).load()
