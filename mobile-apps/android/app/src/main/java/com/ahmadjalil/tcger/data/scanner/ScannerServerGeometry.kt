// @tcger-feature {"id":"scanner.geometry.yoloCardstream","platform":"android","status":"implemented","modes":["server"],"requires":["authenticated-server"],"limitation":"Final captures use the configured server's pinned YOLO11s and Cardstream runtime; previews, demos and On-Device remain local. Requires a running geometry service."}
package com.ahmadjalil.tcger.data.scanner

import com.ahmadjalil.tcger.domain.DataSourceMode
import kotlinx.serialization.Serializable

@Serializable
enum class ScannerOutlineMode(val displayName: String) {
    SERVER_PRECISION("Precision (Server)"),
    LOCAL("Local Outlines");

    fun permitsUpload(mode: DataSourceMode, hasToken: Boolean, engine: ScannerRecognitionEngine, source: String): Boolean =
        this == SERVER_PRECISION && mode == DataSourceMode.SERVER && hasToken &&
            engine != ScannerRecognitionEngine.ON_DEVICE_OCR && source in setOf("camera", "photo-library", "automatic-final")
}

/** Exterior quads are separate from the manual editor's clamped coordinates. */
@Serializable
data class ScannerServerPoint(val x: Double, val y: Double)

@Serializable
data class ScannerServerGeometryAvailability(val available: Boolean, val pipeline: String, val reason: String? = null) {
    fun validated(): ScannerServerGeometryAvailability {
        require(pipeline == ScannerServerGeometry.PIPELINE && reason in setOf(null, "not_configured", "starting", "unavailable"))
        return this
    }
}

@Serializable
data class ScannerServerDetection(val id: String, val confidence: Double, val quad: List<ScannerServerPoint>) {
    val isValid: Boolean
        get() {
            if (id.isEmpty() || id.length > 100 || !confidence.isFinite() || confidence !in 0.0..1.0 || quad.size != 4) return false
            if (quad.any { !it.x.isFinite() || !it.y.isFinite() || it.x !in -0.25..1.25 || it.y !in -0.25..1.25 }) return false
            var twiceArea = 0.0
            for (i in 0..3) {
                val a = quad[i]; val b = quad[(i + 1) % 4]; val c = quad[(i + 2) % 4]
                twiceArea += a.x * b.y - b.x * a.y
                if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 1e-10) return false
            }
            return twiceArea / 2 >= 0.001 - 1e-10
        }

    /** Choose a cyclic start only; never clamp or rearrange the polygon. */
    val orderedCorners: List<ScannerServerPoint>
        get() {
            require(isValid) { "Invalid server outline" }
            val first = quad.indices.minBy { quad[it].x + quad[it].y }
            return (0..3).map { quad[(first + it) % 4] }
        }
}

@Serializable
data class ScannerServerGeometry(
    val schemaVersion: Int,
    val pipeline: String,
    val image: ImageSize,
    val detections: List<ScannerServerDetection>,
    val timings: Timings,
    val models: Models,
    val printedOrientationKnown: Boolean,
) {
    @Serializable data class ImageSize(val width: Int, val height: Int)
    @Serializable data class Timings(val proposalMs: Double, val refinementMs: Double, val totalMs: Double)
    @Serializable data class Models(val proposalSha256: String, val refinerSha256: String)

    fun validated(width: Int, height: Int): ScannerServerGeometry {
        require(schemaVersion == 1 && pipeline == PIPELINE && !printedOrientationKnown) { "Unsupported outline response" }
        require(image.width == width && image.height == height && width in 1..24_000 && height in 1..24_000 && width.toLong() * height <= MAX_PIXELS) { "Outline image dimensions differ from the capture" }
        require(models.proposalSha256 == PROPOSAL_SHA && models.refinerSha256 == REFINER_SHA) { "Outline model revision differs from the measured pipeline" }
        require(listOf(timings.proposalMs, timings.refinementMs, timings.totalMs).all { it.isFinite() && it >= 0 }) { "Invalid outline timing" }
        require(detections.size <= 100 && detections.map { it.id }.toSet().size == detections.size && detections.all { it.isValid }) { "Invalid server outlines" }
        return this
    }

    companion object {
        const val PIPELINE = "yolo11s-cardstream-v1"
        const val PROPOSAL_SHA = "0f5bc3e2509c98837b4c57745af55b75f5acac5739a76d68122c46f0b9995327"
        const val REFINER_SHA = "49ed13661765c7a09118000e5f2f6fa3e59071d1e4676ed0b2523b60e052ba2d"
        const val MAX_PIXELS = 24_000_000L
        const val MAX_BYTES = 10 * 1024 * 1024
    }
}
