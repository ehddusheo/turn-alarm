"""Pack the SigLIP 2 ONNX token table for browser and Android distribution.

Run with NumPy and ONNX: python ai/pack-siglip-text.py SOURCE.onnx DEST.onnx
"""

import argparse
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def pack(source, destination):
    model = onnx.load(source)
    graph = model.graph
    table = next(
        weight for weight in graph.initializer
        if weight.name == "text_model.embeddings.token_embedding.weight"
    )
    lookup = next(node for node in graph.node if table.name in node.input)
    index = list(graph.node).index(lookup)
    token_ids, output = lookup.input[1], lookup.output[0]

    count, width = table.dims
    weights = numpy_helper.to_array(table)
    packed = np.empty((count, width // 2), dtype=np.uint8)
    offsets = np.empty((count, 1), dtype=np.float32)
    scales = np.empty_like(offsets)
    for start in range(0, count, 4096):
        rows = weights[start:start + 4096].astype(np.float32)
        low = rows.min(axis=1, keepdims=True)
        span = rows.max(axis=1, keepdims=True) - low
        scale = np.where(span > 0, span / 15, 1)
        values = np.rint((rows - low) / scale).clip(0, 15).astype(np.uint8)
        end = start + len(rows)
        packed[start:end] = values[:, :width // 2] | (values[:, width // 2:] << 4)
        offsets[start:end] = low
        scales[start:end] = scale

    destination.parent.mkdir(parents=True, exist_ok=True)
    data_file = destination.with_name(destination.name + "_data")
    packed.tofile(data_file)
    data = TensorProto()
    data.name = "packed_tokens"
    data.data_type = TensorProto.UINT8
    data.dims.extend(packed.shape)
    data.data_location = TensorProto.EXTERNAL
    entry = data.external_data.add()
    entry.key, entry.value = "location", data_file.name
    graph.initializer.remove(table)
    graph.initializer.extend([
        data,
        numpy_helper.from_array(offsets, "token_offsets"),
        numpy_helper.from_array(scales, "token_scales"),
        numpy_helper.from_array(np.array(16, dtype=np.int32), "nibble_base"),
    ])
    ops = [
        ("Gather", ["packed_tokens", token_ids], "packed_rows", {}),
        ("Cast", ["packed_rows"], "integer_rows", {"to": TensorProto.INT32}),
        ("Mod", ["integer_rows", "nibble_base"], "low_nibbles", {}),
        ("Div", ["integer_rows", "nibble_base"], "high_nibbles", {}),
        ("Concat", ["low_nibbles", "high_nibbles"], "unpacked_rows", {"axis": -1}),
        ("Cast", ["unpacked_rows"], "float_rows", {"to": TensorProto.FLOAT}),
        ("Gather", ["token_scales", token_ids], "row_scales", {}),
        ("Gather", ["token_offsets", token_ids], "row_offsets", {}),
        ("Mul", ["float_rows", "row_scales"], "scaled_rows", {}),
        ("Add", ["scaled_rows", "row_offsets"], "restored_rows", {}),
        ("Cast", ["restored_rows"], output, {"to": TensorProto.FLOAT16}),
    ]
    del graph.node[index]
    for offset, (op, inputs, result, attributes) in enumerate(ops):
        graph.node.insert(index + offset, helper.make_node(op, inputs, [result], **attributes))
    onnx.save(model, destination)
    onnx.checker.check_model(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    pack(args.source, args.destination)
