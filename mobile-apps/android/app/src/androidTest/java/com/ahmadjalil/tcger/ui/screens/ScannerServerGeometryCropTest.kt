package com.ahmadjalil.tcger.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import androidx.exifinterface.media.ExifInterface
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.ahmadjalil.tcger.data.scanner.ScannerServerDetection
import com.ahmadjalil.tcger.data.scanner.ScannerServerPoint
import com.ahmadjalil.tcger.data.scanner.binder.PerspectiveCardCropper
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class ScannerServerGeometryCropTest {
    @Test fun exteriorCropPadsMissingPixelsWithoutClampingCorners() {
        val source = Bitmap.createBitmap(100, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }
        val detection = ScannerServerDetection("card-1", 0.9, listOf(
            ScannerServerPoint(-0.1, 0.0), ScannerServerPoint(0.9, 0.0),
            ScannerServerPoint(0.9, 1.0), ScannerServerPoint(-0.1, 1.0),
        ))
        val crop = PerspectiveCardCropper.crop(source, detection)
        try {
            assertEquals(720, crop.width)
            assertEquals(1000, crop.height)
            assertEquals(Color.BLACK, crop.getPixel(10, 500))
            assertEquals(Color.RED, crop.getPixel(300, 500))
            assertEquals(-0.1, detection.quad.first().x, 0.0)
        } finally { crop.recycle(); source.recycle() }
    }

    @Test fun renderedJpegRemovesExifRotationAndUsesOrientedPixelDimensions() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val file = File.createTempFile("geometry-exif-", ".jpg", context.cacheDir)
        val source = Bitmap.createBitmap(120, 240, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.BLUE) }
        try {
            file.outputStream().use { assertTrue(source.compress(Bitmap.CompressFormat.JPEG, 94, it)) }
            ExifInterface(file).apply {
                setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_ROTATE_90.toString())
                saveAttributes()
            }
            val upright = decodeUprightScannerBitmap(file.readBytes())
            try {
                assertEquals(240, upright.width)
                assertEquals(120, upright.height)
                val rendered = decodeUprightScannerBitmap(upright.toJpeg(92))
                try {
                    assertEquals(upright.width, rendered.width)
                    assertEquals(upright.height, rendered.height)
                } finally { rendered.recycle() }
            } finally { upright.recycle() }
        } finally { source.recycle(); file.delete() }
    }
}
