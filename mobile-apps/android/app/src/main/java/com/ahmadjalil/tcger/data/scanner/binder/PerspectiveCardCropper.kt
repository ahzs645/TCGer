package com.ahmadjalil.tcger.data.scanner.binder

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import com.ahmadjalil.tcger.data.scanner.ScannerServerDetection
import kotlin.math.hypot

/** Perspective-corrects a validated card quad to the iOS scanner's 720x1000 crop contract. */
object PerspectiveCardCropper {
    const val DEFAULT_WIDTH = 720
    const val DEFAULT_HEIGHT = 1000

    fun crop(
        source: Bitmap,
        quad: ScannerCropQuad,
        outputWidth: Int = DEFAULT_WIDTH,
        outputHeight: Int = DEFAULT_HEIGHT,
    ): Bitmap {
        require(source.width > 0 && source.height > 0) { "source dimensions must be positive" }
        require(quad.isValid) { "crop quad is invalid" }
        require(outputWidth > 0 && outputHeight > 0) { "output dimensions must be positive" }

        val sourcePoints = quad.corners.flatMap { point ->
            listOf(point.x * source.width, point.y * source.height)
        }.toFloatArray()
        return cropCoordinates(source, sourcePoints, outputWidth, outputHeight)
    }

    /** A separate validated server type preserves exterior corners. The
     * black canvas supplies missing pixels without moving an off-frame edge. */
    fun crop(source: Bitmap, detection: ScannerServerDetection): Bitmap {
        require(source.width > 0 && source.height > 0 && detection.isValid)
        val corners = detection.orderedCorners
        fun distance(a: Int, b: Int) = hypot((corners[a].x - corners[b].x) * source.width,
                                           (corners[a].y - corners[b].y) * source.height)
        val landscape = distance(0, 1) + distance(2, 3) > distance(1, 2) + distance(3, 0)
        val first = if (landscape) 1 else 0
        val sourcePoints = (0..3).flatMap {
            val p = corners[(first + it) % 4]
            listOf((p.x * source.width).toFloat(), (p.y * source.height).toFloat())
        }.toFloatArray()
        return cropCoordinates(source, sourcePoints, DEFAULT_WIDTH, DEFAULT_HEIGHT)
    }

    private fun cropCoordinates(source: Bitmap, sourcePoints: FloatArray, outputWidth: Int, outputHeight: Int): Bitmap {
        val destinationPoints = floatArrayOf(
            0f, 0f,
            outputWidth.toFloat(), 0f,
            outputWidth.toFloat(), outputHeight.toFloat(),
            0f, outputHeight.toFloat(),
        )
        val transform = Matrix()
        check(transform.setPolyToPoly(sourcePoints, 0, destinationPoints, 0, 4)) {
            "crop quad could not be perspective transformed"
        }

        return Bitmap.createBitmap(outputWidth, outputHeight, Bitmap.Config.ARGB_8888).also { output ->
            Canvas(output).apply {
                drawColor(Color.BLACK)
                drawBitmap(source, transform, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
            }
        }
    }
}
