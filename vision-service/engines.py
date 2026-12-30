"""
Face and signature engines: find, check quality, align / clean, embed, compare.

Each engine offers the same three things, so a model can be replaced here without touching the API or the app:
    name / versions      what is running (saved with every check)
    find(page)           -> list[Found]      every face or signature on one page, best first
    similarity(a, b)     -> float            higher = more alike, 1.0 = identical

All models are published and pretrained; nothing is trained here. The scores are raw: the Node server owns the cut-offs.
"""
from __future__ import annotations

import os
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

MODELS_DIR = Path(os.environ.get("MODELS_DIR") or Path(__file__).parent / "models")


@dataclass
class Found:
    box: tuple[int, int, int, int]  # x, y, width, height on the page
    confidence: float
    crop: np.ndarray  # RGB, for people to look at
    embedding: np.ndarray | None  # never leaves this process
    flags: list[str] = field(default_factory=list)  # quality problems: too_small, blurred, low_contrast, no_ink


def _clip(box, w: int, h: int) -> tuple[int, int, int, int]:
    x0, y0 = max(0, int(box[0])), max(0, int(box[1]))
    x1, y1 = min(w, int(round(box[0] + box[2]))), min(h, int(round(box[1] + box[3])))
    return x0, y0, max(0, x1 - x0), max(0, y1 - y0)


def _pad(box, share: float):
    x, y, w, h = box
    return x - w * share, y - h * share, w * (1 + 2 * share), h * (1 + 2 * share)


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    d = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(np.dot(a.ravel(), b.ravel()) / d) if d else 0.0


# ---------------------------------------------------------------- faces: YuNet + SFace (OpenCV)
class FaceEngine:
    name = "YuNet + SFace"
    versions = {"detector": "face_detection_yunet_2023mar", "matcher": "face_recognition_sface_2021dec"}
    MIN_SIDE = 60  # px: SFace works on 112x112, so much smaller faces carry too little detail
    MIN_SHARPNESS = 25.0  # variance of the Laplacian on the aligned 112x112 face

    def __init__(self):
        self._det = cv2.FaceDetectorYN.create(str(MODELS_DIR / "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.8, 0.3, 100)
        self._rec = cv2.FaceRecognizerSF.create(str(MODELS_DIR / "face_recognition_sface_2021dec.onnx"), "")
        self._lock = threading.Lock()  # the OpenCV objects keep state between calls

    def _detect(self, bgr: np.ndarray) -> np.ndarray:
        h, w = bgr.shape[:2]
        # YuNet sees faces of about 10-300 px: look for small faces first, then shrink for close-ups that fill the picture.
        for side in (1280, 640, 320):
            s = min(1.0, side / max(h, w))
            img = cv2.resize(bgr, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA) if s < 1 else bgr
            self._det.setInputSize((img.shape[1], img.shape[0]))
            rows = self._det.detect(img)[1]
            if rows is not None and len(rows):
                rows = rows.copy()
                rows[:, :14] /= s
                return rows
        return np.empty((0, 15), np.float32)

    @staticmethod
    def _upright(row: np.ndarray) -> bool:
        """The mouth is below the eyes (within 45 degrees)."""
        eyes, mouth = row[4:8].reshape(2, 2).mean(0), row[10:14].reshape(2, 2).mean(0)
        dx, dy = mouth - eyes
        return dy > abs(dx)

    def find(self, page: np.ndarray) -> list[Found]:
        with self._lock:
            # Scans may lie on their side. The detector often still reports a face then, but with the eyes and mouth in the
            # wrong places, which spoils the comparison: look at all four turns and keep the one with the clearest upright faces.
            best, rows, rgb, bgr = 0.0, [], page, cv2.cvtColor(page, cv2.COLOR_RGB2BGR)
            for turn in (None, cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE, cv2.ROTATE_180):
                t_rgb = page if turn is None else cv2.rotate(page, turn)
                t_bgr = cv2.cvtColor(t_rgb, cv2.COLOR_RGB2BGR)
                upright = [r for r in self._detect(t_bgr) if self._upright(r)]
                clear = sum(float(r[14]) for r in upright)
                if clear > best + 0.02:  # a near tie goes to the picture as it is
                    best, rows, rgb, bgr = clear, upright, t_rgb, t_bgr
            out = []
            for row in sorted(rows, key=lambda r: -float(r[14])):
                h, w = bgr.shape[:2]
                x, y, bw, bh = _clip(_pad(row[:4], 0.25), w, h)
                if not bw or not bh:
                    continue
                aligned = self._rec.alignCrop(bgr, row)
                flags = []
                if min(row[2], row[3]) < self.MIN_SIDE:
                    flags.append("too_small")
                if cv2.Laplacian(cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var() < self.MIN_SHARPNESS:
                    flags.append("blurred")
                out.append(Found(_clip(row[:4], w, h), float(row[14]), rgb[y:y + bh, x:x + bw], self._rec.feature(aligned).copy(), flags))
            return out

    def similarity(self, a: np.ndarray, b: np.ndarray) -> float:
        return _cosine(a, b)


# ---------------------------------------------------------------- signatures: Conditional DETR + SigNet
def _signet():
    """SigNet feature network (Hafemann, Sabourin & Oliveira 2017; layer layout from github.com/luizgh/sigver, BSD-3)."""
    from torch import nn

    def conv(i, o, k, stride=1, pad=0):
        return nn.Sequential(OrderedDict(conv=nn.Conv2d(i, o, k, stride, pad, bias=False), bn=nn.BatchNorm2d(o), relu=nn.ReLU()))

    def linear(i, o):
        return nn.Sequential(OrderedDict(fc=nn.Linear(i, o, bias=False), bn=nn.BatchNorm1d(o), relu=nn.ReLU()))

    class SigNet(nn.Module):
        def __init__(self):
            super().__init__()
            self.conv_layers = nn.Sequential(OrderedDict(
                conv1=conv(1, 96, 11, stride=4), maxpool1=nn.MaxPool2d(3, 2), conv2=conv(96, 256, 5, pad=2), maxpool2=nn.MaxPool2d(3, 2),
                conv3=conv(256, 384, 3, pad=1), conv4=conv(384, 384, 3, pad=1), conv5=conv(384, 256, 3, pad=1), maxpool3=nn.MaxPool2d(3, 2)))
            self.fc_layers = nn.Sequential(OrderedDict(fc1=linear(256 * 3 * 5, 2048), fc2=linear(2048, 2048)))

        def forward(self, x):
            return self.fc_layers(self.conv_layers(x).flatten(1))

    return SigNet()


def ink_levels(gray: np.ndarray) -> tuple[float, float]:
    """Typical grey of the ink and of the paper (thin strokes may cover well under 1% of the picture)."""
    threshold, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    ink, paper = gray[gray <= threshold], gray[gray > threshold]
    return (float(np.median(ink)), float(np.median(paper))) if ink.size and paper.size else (0.0, 0.0)


def whole_strokes(gray: np.ndarray, box, margin: float = 0.3) -> tuple[int, int, int, int]:
    """The finder often cuts the ends off long strokes: grow the box to take in every stroke that crosses its edge.
    Strokes running further than the margin (form lines, borders) and nearby text that does not touch are left out."""
    h, w = gray.shape
    x, y, bw, bh = _clip(box, w, h)
    X, Y, W, H = _clip(_pad((x, y, bw, bh), margin), w, h)
    if min(bw, bh, W, H) <= 0:
        return x, y, bw, bh
    window = gray[Y:Y + H, X:X + W]
    dark, light = ink_levels(window)
    _, _, stats, _ = cv2.connectedComponentsWithStats((window <= (dark + light) / 2).astype(np.uint8), connectivity=8)
    x0, y0, x1, y1 = x, y, x + bw, y + bh
    for sx, sy, sw, sh, _area in stats[1:]:
        a, b, c, d = X + sx, Y + sy, X + sx + sw, Y + sy + sh
        crosses = a < x + bw and c > x and b < y + bh and d > y
        runs_out = (sx == 0 and X > 0) or (sy == 0 and Y > 0) or (sx + sw == W and X + W < w) or (sy + sh == H and Y + H < h)
        if crosses and not runs_out:
            x0, y0, x1, y1 = min(x0, a), min(y0, b), max(x1, c), max(y1, d)
    return int(x0), int(y0), int(x1 - x0), int(y1 - y0)


SIGNET_INPUT = (150, 220)  # height, width


def clean_signature(gray: np.ndarray) -> np.ndarray | None:
    """Prepares a signature for SigNet: ink on black, centred by weight, 150x220. None when there is no ink.

    Follows the authors' steps (remove background, centre, invert, resize) with two changes that were measured to matter
    when the two scans differ in resolution or are pure black and white:
      - ink darkness is stretched to the full range instead of cut at a threshold, so thin or grey strokes survive;
      - every signature is brought to the same size, because the scan resolution is unknown."""
    dark, light = ink_levels(gray)
    if light <= dark:
        return None
    mask = (gray <= (dark + light) / 2).astype(np.uint8)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    big = stats[:, cv2.CC_STAT_AREA] >= max(8, 0.002 * int(mask.sum()))  # smaller ones are specks
    big[0] = False  # the paper
    ink = big[labels]
    if not ink.any():
        return None
    ys, xs = np.where(ink)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    soft = np.clip((light - gray.astype(np.float32)) / (light - dark), 0, 1)
    soft[soft < 0.15] = 0  # paper texture
    soft[cv2.dilate(ink.astype(np.uint8), np.ones((5, 5), np.uint8)) == 0] = 0  # specks away from the strokes
    cut = soft[y0:y1, x0:x1]
    H, W = SIGNET_INPUT
    scale = min(H * 0.9 / cut.shape[0], W / cut.shape[1])
    cut = cv2.resize(cut, (max(1, round(cut.shape[1] * scale)), max(1, round(cut.shape[0] * scale))),
                     interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC).clip(0, 1)
    h, w = cut.shape
    top = int(np.clip(H / 2 - (ys.mean() - y0) * scale, 0, H - h))
    left = int(np.clip(W / 2 - (xs.mean() - x0) * scale, 0, W - w))
    out = np.zeros((H, W), np.uint8)
    out[top:top + h, left:left + w] = (cut * 255).astype(np.uint8)
    return out


class SignatureEngine:
    name = "Conditional DETR + SigNet"
    versions = {"detector": "tech4humans/conditional-detr-50-signature-detector@9582471", "matcher": "SigNet (GPDS weights, non-commercial)"}
    MIN_CONFIDENCE = 0.5
    MIN_WIDTH, MIN_HEIGHT = 60, 20  # px
    MIN_CONTRAST = 40  # grey levels between paper and ink
    FAR = 30.0  # SigNet distance that counts as similarity 0

    def __init__(self):
        import torch
        from safetensors.torch import load_file
        from transformers import AutoConfig, ConditionalDetrForObjectDetection

        torch.set_num_threads(int(os.environ.get("TORCH_THREADS", "2")))
        self._torch = torch
        config = AutoConfig.from_pretrained(MODELS_DIR / "signature-detector", local_files_only=True)
        config.use_pretrained_backbone = False  # the weights are in our file: never go to the network for them
        self._det = ConditionalDetrForObjectDetection.from_pretrained(MODELS_DIR / "signature-detector", config=config, local_files_only=True).eval()
        self._net = _signet()
        self._net.load_state_dict(load_file(MODELS_DIR / "signet.safetensors"))
        self._net.eval()
        self._lock = threading.Lock()  # one inference at a time keeps memory use flat

    def _boxes(self, page: np.ndarray) -> list[tuple[tuple[float, float, float, float], float]]:
        torch = self._torch
        h, w = page.shape[:2]
        img = cv2.resize(page, (640, 640), interpolation=cv2.INTER_AREA if max(h, w) > 640 else cv2.INTER_LINEAR).astype(np.float32) / 255
        img = (img - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])
        with torch.inference_mode():
            out = self._det(pixel_values=torch.from_numpy(img.transpose(2, 0, 1)[None].copy()), pixel_mask=torch.ones(1, 640, 640, dtype=torch.long))
        scores = out.logits[0].sigmoid().max(-1).values.numpy()
        keep = scores >= self.MIN_CONFIDENCE
        rects = [((cx - bw / 2) * w, (cy - bh / 2) * h, bw * w, bh * h) for cx, cy, bw, bh in out.pred_boxes[0].numpy()[keep].tolist()]
        order = cv2.dnn.NMSBoxes([[int(v) for v in r] for r in rects], scores[keep].tolist(), self.MIN_CONFIDENCE, 0.4) if rects else []
        return [(rects[i], float(scores[keep][i])) for i in np.array(order).ravel()]

    def describe(self, page: np.ndarray, box=None, confidence: float = 0.0) -> Found:
        """One signature inside `box`; the whole picture when there is no box."""
        h, w = page.shape[:2]
        tight = whole_strokes(cv2.cvtColor(page, cv2.COLOR_RGB2GRAY), box) if box is not None else (0, 0, w, h)
        x, y, bw, bh = _clip(_pad(tight, 0.02), w, h)
        crop = page[y:y + bh, x:x + bw]
        flags, embedding = [], None
        if tight[2] < self.MIN_WIDTH or tight[3] < self.MIN_HEIGHT:
            flags.append("too_small")
        gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY) if crop.size else np.full((1, 1), 255, np.uint8)
        dark, light = ink_levels(gray)
        if light - dark < self.MIN_CONTRAST:
            flags.append("low_contrast")
        clean = clean_signature(gray) if "low_contrast" not in flags else None
        if clean is None:
            if "low_contrast" not in flags:
                flags.append("no_ink")
        else:
            torch = self._torch
            with torch.inference_mode():
                embedding = self._net(torch.from_numpy(clean.astype(np.float32) / 255)[None, None]).numpy()[0]
        return Found(tight, confidence, crop, embedding, flags)

    def _on_sheet(self, page: np.ndarray, times: float):
        """Finds signatures with the picture placed on an empty, page-shaped sheet of the same paper colour."""
        h, w = page.shape[:2]
        W = round(max(w, h * 0.7) * times)
        H = round(W * 1.414)
        y, x = (H - h) // 2, (W - w) // 2
        sheet = np.full((H, W, 3), np.median(page.reshape(-1, 3), axis=0), np.uint8)
        sheet[y:y + h, x:x + w] = page
        moved = [((b[0] - x, b[1] - y, b[2], b[3]), c) for b, c in self._boxes(sheet)]
        return [(b, c) for b, c in moved if min(_clip(b, w, h)[2:]) > 0]

    def find(self, page: np.ndarray) -> list[Found]:
        """The finder was trained on whole upright documents. A picture that is only a signature is usually wide, and
        looks wrong to it unless it is shown on a sheet of paper, so the order of the attempts depends on the shape."""
        h, w = page.shape[:2]
        sheets = [lambda: self._on_sheet(page, 1.5), lambda: self._on_sheet(page, 2.5)]
        attempts = [*sheets, lambda: self._boxes(page)] if w > h else [lambda: self._boxes(page), *sheets]
        with self._lock:
            boxes = next((found for attempt in attempts if (found := attempt())), [])
            if len(boxes) == 1:  # one signature holding most of the ink: the picture is that signature, so keep all of it
                gray = cv2.cvtColor(page, cv2.COLOR_RGB2GRAY)
                dark, light = ink_levels(gray)
                ink = gray <= (dark + light) / 2
                bx, by, bw, bh = _clip(boxes[0][0], w, h)
                if light - dark >= self.MIN_CONTRAST and ink[by:by + bh, bx:bx + bw].sum() >= 0.5 * ink.sum():
                    return [self.describe(page, None, boxes[0][1])]
            return [self.describe(page, b, c) for b, c in boxes]

    def similarity(self, a: np.ndarray, b: np.ndarray) -> float:
        """SigNet was trained on distances, which separate people better here than the angle between vectors does.
        The distance (0 = identical, about 20 for unrelated signatures) is turned into a 1.0 to 0.0 similarity."""
        return max(0.0, 1.0 - float(np.linalg.norm(a - b)) / self.FAR)
