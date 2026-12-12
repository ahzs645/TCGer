package com.ahmadjalil.tcger.data.scanner.binder

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint

/** Maps the caller's four ordered source corners into a portrait card. */
internal fun cropCoordinates(source: Bitmap, sourcePoints: FloatArray, outputWidth: Int, outputHeight: Int): Bitmap {
    require(sourcePoints.size == 8 && sourcePoints.all { it.isFinite() })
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
