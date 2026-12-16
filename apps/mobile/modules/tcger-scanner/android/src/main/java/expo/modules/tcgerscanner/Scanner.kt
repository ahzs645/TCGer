package expo.modules.tcgerscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.ahmadjalil.tcger.data.scanner.binder.cropCoordinates
import com.ahmadjalil.tcger.data.scanner.model.ArcFaceCardRecognizer
import com.ahmadjalil.tcger.data.scanner.model.ArcFaceRecognitionDecision
import com.ahmadjalil.tcger.data.scanner.model.ArcFaceRecognitionResult
import com.ahmadjalil.tcger.data.scanner.model.ScannerAssetInstallStatus
import com.ahmadjalil.tcger.data.scanner.model.ScannerAssetStore
import com.ahmadjalil.tcger.data.scanner.model.ScannerModelAvailability
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Model state is device-wide and contains no account or collection data. */
internal class Scanner(private val context: Context) {
    private val assets by lazy { ScannerAssetStore(context) }
    private val mutex = Mutex()
    private var loadedGame: String? = null
    private var loaded: ArcFaceCardRecognizer? = null
    private var closed = false

    private fun release() {
        loaded?.close()
        loaded = null
        loadedGame = null
    }

    suspend fun close() = mutex.withLock {
        closed = true
        release()
    }

    suspend fun diagnostics(install: String?, verify: Boolean) = withContext(Dispatchers.IO) {
        mutex.withLock {
            check(!closed)
            if (install != null) {
                require(install in assets.availableDownloadGames)
                if (install == loadedGame) release()
                assets.install(install)
                val status = assets.status(install)
                if (status is ScannerAssetInstallStatus.Failed) error(status.message)
                check(assets.installedRuntime(install) != null) { "Scanner model installation failed" }
            }
            assets.availableDownloadGames.associateWith { game ->
                val contract = assets.installedRuntime(game)?.contract
                buildMap<String, String> {
                    put("state", if (contract == null) "Download required" else "Installed")
                    if (contract != null) {
                        put("encoder", "ArcFace")
                        put("version", contract.version)
                        put("references", contract.expectedCardCount.toString())
                        put("normalization", contract.acceptancePolicy.queryNormalization.name)
                        if (verify) {
                            val probe = ArcFaceCardRecognizer.availability(context, game, assets)
                            put("verification", when (probe) {
                                is ScannerModelAvailability.Unavailable -> probe.reason
                                ScannerModelAvailability.Available -> "Verified"
                            })
                        }
                    }
                }
            }
        }
    }

    // Only normalized photos from Expo's image manipulator can be opened.
    private fun image(uri: String): File {
        val source = Uri.parse(uri)
        require(source.scheme == "file")
        val file = File(requireNotNull(source.path)).canonicalFile
        require(file.path.startsWith(context.cacheDir.canonicalPath + File.separator) &&
            file.isFile && file.length() in 1L..32_000_000L) { "Invalid scanner image" }
        return file
    }

    suspend fun recognize(uri: String, game: String, hint: String) = withContext(Dispatchers.Default) {
        mutex.withLock {
            check(!closed)
            require(game in assets.availableDownloadGames)
            val file = image(uri)
            // Gate the image before set filtering can hide background matches.
            val thumb = requireNotNull(BitmapFactory.decodeFile(file.path,
                BitmapFactory.Options().apply { inSampleSize = 8 }))
            val sample = try {
                val pixels = IntArray(thumb.width * thumb.height)
                thumb.getPixels(pixels, 0, thumb.width, 0, 0, thumb.width, thumb.height)
                if (hasCardContrast(pixels)) backSample(pixels, thumb.width, thumb.height) else null
            } finally { thumb.recycle() }
            if (sample == null) return@withLock mapOf(
                "cards" to emptyList<Any>(), "confidence" to 0.0,
                "clearFrame" to true, "reviewRequired" to true,
                "diagnostics" to mapOf("reason" to "blank"),
            )
            if (game != loadedGame) {
                release()
                loaded = ArcFaceCardRecognizer.load(context, game, assets)
                loadedGame = game
            }
            val set = hint.trim().ifEmpty { null }
            val result = checkNotNull(loaded).recognize(file.readBytes(), setCode = set)
            scanReport(result, game, set) + ("backSample" to sample)
        }
    }

    suspend fun footerInput(uri: String): ByteArray = withContext(Dispatchers.IO) { image(uri).readBytes() }

    suspend fun crop(uri: String, points: List<Double>): String = withContext(Dispatchers.Default) {
        require(points.size == 8 && points.all { it in 0.0..1.0 })
        val path = image(uri).path
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, size)
        require(size.outWidth > 0 && size.outHeight > 0 && size.outWidth.toLong() * size.outHeight <= 32_000_000)
        val source = requireNotNull(BitmapFactory.decodeFile(path))
        val result = try {
            val corners = FloatArray(8) { i ->
                (points[i] * if (i % 2 == 0) source.width else source.height).toFloat()
            }
            cropCoordinates(source, corners, 720, 1000)
        } finally {
            source.recycle()
        }
        val output = File.createTempFile("card-", ".jpg", context.cacheDir)
        try {
            output.outputStream().use { check(result.compress(Bitmap.CompressFormat.JPEG, 92, it)) }
            Uri.fromFile(output).toString()
        } catch (failure: Throwable) {
            output.delete()
            throw failure
        } finally {
            result.recycle()
        }
    }
}

// Never infer an exact printing from an artwork match alone. Keep ambiguous
// candidates available for manual review and suppress rejected background hits.
internal fun scanReport(result: ArcFaceRecognitionResult, game: String, set: String?): Map<String, Any> {
    val accepted = result.decision as? ArcFaceRecognitionDecision.Accepted
    val rejected = result.decision as? ArcFaceRecognitionDecision.Rejected
    val primary = accepted?.match ?: rejected?.bestMatch
    val eligible = accepted != null || rejected?.reason == ArcFaceRecognitionDecision.Rejected.Reason.AMBIGUOUS
    val matches = if (eligible && primary != null) listOf(primary) + result.matches else emptyList()
    val printings = matches.flatMap { it.card.exactPrintingRows() }
        .filter { set == null || it.setCode.equals(set, ignoreCase = true) }
        .distinctBy { it.cardId }
    val exact = accepted?.match?.card?.exactPrintingRows()
        ?.filter { set == null || it.setCode.equals(set, ignoreCase = true) }?.singleOrNull()
    return mapOf(
        "cards" to printings.map { card ->
            buildMap<String, String> {
                put("id", card.cardId)
                put("name", card.name)
                put("tcg", game)
                card.setCode?.let { put("setCode", it) }
                card.setName?.let { put("setName", it) }
                card.collectorNumber?.let { put("collectorNumber", it) }
                card.rarity?.let { put("rarity", it) }
                card.imageURL?.let { put("imageUrl", it) }
            }
        },
        "confidence" to (accepted?.match?.similarity?.coerceIn(0.0, 1.0) ?: 0.0),
        "reviewRequired" to (exact == null || printings.firstOrNull()?.cardId != exact.cardId),
        "diagnostics" to mapOf(
            "engine" to "ArcFace",
            "decision" to (rejected?.reason?.name ?: "ACCEPTED"),
            "preprocessMs" to result.preprocessMs,
            "inferenceMs" to result.inferenceMs,
            "searchMs" to result.searchMs,
        ),
    )
}

private fun luma(pixel: Int) = (299 * ((pixel ushr 16) and 255) +
    587 * ((pixel ushr 8) and 255) + 114 * (pixel and 255) + 500) / 1000

// Reuse the contrast thumbnail. Only the 10 x 10 interior of the 12 x 12
// grid is used for comparison, independent of the camera's aspect ratio.
internal fun backSample(pixels: IntArray, width: Int, height: Int): List<Int> {
    if (width < 12 || height < 12) return emptyList()
    return List(100) { cell ->
        val col = cell % 10 + 1
        val row = cell / 10 + 1
        var sum = 0
        var count = 0
        for (y in row * height / 12 until (row + 1) * height / 12) {
            for (x in col * width / 12 until (col + 1) * width / 12) {
                sum += luma(pixels[y * width + x])
                count++
            }
        }
        (sum + count / 2) / count
    }
}

internal fun hasCardContrast(pixels: IntArray): Boolean {
    if (pixels.isEmpty()) return false
    val hist = IntArray(256)
    for (pixel in pixels) hist[luma(pixel)]++
    var low = 0
    var high = 255
    var left = pixels.size / 100
    var right = left
    while (low < 255 && hist[low] <= left) left -= hist[low++]
    while (high > 0 && hist[high] <= right) right -= hist[high--]
    return high - low >= 12
}
