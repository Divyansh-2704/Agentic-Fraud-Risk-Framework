"""
Downloads the pretrained models into ./models (or MODELS_DIR). Run once locally; the Dockerfile runs it at build time.

    python download_models.py

Every file is pinned to one revision and checked against a SHA-256 before it is used. Nothing is trained here.

Licences (see ../README.md): YuNet MIT, SFace Apache 2.0, signature detector Apache 2.0.
SigNet WEIGHTS ARE NON-COMMERCIAL (trained on GPDS): prototype / research use only, replace before any bank use.
"""
from __future__ import annotations

import hashlib
import io
import os
import pickle
import sys
import urllib.request
from collections import OrderedDict
from pathlib import Path

MODELS_DIR = Path(os.environ.get("MODELS_DIR") or Path(__file__).parent / "models")
HF = "https://huggingface.co/{repo}/resolve/{rev}/{file}"
DETECTOR = ("tech4humans/conditional-detr-50-signature-detector", "9582471a229a9cbbe721e56dcd4e95e1fef7cb8b")

# target file -> (url, sha256)
FILES: dict[str, tuple[str, str]] = {
    "face_detection_yunet_2023mar.onnx": (
        HF.format(repo="opencv/face_detection_yunet", rev="3cc26e7f1014a5ee5d74a42acee58bafc9d0a310", file="face_detection_yunet_2023mar.onnx"),
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "face_recognition_sface_2021dec.onnx": (
        HF.format(repo="opencv/face_recognition_sface", rev="3d7082438a6e4551e840c9b2bb60b71e8da4b524", file="face_recognition_sface_2021dec.onnx"),
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79"),
    "signature-detector/model.safetensors": (
        HF.format(repo=DETECTOR[0], rev=DETECTOR[1], file="model.safetensors"),
        "d76af422bc714de4e13e585e25ed5cf64f2934c795f70450f642a3769c363bde"),
    "signature-detector/config.json": (HF.format(repo=DETECTOR[0], rev=DETECTOR[1], file="config.json"), "7824c75d76c3c73daf0411d2e6da3d66ddab9e9a0ff545b948d9e2d62fcac3e7"),
    "signature-detector/preprocessor_config.json": (HF.format(repo=DETECTOR[0], rev=DETECTOR[1], file="preprocessor_config.json"), "191f9d2429a42bc4d3a0f0a67e3e2d8e38436d733ffd68679e7202c3767b8e4f"),
}
# SigNet (Hafemann et al., github.com/luizgh/sigver): the authors' Google Drive file.
SIGNET_URL = "https://drive.usercontent.google.com/download?id=1l8NFdxSvQSLb2QTv71E6bKcTgvShKPpx&export=download&confirm=t"
SIGNET_SHA = "9f23129c55e308f8409741508107286dc61296abd3891953c3ae030bca4fb931"
SIGNET_FILE = "signet.safetensors"


def fetch(url: str, sha256: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "model-downloader"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    got = hashlib.sha256(data).hexdigest()
    if got != sha256:
        raise SystemExit(f"CHECKSUM MISMATCH for {url}\n  expected {sha256}\n  got      {got}\nNothing was saved.")
    return data


def write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(data)
    tmp.replace(path)


# ---------------------------------------------------------------- old PyTorch checkpoint -> plain arrays
class _Storage:
    def __init__(self, dtype: str, size: int):
        self.dtype, self.size, self.data = dtype, size, None


class _Tensor:
    def __init__(self, storage, offset, size, stride, *_):
        self.storage, self.offset, self.size, self.stride = storage, offset, size, stride


class _SafeUnpickler(pickle.Unpickler):
    """The published file is a pre-1.6 PyTorch pickle, which torch can only load in a mode that may run code.
    This reader accepts plain tensors and refuses every other type, so nothing in the file can be executed."""

    ALLOWED = {("collections", "OrderedDict"): OrderedDict, ("torch._utils", "_rebuild_tensor_v2"): _Tensor,
               ("torch", "FloatStorage"): "<f4", ("torch", "LongStorage"): "<i8"}

    def __init__(self, f):
        super().__init__(f)
        self.storages: dict[str, _Storage] = {}

    def find_class(self, module, name):
        if (module, name) not in self.ALLOWED:
            raise pickle.UnpicklingError(f"Refused type in checkpoint: {module}.{name}")
        return self.ALLOWED[(module, name)]

    def persistent_load(self, pid):
        kind, dtype, key, _location, size, view = pid
        if kind != "storage" or view is not None:
            raise pickle.UnpicklingError("Unexpected storage record in checkpoint")
        return self.storages.setdefault(key, _Storage(dtype, size))


def read_old_checkpoint(data: bytes):
    import numpy as np

    f = io.BytesIO(data)
    magic, protocol, _sysinfo = (_SafeUnpickler(f).load() for _ in range(3))
    if magic != 0x1950A86A20F9469CFC6C or protocol != 1001:
        raise SystemExit("Not the expected PyTorch checkpoint format")
    up = _SafeUnpickler(f)
    obj = up.load()
    for key in _SafeUnpickler(f).load():
        st = up.storages[key]
        if int.from_bytes(f.read(8), "little") != st.size:
            raise SystemExit("Checkpoint storage size mismatch")
        st.data = np.frombuffer(f.read(st.size * int(st.dtype[-1])), dtype=st.dtype)

    def array(t: _Tensor):
        step = int(t.storage.dtype[-1])
        view = np.lib.stride_tricks.as_strided(t.storage.data[t.offset:], tuple(t.size), tuple(s * step for s in t.stride))
        return np.array(view)

    # (feature network, writer-classification layer, forgery layer): only the feature network is used.
    return {k: array(t) for k, t in obj[0].items()}


def main() -> None:
    for name, (url, sha) in FILES.items():
        path = MODELS_DIR / name
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == sha:
            print(f"ok        {name}")
            continue
        print(f"download  {name}", flush=True)
        write(path, fetch(url, sha))
    signet = MODELS_DIR / SIGNET_FILE
    if signet.exists():
        print(f"ok        {SIGNET_FILE}")
    else:
        print(f"download  {SIGNET_FILE} (non-commercial weights: prototype use only)", flush=True)
        from safetensors.numpy import save

        write(signet, save(read_old_checkpoint(fetch(SIGNET_URL, SIGNET_SHA))))
    print(f"Models ready in {MODELS_DIR}")


if __name__ == "__main__":
    sys.exit(main())
