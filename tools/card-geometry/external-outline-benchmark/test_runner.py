"""Small geometry-contract tests; no images, model downloads or network calls."""
import unittest
import numpy as np
from PIL import Image
from benchmark_geometry import Truth
from run_benchmark import canonical_results, refine_baseline, quality_slices


def result(quad, score=.03):
    return canonical_results([{"quad": quad, "score": score}], 200, 100, "a"*64)


class GeometryContractTests(unittest.TestCase):
    def test_native_sharpness_and_normalization(self):
        prediction = result([[20,10],[180,10],[180,90],[20,90]])[0]
        self.assertEqual(prediction["confidence"], .03)
        self.assertEqual(prediction["corners"][0]["point"], {"x":.1,"y":.1})
        self.assertIsNone(prediction["cornerOrderConfidence"])

    def test_rejects_tiny_or_nonfinite_geometry(self):
        self.assertEqual(result([[0,0],[1,0],[1,1],[0,1]], 1), [])
        with self.assertRaises(ValueError):
            result([[float("nan"),0],[180,10],[180,90],[20,90]])

    def test_roi_uses_predictions_and_maps_back_without_fallback(self):
        class OutlineOfInput:
            def predict(self, rgb):
                h,w=rgb.shape[:2]
                return [{"quad":[[0,0],[w,0],[w,h],[0,h]],"score":.7}]
        image=Image.new("RGB",(200,100))
        baseline=result([[20,10],[180,10],[180,90],[20,90]])
        mapped=refine_baseline(OutlineOfInput(),image,baseline)
        self.assertEqual(mapped[0]["quad"], [[4.,2.],[196.,2.],[196.,98.],[4.,98.]])
        self.assertEqual(refine_baseline(OutlineOfInput(),image,[]), [])

    def test_cyclic_error_excludes_imported_fitted_corners(self):
        geometry=((.1,.1),(.9,.1),(.9,.9),(.1,.9))
        truths=[]
        for index, source in enumerate(("human", "maskFit")):
            corners=[{"coordinateKnown":True,"cornerSource":source,"point":{"x":x,"y":y},"visibility":"visible"} for x,y in geometry]
            truths.append(Truth("photo",index,"single_handheld","real",200,100,
                                {"corners":corners,"orientationKnown":True},geometry,"quad"))
        # One prediction cannot be credited to both overlapping targets.
        predictions=result([[180,10],[180,90],[20,90],[20,10]], .7)
        summary=quality_slices(truths,{"photo":predictions},["human","synthetic"])
        self.assertEqual(summary["all"]["targets"],2)
        self.assertEqual(summary["all"]["found"],1)
        self.assertEqual(summary["all"]["cornerErrorEligibleTargets"],1)
        self.assertEqual(summary["otherReferences"]["cyclicNormalizedCornerErrorOnFound"]["count"],0)
        self.assertEqual(summary["humanCorners"]["cyclicNormalizedCornerErrorOnFound"]["mean"],0)


if __name__ == "__main__":
    unittest.main()
