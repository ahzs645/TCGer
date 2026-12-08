from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from io import BytesIO
from pathlib import Path
import sys
import threading
import unittest

from PIL import Image
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import create_app
from card_geometry.runtime import Runtime, Settings


def encoded_image(width=8, height=12, *, orientation=None, format="JPEG"):
    stream = BytesIO()
    kwargs = {}
    if orientation is not None:
        exif = Image.Exif()
        exif[274] = orientation
        kwargs["exif"] = exif
    Image.new("RGB", (width, height), (240, 30, 10)).save(stream, format=format, **kwargs)
    return stream.getvalue()


class FakePipeline:
    def __init__(self, hook=None):
        self.hook = hook
        self.sizes = []

    def infer(self, image):
        self.sizes.append(image.size)
        if self.hook:
            self.hook()
        return {"image": {"width": image.width, "height": image.height}, "detections": []}


def ready_client(settings=None, pipeline=None):
    settings = settings or Settings()
    pipeline = pipeline or FakePipeline()
    runtime = Runtime(settings, loader=lambda *_: pipeline)
    runtime._initialize()
    return TestClient(create_app(runtime, settings)), runtime, pipeline


class ServiceTests(unittest.TestCase):
    def test_health_starts_background_warmup_without_a_photo(self):
        started, finish = threading.Event(), threading.Event()
        def loader(*_):
            started.set()
            finish.wait(5)
            return FakePipeline()
        settings = Settings()
        runtime = Runtime(settings, loader=loader)
        client = TestClient(create_app(runtime, settings))
        try:
            first = client.get("/healthz")
            self.assertEqual(first.status_code, 503)
            self.assertEqual(first.json()["status"], "starting")
            self.assertTrue(started.wait(1))
            self.assertEqual(client.get("/healthz").status_code, 503)
            self.assertEqual(client.post("/v1/geometry", content=encoded_image(), headers={"content-type":"image/jpeg"}).status_code, 503)
        finally:
            finish.set()

    def test_health_ready_and_shared_token_on_both_routes(self):
        settings = Settings(token="test-service-secret")
        client, _, _ = ready_client(settings)
        for route in ("/healthz", "/v1/geometry"):
            call = client.get if route == "/healthz" else client.post
            self.assertEqual(call(route).status_code, 401)
            self.assertEqual(call(route, headers={"Authorization":"Bearer wrong"}).status_code, 401)
        health = client.get("/healthz", headers={"Authorization":"Bearer test-service-secret"})
        self.assertEqual(health.status_code, 200)
        self.assertTrue(health.json()["ready"])
        self.assertEqual(health.json()["pipeline"], "yolo11s-cardstream-v1")

    def test_exif_transpose_precedes_inference_and_dimension_response(self):
        client, _, pipeline = ready_client()
        response = client.post("/v1/geometry", content=encoded_image(8, 12, orientation=6), headers={"Content-Type":"image/jpeg"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(pipeline.sizes, [(12, 8)])
        self.assertEqual(response.json()["image"], {"width":12,"height":8})

    def test_structured_invalid_type_invalid_image_and_pixel_limit(self):
        client, _, pipeline = ready_client(replace(Settings(), max_pixels=50))
        bad_type = client.post("/v1/geometry", content=b"not-image", headers={"Content-Type":"text/plain"})
        bad_image = client.post("/v1/geometry", content=b"not-image", headers={"Content-Type":"application/octet-stream"})
        too_large = client.post("/v1/geometry", content=encoded_image(), headers={"Content-Type":"image/jpeg"})
        self.assertEqual([bad_type.status_code, bad_image.status_code, too_large.status_code], [400,400,413])
        self.assertEqual(bad_image.json()["error"]["code"], "invalid_image")
        self.assertEqual(too_large.json()["error"]["code"], "image_too_large")
        self.assertEqual(pipeline.sizes, [])

    def test_declared_and_streamed_byte_limits_and_release_after_error(self):
        client, runtime, _ = ready_client(replace(Settings(), max_bytes=30))
        declared = client.post("/v1/geometry", content=b"x", headers={"Content-Type":"image/png", "Content-Length":"31"})
        streamed = client.post("/v1/geometry", content=iter([b"x"*20,b"y"*20]), headers={"Content-Type":"image/png"})
        self.assertEqual(declared.status_code, 413)
        self.assertEqual(streamed.status_code, 413)
        self.assertTrue(runtime.acquire_capture())
        runtime.release_capture()

    def test_long_thin_image_cannot_bypass_context_memory_bound(self):
        client, _, pipeline = ready_client(replace(Settings(), max_pixels=100, max_side=10))
        response = client.post("/v1/geometry", content=encoded_image(1,12), headers={"Content-Type":"image/jpeg"})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(pipeline.sizes, [])

    def test_still_webp_works_with_declared_and_octet_stream_types(self):
        client, _, pipeline = ready_client()
        data = encoded_image(8, 12, format="WEBP")
        for content_type in ("image/webp", "application/octet-stream"):
            response = client.post("/v1/geometry", content=data, headers={"Content-Type":content_type})
            self.assertEqual(response.status_code, 200)
        self.assertEqual(pipeline.sizes, [(8,12),(8,12)])

    def test_animated_webp_is_rejected_before_inference(self):
        client, _, pipeline = ready_client()
        stream = BytesIO()
        first = Image.new("RGB", (8,12), (255,0,0))
        second = Image.new("RGB", (8,12), (0,255,0))
        first.save(stream, format="WEBP", save_all=True, append_images=[second], duration=100, loop=0)
        response = client.post("/v1/geometry", content=stream.getvalue(), headers={"Content-Type":"image/webp"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("Animated", response.json()["error"]["message"])
        self.assertEqual(pipeline.sizes, [])

    def test_concurrent_capture_rejected_while_health_remains_responsive(self):
        running, finish = threading.Event(), threading.Event()
        def block():
            running.set()
            if not finish.wait(5):
                raise RuntimeError("test timeout")
        client, _, _ = ready_client(pipeline=FakePipeline(block))
        with ThreadPoolExecutor(max_workers=1) as pool:
            first = pool.submit(client.post, "/v1/geometry", content=encoded_image(), headers={"Content-Type":"image/jpeg"})
            try:
                self.assertTrue(running.wait(2))
                self.assertEqual(client.get("/healthz").status_code, 200)
                second = client.post("/v1/geometry", content=encoded_image(), headers={"Content-Type":"image/jpeg"})
                self.assertEqual(second.status_code, 503)
                self.assertEqual(second.json()["error"]["code"], "geometry_busy")
            finally:
                finish.set()
            self.assertEqual(first.result(timeout=2).status_code, 200)

    def test_inference_exception_is_sanitized_and_lock_released(self):
        def fail():
            raise RuntimeError("HF_TOKEN=not-a-real-secret")
        client, runtime, _ = ready_client(pipeline=FakePipeline(fail))
        response = client.post("/v1/geometry", content=encoded_image(), headers={"Content-Type":"image/jpeg"})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("HF_TOKEN", response.text)
        self.assertNotIn("Traceback", response.text)
        self.assertTrue(runtime.acquire_capture())
        runtime.release_capture()

    def test_failed_initialization_remains_unavailable_during_cooldown(self):
        calls = []
        def fail(*_):
            calls.append(True)
            raise RuntimeError("signed-url-secret")
        runtime = Runtime(Settings(retry_seconds=60), loader=fail)
        runtime._initialize()
        client = TestClient(create_app(runtime, runtime.settings))
        response = client.get("/healthz")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["status"], "unavailable")
        self.assertEqual(len(calls), 1)
        self.assertNotIn("signed-url", response.text)


if __name__ == "__main__":
    unittest.main()
