package expo.modules.tcgerscanner

import com.ahmadjalil.tcger.data.scanner.model.ArcFaceRecognitionDecision
import com.ahmadjalil.tcger.data.scanner.model.ArcFaceRecognitionResult
import com.ahmadjalil.tcger.data.scanner.model.CardEmbeddingMatch
import com.ahmadjalil.tcger.data.scanner.model.CardEmbeddingMetadata
import com.ahmadjalil.tcger.data.scanner.model.CardEmbeddingPrinting
import org.junit.Assert.assertEquals
import org.junit.Test

class ScannerTest {
    @Test fun uniformFramesAndIsolatedNoiseNeverQualify() {
        assertEquals(false, hasCardContrast(IntArray(1000) { if (it < 10) 0xffffff else 0x808080 }))
        assertEquals(false, hasCardContrast(IntArray(100) { if (it % 2 == 0) 0x101010 else 0x181818 }))
        assertEquals(true, hasCardContrast(IntArray(100) { if (it < 20) 0 else 0xffffff }))
    }

    @Test fun cardBackGridSkipsBordersAndPreservesOrientation() {
        val pixels = IntArray(24 * 36) { i ->
            val row = i / 24 / 3
            val col = i % 24 / 2
            (row * 12 + col) * 0x010101
        }
        val grid = backSample(pixels, 24, 36)
        assertEquals(100, grid.size)
        assertEquals(listOf(13, 14, 15), grid.take(3))
        assertEquals(130, grid.last())
        assertEquals(emptyList<Int>(), backSample(IntArray(4), 2, 2))
    }

    private val match = CardEmbeddingMatch(
        0, 0.98, CardEmbeddingMetadata(
            0, "family", "Test Card", game = "pokemon",
            printings = listOf(
                CardEmbeddingPrinting("a", setCode = "FIRST"),
                CardEmbeddingPrinting("b", setCode = "SECOND"),
            ),
        ),
    )

    private fun report(decision: ArcFaceRecognitionDecision, hint: String? = null) = scanReport(
        ArcFaceRecognitionResult(decision, listOf(match), 0.0, 0.0, 0.0, floatArrayOf()), "pokemon", hint,
    )

    private fun ids(result: Map<String, Any>) =
        (result["cards"] as List<*>).map { (it as Map<*, *>)["id"] }

    @Test fun artworkFamiliesRequireReviewUnlessTheSetIdentifiesOnePrinting() {
        val accepted = ArcFaceRecognitionDecision.Accepted(match, null)
        val family = report(accepted)
        assertEquals(listOf("a", "b"), ids(family))
        assertEquals(true, family["reviewRequired"])
        val exact = report(accepted, "second")
        assertEquals(listOf("b"), ids(exact))
        assertEquals(false, exact["reviewRequired"])
        assertEquals(0.98, exact["confidence"])
        val missing = report(accepted, "THIRD")
        assertEquals(emptyList<String>(), ids(missing))
        assertEquals(true, missing["reviewRequired"])
    }

    @Test fun ambiguityAllowsManualSelectionAndRejectedBackgroundFramesStayEmpty() {
        for (reason in ArcFaceRecognitionDecision.Rejected.Reason.entries) {
            val result = report(ArcFaceRecognitionDecision.Rejected(reason, match, 0.0))
            val ambiguous = reason == ArcFaceRecognitionDecision.Rejected.Reason.AMBIGUOUS
            assertEquals(if (ambiguous) listOf("a", "b") else emptyList<String>(), ids(result))
            assertEquals(0.0, result["confidence"])
            assertEquals(true, result["reviewRequired"])
        }
    }
}
