"""Where the head positions come from.

The counter only needs head centres, one frame at a time, so the model behind them can
be replaced without touching anything else. A detector is any object with:

    heads(frame, index, region) -> array (N, 2) of head centres (x, y) in frame pixels

`frame` is a BGR image, `index` the frame's number in the video (0 = first), and
`region` the box (x0, y0, x1, y1) the counter cares about; heads outside it are not used.
"""
from pathlib import Path
from typing import Protocol

import numpy as np

from .truth import HEAD_FROM_TOP, heads_by_frame, load_tracks


class HeadDetector(Protocol):
    def heads(self, frame: np.ndarray, index: int, region: tuple[int, int, int, int]) -> np.ndarray: ...


class YoloHeads:
    """A YOLO model run through the `ultralytics` package.

    Licence: ultralytics is AGPL-3.0 and most public head weights are non-commercial.
    Fine for the hackathon; replace this class before the counter ships in a product.
    """

    def __init__(self, weights: str | Path, boxes: str = "head", confidence: float = 0.25,
                 image_size: int = 960, class_id: int | None = None):
        """`boxes` is what the model outlines: "head", or "body" for a person model
        (the head is then taken near the top of each box; `class_id` defaults to COCO's person)."""
        if boxes not in ("head", "body"):
            raise ValueError('boxes must be "head" or "body"')
        try:
            from ultralytics import YOLO
        except ImportError as error:
            raise SystemExit("The YOLO detector needs the ultralytics package:  pip install ultralytics") from error
        self._model = YOLO(str(weights), task="detect")
        self._body = boxes == "body"
        self._confidence = confidence
        self._image_size = image_size
        self._classes = [class_id] if class_id is not None else ([0] if self._body else None)

    def heads(self, frame: np.ndarray, index: int, region: tuple[int, int, int, int]) -> np.ndarray:
        x0, y0, x1, y1 = region
        if self._body:          # a body box needs the whole person in view, so only the sides are cut
            y0, y1 = 0, frame.shape[0]
        result = self._model.predict(frame[y0:y1, x0:x1], conf=self._confidence, imgsz=self._image_size,
                                     classes=self._classes, verbose=False)[0]
        box = result.boxes.xyxy.cpu().numpy().reshape(-1, 4)
        x = (box[:, 0] + box[:, 2]) / 2
        y = box[:, 1] + (box[:, 3] - box[:, 1]) * (HEAD_FROM_TOP if self._body else 0.5)
        return np.column_stack([x + x0, y + y0])


class AnnotatedHeads:
    """Head positions read from an annotation file instead of a model.

    This is a perfect detector. Counting with it shows how far off the counter itself
    is, separately from any model's mistakes.
    """

    def __init__(self, path: str | Path, boxes: str = "head", classes: tuple[int, ...] | None = None,
                 first_frame: int = 1):
        """`first_frame` is the number the annotation file gives the video's first frame."""
        self._frames = heads_by_frame(load_tracks(path, boxes, classes))
        self._first = first_frame

    def heads(self, frame: np.ndarray, index: int, region: tuple[int, int, int, int]) -> np.ndarray:
        return self._frames.get(index + self._first, np.empty((0, 2)))
