"""Bounded image decoding and the process-wide model/inference lifecycle."""

from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
import logging
import os
from pathlib import Path
import threading
from time import monotonic
import warnings

from PIL import Image, ImageOps, UnidentifiedImageError

from .pipeline import GeometryPipeline


LOG = logging.getLogger("card_geometry")


@dataclass(frozen=True)
class Settings:
    cache_dir: Path = Path("/models")
    token: str = ""
    max_bytes: int = 10 * 1024 * 1024
    max_pixels: int = 24_000_000
    max_side: int = 16_384
    threads: int = 2
    retry_seconds: float = 30.0

    @classmethod
    def from_env(cls):
        return cls(
            cache_dir=Path(os.environ.get("CARD_GEOMETRY_CACHE_DIR", "/models")),
            token=os.environ.get("CARD_GEOMETRY_SERVICE_TOKEN", ""),
        )


class ImageInputError(ValueError):
    def __init__(self, message: str, *, too_large: bool = False):
        super().__init__(message)
        self.too_large = too_large


def decode_image(data: bytes, settings: Settings) -> Image.Image:
    if not data:
        raise ImageInputError("Image body is empty")
    if len(data) > settings.max_bytes:
        raise ImageInputError("Image body exceeds the 10 MiB limit", too_large=True)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as encoded:
                if encoded.format not in {"JPEG", "PNG", "WEBP"}:
                    raise ImageInputError("Only JPEG, PNG and WebP images are supported")
                width, height = encoded.size
                if width < 1 or height < 1 or width * height > settings.max_pixels:
                    raise ImageInputError("Image exceeds the 24 megapixel limit", too_large=True)
                # A very narrow, very long image can fit the area limit but
                # explode when the fixed 192 px context is added on all sides.
                if max(width, height) > settings.max_side:
                    raise ImageInputError("Image side exceeds the 16384 pixel limit", too_large=True)
                if getattr(encoded, "n_frames", 1) != 1:
                    raise ImageInputError("Animated images are not supported")
                # Decode only after checking dimensions, and make image-space
                # geometry agree with the corrected dimensions in the response.
                encoded.load()
                return ImageOps.exif_transpose(encoded).convert("RGB")
    except ImageInputError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        raise ImageInputError("Image exceeds the decoded pixel limit", too_large=True) from error
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as error:
        raise ImageInputError("Image bytes could not be decoded") from error


class Runtime:
    """One lazy background initializer and at most one capture in flight.

    Health checks start warmup, so callers can wait for availability without
    first uploading a photo. Failed initialization may retry after a cooldown.
    """

    def __init__(self, settings: Settings, loader=GeometryPipeline.load):
        self.settings = settings
        self._loader = loader
        self._state_lock = threading.Lock()
        self._capture_lock = threading.Lock()
        self._state = "not_started"
        self._retry_at = 0.0
        self._pipeline = None

    def ensure_started(self) -> str:
        with self._state_lock:
            if self._state == "not_started" or (self._state == "unavailable" and monotonic() >= self._retry_at):
                self._state = "starting"
                threading.Thread(target=self._initialize, name="geometry-model-loader", daemon=True).start()
            return self._state

    def _initialize(self):
        try:
            pipeline = self._loader(self.settings.cache_dir, self.settings.threads)
        except Exception as error:
            # Never put HF credentials, signed URLs, request data, or framework
            # exception messages/stacks in HTTP responses or service logs.
            LOG.warning("Geometry initialization failed (%s)", type(error).__name__)
            with self._state_lock:
                self._state = "unavailable"
                self._retry_at = monotonic() + self.settings.retry_seconds
            return
        with self._state_lock:
            self._pipeline = pipeline
            self._state = "ready"

    def acquire_capture(self) -> bool:
        return self._capture_lock.acquire(blocking=False)

    def release_capture(self):
        self._capture_lock.release()

    def infer_bytes(self, data: bytes) -> dict:
        if self._pipeline is None:
            raise RuntimeError("Geometry is unavailable")
        image = decode_image(data, self.settings)
        try:
            return self._pipeline.infer(image)
        finally:
            image.close()
