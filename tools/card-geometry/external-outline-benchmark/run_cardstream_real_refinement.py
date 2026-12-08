#!/usr/bin/env python3
"""Fixed real-release follow-up for Cardstream, selected after the full-photo run.

Uses the unchanged benchmark implementation and exactly the same 10% padded
baseline proposals, confidence gate and structural filters. Repeats full-photo
inference as a consistency check, then scores region refinement on all 600 real
photos. No thresholds are tuned and the synthetic release is not evaluated.
"""
from __future__ import annotations

import copy
import sys

import run_benchmark as benchmark


def main():
    benchmark.CONFIG = copy.deepcopy(benchmark.CONFIG)
    benchmark.CONFIG["releases"] = {"real": benchmark.CONFIG["releases"]["real"]}
    benchmark.REFINERS = set(benchmark.REFINERS) | {"cardstream"}
    sys.argv = [sys.argv[0], "--models", "cardstream"]
    benchmark.main()


if __name__ == "__main__":
    main()
