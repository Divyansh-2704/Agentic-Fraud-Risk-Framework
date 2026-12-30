"""
Face and signature comparison service for case identity checks.

The Node API sends one probe file (a photo, scan or PDF from the evidence vault) plus up to five approved reference
images of the SAME customer. The service finds every face or signature in the probe and returns, for each one, its
similarity to each reference. It is always a 1:1 check: there is no search across customers and no gallery.

Stateless by design: no database, no disk writes, no outbound calls. Images live in memory for one request only, and
neither images nor embeddings are logged or returned (crops go back so a person can compare them by eye).
It returns raw scores; the Node server owns the cut-offs and the Match / No match / Unclear wording.

Run locally:  see ../scripts/vision-service.mjs      In Docker / on Vercel:  see Dockerfile
"""
from __future__ import annotations

import base64
import hmac
import io
import os
import threading

import cv2
import numpy as np
import pypdfium2 as pdfium
from fastapi import FastAPI, HTTPException, Request
from PIL import Image, ImageOps
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from engines import FaceEngine, Found, SignatureEngine

SERVICE_TOKEN = os.environ.get("VISION_SERVICE_TOKEN", "")
MAX_BODY = 4 * 1024 * 1024  # bytes for the whole request (Vercel stops at 4.5 MB)
MAX_PIXELS = 40_000_000  # refuse "decompression bombs" before decoding
MAX_SIDE = 2400  # px: larger pages are shrunk, which is still finer than a 200 dpi A4 scan
MAX_PAGES = 5
MAX_REFERENCES = 5
MAX_DETECTIONS = 10
FORMATS = ("JPEG", "PNG", "WEBP", "BMP", "TIFF", "GIF")

# Starlette writes form files over 1 MB to a temporary file: keep every allowed request in memory instead.
MultiPartParser.spool_max_size = MAX_BODY + 1

Image.MAX_IMAGE_PIXELS = MAX_PIXELS

ENGINES = {"face": FaceEngine, "signature": SignatureEngine}
_loaded: dict[str, object] = {}
_load_lock = threading.Lock()
_pdf_lock = threading.Lock()  # PDFium is not thread-safe


def engine(kind: str):
    with _load_lock:
        if kind not in _loaded:
            _loaded[kind] = ENGINES[kind]()
        return _loaded[kind]


# ---------------------------------------------------------------- reading files (type decided by content, never by name)
def _fit(img: Image.Image) -> np.ndarray:
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA", "P", "PA"):  # transparent signatures: put them on white paper
        img = img.convert("RGBA")
        img = Image.alpha_composite(Image.new("RGBA", img.size, "white"), img)
    img = img.convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return np.array(img)


def read_pages(data: bytes, what: str) -> tuple[list[np.ndarray], int]:
    """The pages of a PDF (first MAX_PAGES) or the one picture, as RGB arrays, plus the total number of pages."""
    if not data:
        raise HTTPException(400, f"The {what} is empty.")
    if data[:1024].lstrip().startswith(b"%PDF-"):
        try:
            with _pdf_lock:
                doc = pdfium.PdfDocument(data)
                try:
                    pages = []
                    for i in range(min(len(doc), MAX_PAGES)):
                        page = doc[i]
                        w, h = page.get_size()
                        scale = min(200 / 72, MAX_SIDE / max(w, h, 1))
                        pages.append(np.array(page.render(scale=scale).to_pil().convert("RGB")))
                    total = len(doc)
                finally:
                    doc.close()
        except Exception:
            raise HTTPException(400, f"The {what} is a PDF that cannot be opened (damaged or password-protected).")
        if not pages:
            raise HTTPException(400, f"The {what} has no pages.")
        return pages, total
    try:
        img = Image.open(io.BytesIO(data), formats=FORMATS)
        if img.width * img.height > MAX_PIXELS:
            raise Image.DecompressionBombError
        return [_fit(img)], 1
    except Image.DecompressionBombError:
        raise HTTPException(413, f"The {what} has too many pixels (limit {MAX_PIXELS // 1_000_000} megapixels).")
    except Exception:
        raise HTTPException(415, f"The {what} is not a readable picture or PDF.")


def data_url(rgb: np.ndarray, side: int = 320) -> str:
    h, w = rgb.shape[:2]
    s = min(1.0, side / max(h, w, 1))
    if s < 1:
        rgb = cv2.resize(rgb, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 85])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode() if ok else ""


# ---------------------------------------------------------------- comparing
def read_reference(eng, kind: str, data: bytes, n: int) -> tuple[Found | None, list[str]]:
    pages, _ = read_pages(data, f"reference {n}")
    found = eng.find(pages[0])
    if len(found) > 1:
        return None, ["several_found"]
    if found:
        return found[0], found[0].flags
    if kind == "signature":
        # A reference is often cropped tightly to the signature, which leaves the finder nothing to tell it apart from.
        whole = eng.describe(pages[0])
        return whole, [*whole.flags, "whole_image"]
    return None, ["none_found"]


def run_compare(kind: str, probe: bytes, references: list[bytes]) -> dict:
    eng = engine(kind)
    refs = [read_reference(eng, kind, data, i + 1) for i, data in enumerate(references)]
    pages, total = read_pages(probe, "file")
    detections = [(n, f) for n, page in enumerate(pages, 1) for f in eng.find(page)]
    detections.sort(key=lambda d: -d[1].confidence)
    return {
        "kind": kind,
        "engine": eng.name,
        "models": eng.versions,
        "pages": total,
        "pages_read": len(pages),
        "references": [{"usable": bool(r and r.embedding is not None), "flags": flags, "crop": data_url(r.crop) if r else None} for r, flags in refs],
        "found": len(detections),
        "detections": [{
            "page": n,
            "box": f.box,
            "confidence": round(f.confidence, 4),
            "flags": f.flags,
            "crop": data_url(f.crop),
            # one score per reference, in the order sent; null when either side could not be used
            "scores": [round(eng.similarity(f.embedding, r.embedding), 4) if r and r.embedding is not None and f.embedding is not None else None for r, _ in refs],
        } for n, f in detections[:MAX_DETECTIONS]],
    }


# ---------------------------------------------------------------- API
app = FastAPI(title="FCMS vision service", docs_url=None, redoc_url=None, openapi_url=None)


def check_auth(req: Request):
    if SERVICE_TOKEN and not hmac.compare_digest(req.headers.get("x-vision-token", "").encode(), SERVICE_TOKEN.encode()):
        raise HTTPException(401, "Missing or wrong X-Vision-Token")


@app.get("/health")
def health():
    return {"ok": True, "engines": {k: {"name": e.name, "models": e.versions, "loaded": k in _loaded} for k, e in ENGINES.items()}}


async def read_form(req: Request):
    """The multipart form, refused as soon as it passes MAX_BODY (whatever Content-Length claims)."""
    body = bytearray()
    async for chunk in req.stream():
        body += chunk
        if len(body) > MAX_BODY:
            raise HTTPException(413, f"The files are too large together (limit {MAX_BODY // 1024 // 1024} MB).")

    async def once():
        yield bytes(body)

    try:
        return await MultiPartParser(req.headers, once(), max_files=MAX_REFERENCES + 1, max_fields=4).parse()
    except (MultiPartException, KeyError):
        raise HTTPException(400, "Expected a multipart form: kind, probe, references.")


@app.post("/compare")
async def compare(req: Request):
    """Form fields: kind = face | signature; probe = one file; references = 0 to 5 files (0 = only look for faces or
    signatures, used to check a new reference before it is saved)."""
    check_auth(req)
    form = await read_form(req)
    try:
        kind, probe = form.get("kind"), form.get("probe")
        references = [f for f in form.getlist("references") if isinstance(f, UploadFile)]
        if kind not in ENGINES:
            raise HTTPException(400, "kind must be face or signature.")
        if not isinstance(probe, UploadFile):
            raise HTTPException(400, "Send the file to check as probe.")
        probe_data, ref_data = await probe.read(), [await f.read() for f in references]
    finally:
        await form.close()
    return await run_in_threadpool(run_compare, kind, probe_data, ref_data)
