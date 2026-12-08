"""Internal HTTP boundary for server-assisted capture geometry.

Authentication of end users belongs to Express. An optional shared Bearer
token additionally authenticates Express to this private-network service.
"""

from __future__ import annotations

import hmac
import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from card_geometry.artifacts import PIPELINE
from card_geometry.runtime import ImageInputError, Runtime, Settings


def error_response(status: int, code: str, message: str) -> JSONResponse:
    headers = {"Retry-After": "3"} if status == 503 else None
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status, headers=headers)


def create_app(runtime: Runtime | None = None, settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    runtime = runtime or Runtime(settings)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.state.geometry_runtime = runtime

    def authorized(request: Request) -> bool:
        if not settings.token:
            return True
        supplied = request.headers.get("authorization", "")
        return hmac.compare_digest(supplied.encode("utf-8"), ("Bearer " + settings.token).encode("utf-8"))

    @app.get("/healthz")
    async def health(request: Request):
        if not authorized(request):
            return error_response(401, "unauthorized", "Service authentication required")
        state = runtime.ensure_started()
        ready = state == "ready"
        return JSONResponse(
            {"pipeline": PIPELINE, "ready": ready, "status": state},
            status_code=200 if ready else 503,
        )

    @app.post("/v1/geometry")
    async def geometry(request: Request):
        if not authorized(request):
            return error_response(401, "unauthorized", "Service authentication required")
        content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if content_type not in {"image/jpeg", "image/png", "image/webp", "application/octet-stream"}:
            return error_response(400, "unsupported_image_type", "Use JPEG, PNG or WebP image bytes")
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                length = int(content_length)
                if length < 0:
                    raise ValueError("negative")
            except ValueError:
                return error_response(400, "invalid_length", "Invalid Content-Length")
            if length > settings.max_bytes:
                return error_response(413, "image_too_large", "Image body exceeds the 10 MiB limit")
        state = runtime.ensure_started()
        if state != "ready":
            return error_response(503, "geometry_" + state, "Card outline service is starting or unavailable")
        # Acquire before receiving the body: only one full image may be held
        # and decoded for inference, and there is no unbounded inference queue.
        if not runtime.acquire_capture():
            return error_response(503, "geometry_busy", "Card outline service is busy")
        try:
            body = bytearray()
            async for chunk in request.stream():
                if len(body) + len(chunk) > settings.max_bytes:
                    return error_response(413, "image_too_large", "Image body exceeds the 10 MiB limit")
                body.extend(chunk)
            result = await run_in_threadpool(runtime.infer_bytes, bytes(body))
            return JSONResponse(result)
        except ImageInputError as error:
            return error_response(413 if error.too_large else 400, "image_too_large" if error.too_large else "invalid_image", str(error))
        except ClientDisconnect:
            return error_response(400, "image_interrupted", "Image upload was interrupted")
        except Exception as error:
            logging.getLogger("card_geometry").warning("Geometry inference failed (%s)", type(error).__name__)
            return error_response(503, "geometry_unavailable", "Card outline service is unavailable")
        finally:
            runtime.release_capture()

    return app


app = create_app()
