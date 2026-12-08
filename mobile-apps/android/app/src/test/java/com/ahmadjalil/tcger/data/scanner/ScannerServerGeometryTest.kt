package com.ahmadjalil.tcger.data.scanner

import com.ahmadjalil.tcger.domain.DataSourceMode
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class ScannerServerGeometryTest {
    private val quad = listOf(ScannerServerPoint(-0.1, 0.0), ScannerServerPoint(0.9, 0.0),
        ScannerServerPoint(0.9, 1.0), ScannerServerPoint(-0.1, 1.0))
    private fun fixture() = ScannerServerGeometry(1, ScannerServerGeometry.PIPELINE,
        ScannerServerGeometry.ImageSize(100, 200), listOf(ScannerServerDetection("card-1", 0.9, quad)),
        ScannerServerGeometry.Timings(1.0, 2.0, 3.0),
        ScannerServerGeometry.Models(ScannerServerGeometry.PROPOSAL_SHA, ScannerServerGeometry.REFINER_SHA), false)

    @Test fun oldOptionsSelectPrecisionButLocalAndNonfinalInputsNeverUpload() {
        val mode = ScannerOptionsJson.decode("{}").outlineMode
        assertEquals(ScannerOutlineMode.SERVER_PRECISION, mode)
        assertTrue(mode.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.AUTOMATIC, "camera"))
        assertTrue(mode.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.AUTOMATIC, "photo-library"))
        assertTrue(mode.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.AUTOMATIC, "automatic-final"))
        assertFalse(mode.permitsUpload(DataSourceMode.ON_DEVICE, true, ScannerRecognitionEngine.AUTOMATIC, "camera"))
        assertFalse(mode.permitsUpload(DataSourceMode.SERVER, false, ScannerRecognitionEngine.AUTOMATIC, "camera"))
        assertFalse(mode.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.ON_DEVICE_OCR, "camera"))
        for (source in listOf("automatic-camera", "demo-card", "demo-binder", "binder-pocket-1", "manual-crop-retry", "production-replay")) {
            assertFalse(source, mode.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.AUTOMATIC, source))
        }
        assertFalse(ScannerOutlineMode.LOCAL.permitsUpload(DataSourceMode.SERVER, true, ScannerRecognitionEngine.AUTOMATIC, "camera"))
    }

    @Test fun exteriorGeometryIsPreservedWithoutClaimingPrintedOrientation() {
        val response = fixture().validated(100, 200)
        assertEquals(-0.1, response.detections.single().orderedCorners.first().x, 0.0)
        assertFalse(response.printedOrientationKnown)
        assertThrows(IllegalArgumentException::class.java) { response.validated(200, 100) }
    }

    @Test fun crossedReversedTinyUnboundedAndNonfiniteQuadsAreRejected() {
        val invalid = listOf(quad.reversed(), listOf(quad[0], quad[2], quad[1], quad[3]),
            listOf(ScannerServerPoint(0.0, 0.0), ScannerServerPoint(0.01, 0.0), ScannerServerPoint(0.01, 0.01), ScannerServerPoint(0.0, 0.01)),
            quad.toMutableList().apply { this[0] = ScannerServerPoint(-0.3, 0.0) },
            quad.toMutableList().apply { this[0] = ScannerServerPoint(Double.NaN, 0.0) })
        invalid.forEach { assertFalse(ScannerServerDetection("card", 0.8, it).isValid) }
        assertFalse(ScannerServerDetection("card", Double.POSITIVE_INFINITY, quad).isValid)
    }

    @Test fun wrongSchemaPinsTimingAndDuplicateIdsAreRejected() {
        val fixture = fixture()
        val invalid = listOf(fixture.copy(schemaVersion = 2), fixture.copy(pipeline = "other"),
            fixture.copy(printedOrientationKnown = true),
            fixture.copy(models = fixture.models.copy(refinerSha256 = "0".repeat(64))),
            fixture.copy(timings = fixture.timings.copy(totalMs = -1.0)),
            fixture.copy(detections = fixture.detections + fixture.detections),
            fixture.copy(detections = (0..100).map { fixture.detections.single().copy(id = "card-$it") }))
        invalid.forEach { value -> assertThrows(IllegalArgumentException::class.java) { value.validated(100, 200) } }
    }

    @Test fun oversizedCanvasAndWrongDimensionsAreRejected() {
        val fixture = fixture().copy(image = ScannerServerGeometry.ImageSize(6000, 6000))
        assertThrows(IllegalArgumentException::class.java) { fixture.validated(6000, 6000) }
    }

    @Test fun typedCodecRequiresFieldsAndIgnoresFutureServerMetadata() {
        val codec = Json { ignoreUnknownKeys = true }
        val encoded = codec.encodeToString(ScannerServerGeometry.serializer(), fixture())
        val withFuture = encoded.dropLast(1) + ",\"futureServerField\":true}"
        assertEquals(fixture(), codec.decodeFromString<ScannerServerGeometry>(withFuture).validated(100, 200))
        assertThrows(Exception::class.java) { codec.decodeFromString<ScannerServerGeometry>("{\"schemaVersion\":1}") }
    }
}
