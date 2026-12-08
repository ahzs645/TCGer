package com.ahmadjalil.tcger.data.remote

import com.ahmadjalil.tcger.data.scanner.ScannerServerGeometry
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody

/** Runs inside the repository's session watcher. No image leaves the device
 * until the authenticated service reports the pinned runtime is available. */
internal object ScannerGeometryTransport {
    suspend fun fetch(api: TCGerApi, auth: String, jpeg: ByteArray, width: Int, height: Int): ScannerServerGeometry? =
        withTimeout(45_000) {
            if (!api.scannerGeometryAvailability(auth).validated().available) return@withTimeout null
            api.scannerGeometry(auth,
                MultipartBody.Part.createFormData("image", "capture.jpg", jpeg.toRequestBody("image/jpeg".toMediaType())),
            ).validated(width, height)
        }
}
