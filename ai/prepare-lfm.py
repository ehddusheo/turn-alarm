"""Prepare pinned LFM2.5-VL ONNX weights for ONNX Runtime Web.

Requires NumPy and ONNX. Supply the upstream model directory and a destination.
The embedding export uses standard ONNX ops to unpack only the requested rows.
"""
import argparse
import json
import shutil
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


DECODER = 'decoder_model_merged_q4f16.onnx'
VISION = 'vision_encoder_q4f16.onnx'
EMBED = 'embed_tokens_q4f16.onnx'


def split_decoder(source, destination):
    model = onnx.load(source, load_external_data=False)
    tensors = [tensor for tensor in model.graph.initializer if tensor.external_data]
    limit = 93 * 1024 * 1024
    chunks = 0
    outputs = []
    try:
        for tensor in tensors:
            fields = {item.key: item.value for item in tensor.external_data}
            length = int(fields['length'])
            if length > limit:
                raise ValueError(f'{tensor.name} is larger than one asset')
            if not outputs or outputs[-1].tell() + length > limit:
                suffix = '' if not outputs else f'_{len(outputs)}'
                outputs.append(destination.with_name(destination.name + '_data' + suffix).open('wb'))
            output = outputs[-1]
            offset = output.tell()
            with (source.parent / fields['location']).open('rb') as weights:
                weights.seek(int(fields.get('offset', '0')))
                output.write(weights.read(length))
            tensor.ClearField('external_data')
            for key, value in [('location', Path(output.name).name), ('offset', str(offset)), ('length', str(length))]:
                entry = tensor.external_data.add()
                entry.key, entry.value = key, value
        chunks = len(outputs)
    finally:
        for output in outputs:
            output.close()
    onnx.save(model, destination)
    return chunks


def replace_gather(source, destination):
    model = onnx.load(source)
    original, cast = model.graph.node
    packed, token_ids, scales, zero = original.input
    by_name = {item.name: item for item in model.graph.initializer}
    packed_zero = numpy_helper.to_array(by_name[zero])
    unpacked_zero = np.stack((packed_zero & 15, packed_zero >> 4), axis=-1).reshape(65536, 32)
    model.graph.initializer.remove(by_name[zero])
    model.graph.initializer.extend([numpy_helper.from_array(unpacked_zero, zero)])
    for name, value in [
        ('last_axis', [-1]), ('base', 16),
        ('blocks', [0, 0, 32, 32]), ('hidden', [0, 0, 1024]),
    ]:
        dtype = np.int32 if name == 'base' else np.int64
        model.graph.initializer.append(numpy_helper.from_array(np.array(value, dtype=dtype), name))
    model.graph.ClearField('node')
    operations = [
        ('Gather', [packed, token_ids], 'packed_rows', {}),
        ('Cast', ['packed_rows'], 'integer_rows', {'to': TensorProto.INT32}),
        ('Mod', ['integer_rows', 'base'], 'low_nibbles', {}),
        ('Div', ['integer_rows', 'base'], 'high_nibbles', {}),
        ('Unsqueeze', ['low_nibbles', 'last_axis'], 'low_pairs', {}),
        ('Unsqueeze', ['high_nibbles', 'last_axis'], 'high_pairs', {}),
        ('Concat', ['low_pairs', 'high_pairs'], 'pairs', {'axis': -1}),
        ('Reshape', ['pairs', 'blocks'], 'blocks_integer', {}),
        ('Cast', ['blocks_integer'], 'values', {'to': TensorProto.FLOAT}),
        ('Gather', [zero, token_ids], 'zeros', {}),
        ('Cast', ['zeros'], 'zeros_float', {'to': TensorProto.FLOAT}),
        ('Unsqueeze', ['zeros_float', 'last_axis'], 'zero_per_block', {}),
        ('Gather', [scales, token_ids], 'scales', {}),
        ('Cast', ['scales'], 'scales_float', {'to': TensorProto.FLOAT}),
        ('Unsqueeze', ['scales_float', 'last_axis'], 'scale_per_block', {}),
        ('Sub', ['values', 'zero_per_block'], 'centered', {}),
        ('Mul', ['centered', 'scale_per_block'], 'dequantized', {}),
        ('Reshape', ['dequantized', 'hidden'], 'rows', {}),
        ('Cast', ['rows'], cast.input[0], {'to': TensorProto.FLOAT16}),
    ]
    for kind, inputs, output, attrs in operations:
        model.graph.node.append(helper.make_node(kind, inputs, [output], **attrs))
    model.graph.node.append(cast)
    model.doc_string = 'Modified for Hankan. Standard operators unpack requested 4-bit embedding rows on ONNX Runtime Web.'
    onnx.save_model(model, destination, save_as_external_data=True, all_tensors_to_one_file=True,
                    location=destination.name + '_data', size_threshold=1024)
    onnx.checker.check_model(destination)


def prepare(source, destination):
    destination_onnx = destination / 'onnx'
    destination_onnx.mkdir(parents=True, exist_ok=True)
    for file in source.glob('*.json'):
        shutil.copyfile(file, destination / file.name)
    for name in [VISION, VISION + '_data']:
        shutil.copyfile(source / 'onnx' / name, destination_onnx / name)
    replace_gather(source / 'onnx' / EMBED, destination_onnx / EMBED)
    chunks = split_decoder(source / 'onnx' / DECODER, destination_onnx / DECODER)
    config = json.loads((source / 'config.json').read_text())
    config['transformers.js_config']['use_external_data_format'] = {DECODER: chunks, VISION: 1, EMBED: 1}
    (destination / 'config.json').write_text(json.dumps(config, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    prepare(args.source, args.destination)
