"""Cloud-only ONNX weight-storage experiments; original compute stays FP32.

These transforms shrink serialized initializers. ONNX Runtime may expand them
while optimizing/loading, so file-size savings do not promise memory or speed
savings. They change weight values and require decoded-geometry validation.
No model is fetched or opened at import time.
"""

from __future__ import annotations

from collections import Counter, defaultdict
import hashlib
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


MODES = ("fp16-storage", "int8-weight-storage")
MIN_ELEMENTS = 512


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _nested_names(graph) -> set[str]:
    """Over-approximate subgraph references; skipping shadowed names is safe."""
    names: set[str] = set()
    for node in graph.node:
        for attribute in node.attribute:
            children = ([attribute.g] if attribute.type == onnx.AttributeProto.GRAPH else
                        list(attribute.graphs) if attribute.type == onnx.AttributeProto.GRAPHS else [])
            for child in children:
                names.update(value.name for value in (*child.input, *child.output, *child.value_info))
                names.update(value.name for value in child.initializer)
                for child_node in child.node:
                    names.update(child_node.input)
                    names.update(child_node.output)
                names.update(_nested_names(child))
    return names


def _weight_axis(node, index: int, shape: tuple[int, ...]) -> int | None:
    if node.domain not in ("", "ai.onnx") or index != 1:
        return None
    if node.op_type == "Conv" and len(shape) >= 3:
        return 0
    if node.op_type == "MatMul" and len(shape) >= 2:
        return len(shape) - 1
    if node.op_type == "Gemm" and len(shape) == 2:
        attributes = {item.name: helper.get_attribute_value(item) for item in node.attribute}
        transposed = attributes.get("transB", 0)
        if transposed not in (0, 1):
            return None
        return 0 if transposed else 1
    return None


def compact_model(source: Path, target: Path, mode: str) -> dict:
    """Write a compact storage variant, leaving source and graph I/O intact.

    FP16 stores eligible FLOAT initializers as half values and restores their
    original names/types with Cast. INT8 stores only unambiguous Conv/MatMul/
    Gemm weights, symmetric per output channel, with DequantizeLinear to FLOAT.
    INT8 retains biases and other unsupported operands. FP16 can round any
    eligible large FLOAT initializer, including bias/norm/position constants.
    No activation arithmetic, decoder thresholds, or original arithmetic nodes
    are changed. Graph-input and subgraph-referenced initializers are skipped.
    """
    source, target = Path(source), Path(target)
    if mode not in MODES:
        raise ValueError(f"Unknown compaction mode: {mode}")
    if source.resolve() == target.resolve():
        raise ValueError("Compaction target must differ from the source")
    model = onnx.load(str(source), load_external_data=True)
    onnx.checker.check_model(model)
    standard_opset = next((item.version for item in model.opset_import if item.domain in ("", "ai.onnx")), 0)
    if standard_opset < 13:
        raise ValueError("Storage probe requires ONNX opset 13 or later")
    if model.graph.sparse_initializer:
        raise ValueError("Sparse initializers are outside this bounded probe")

    graph = model.graph
    original_inputs = [item.SerializeToString() for item in graph.input]
    original_outputs = [item.SerializeToString() for item in graph.output]
    original_nodes = list(graph.node)
    original_node_bytes = [item.SerializeToString() for item in original_nodes]
    graph_inputs = {item.name for item in graph.input}
    subgraph_names = _nested_names(graph)
    names = graph_inputs | {item.name for item in graph.initializer}
    names.update(item.name for item in (*graph.output, *graph.value_info))
    for node in original_nodes:
        names.add(node.name)
        names.update(node.input)
        names.update(node.output)
    names.update(subgraph_names)

    def fresh(base: str) -> str:
        name, suffix = base, 0
        while name in names:
            suffix += 1
            name = f"{base}_{suffix}"
        names.add(name)
        return name

    consumers = defaultdict(list)
    for node in original_nodes:
        for index, name in enumerate(node.input):
            consumers[name].append((node, index))

    initializers, restore_nodes = [], []
    skipped = Counter()
    changed = Counter()
    error_sum, error_square_sum, error_maximum = 0.0, 0.0, 0.0
    original_float_bytes, original_changed_bytes, stored_changed_bytes = 0, 0, 0
    axis_counts = Counter()
    for initializer in graph.initializer:
        def retain(reason: str) -> None:
            initializers.append(initializer)
            skipped[reason] += 1

        if initializer.data_type != TensorProto.FLOAT:
            retain("notFloat32")
            continue
        value = numpy_helper.to_array(initializer)
        original_float_bytes += value.nbytes
        if value.size < MIN_ELEMENTS:
            retain("smallTensor")
            continue
        if initializer.name in graph_inputs:
            retain("graphInput")
            continue
        if initializer.name in subgraph_names:
            retain("subgraphReference")
            continue
        if not np.isfinite(value).all():
            retain("nonfinite")
            continue
        if np.max(np.abs(value)) > np.finfo(np.float16).max:
            retain("outsideFloat16Range")
            continue

        packed_name = fresh(initializer.name + "__compact")
        restore_name = fresh(initializer.name + "__restore_fp32")
        if mode == "fp16-storage":
            packed = value.astype(np.float16)
            reconstructed = packed.astype(np.float32)
            packed_initializers = [numpy_helper.from_array(packed, packed_name)]
            restore = helper.make_node("Cast", [packed_name], [initializer.name],
                                       name=restore_name, to=TensorProto.FLOAT)
        else:
            users = consumers[initializer.name]
            axes = [_weight_axis(node, index, value.shape) for node, index in users]
            if not axes or any(axis is None for axis in axes) or len(set(axes)) != 1:
                retain("ambiguousOrUnsupportedWeightUse")
                continue
            axis = axes[0]
            reduce_axes = tuple(index for index in range(value.ndim) if index != axis)
            # Compute in FP64 so even very small finite FP32 weights cannot
            # overflow during division. DQ scales remain representable FP32.
            maximum = np.max(np.abs(value.astype(np.float64)), axis=reduce_axes)
            scale = np.maximum(maximum / 127.0, np.finfo(np.float32).tiny).astype(np.float32)
            scale = np.where(maximum == 0, np.float32(1.0), scale)
            broadcast = [1] * value.ndim
            broadcast[axis] = value.shape[axis]
            reshaped_scale = scale.reshape(broadcast)
            packed = np.clip(np.rint(value.astype(np.float64) / reshaped_scale), -127, 127).astype(np.int8)
            reconstructed = packed.astype(np.float32) * reshaped_scale
            scale_name = fresh(initializer.name + "__compact_scale")
            zero_name = fresh(initializer.name + "__compact_zero")
            packed_initializers = [numpy_helper.from_array(packed, packed_name),
                                   numpy_helper.from_array(scale, scale_name),
                                   numpy_helper.from_array(np.zeros(scale.shape, dtype=np.int8), zero_name)]
            restore = helper.make_node("DequantizeLinear", [packed_name, scale_name, zero_name],
                                       [initializer.name], name=restore_name, axis=axis)
            axis_counts[str(axis)] += 1

        difference = np.abs(reconstructed.astype(np.float64) - value.astype(np.float64))
        error_sum += float(difference.sum())
        error_square_sum += float(np.square(difference).sum())
        error_maximum = max(error_maximum, float(difference.max()))
        original_changed_bytes += value.nbytes
        stored_changed_bytes += sum(numpy_helper.to_array(item).nbytes for item in packed_initializers)
        initializers.extend(packed_initializers)
        restore_nodes.append(restore)
        changed["tensors"] += 1
        changed["elements"] += int(value.size)

    del graph.initializer[:]
    graph.initializer.extend(initializers)
    del graph.node[:]
    graph.node.extend([*restore_nodes, *original_nodes])
    assert [item.SerializeToString() for item in graph.input] == original_inputs
    assert [item.SerializeToString() for item in graph.output] == original_outputs
    assert [item.SerializeToString() for item in graph.node[len(restore_nodes):]] == original_node_bytes
    onnx.checker.check_model(model, full_check=True)
    if not changed["tensors"]:
        raise ValueError("No eligible weight tensors were compacted")
    target.parent.mkdir(parents=True, exist_ok=True)
    onnx.save_model(model, str(target), save_as_external_data=False)
    # Validate the serialized artifact, including topological order and types.
    onnx.checker.check_model(str(target), full_check=True)
    count = changed["elements"]
    return {
        "mode": mode, "sourceBytes": source.stat().st_size, "bytes": target.stat().st_size,
        "sourceSha256": _sha256(source), "sha256": _sha256(target),
        "sourceFloat32InitializerBytes": original_float_bytes,
        "convertedTensors": changed["tensors"], "convertedElements": count,
        "convertedOriginalBytes": original_changed_bytes,
        "convertedStoredBytesIncludingScales": stored_changed_bytes,
        "skippedInitializers": dict(sorted(skipped.items())),
        "perChannelAxes": dict(sorted(axis_counts.items())),
        "addedOperators": dict(Counter(node.op_type for node in restore_nodes)),
        "weightRounding": {"maximumAbsoluteError": error_maximum,
                           "meanAbsoluteError": error_sum / count,
                           "rootMeanSquareError": (error_square_sum / count) ** .5},
        "checkerPassed": True, "originalArithmeticNodesPreserved": True,
        "originalGraphIOPreserved": True, "activationQuantization": False,
        "scope": "Compact weight storage; original FP32 arithmetic and IO. Loading may expand weights; no RAM or speed guarantee.",
    }
