import {
  AutoModelForImageTextToText,
  AutoProcessor,
  CLIPVisionModelWithProjection,
  RawImage,
  dot,
  env,
} from './ai/v1/runtime/transformers.min.js';

const id = 'HuggingFaceTB/SmolVLM2-500M-Video-Instruct';
const revision = '4cde9d208e19519c36917aa170fffc7e381aa0ad';
const modelFiles = {
  'onnx/embed_tokens_quantized.onnx': 47_309_344,
  'onnx/decoder_model_merged_q4.onnx': 229_119_396,
  'onnx/vision_encoder_q4f16.onnx': 57_691_749,
};
const totalBytes = Object.values(modelFiles).reduce((sum, bytes) => sum + bytes, 0);
const bundled = self.location.hostname === 'appassets.androidplatform.net';
env.allowLocalModels = true;
env.allowRemoteModels = !bundled;
env.localModelPath = new URL('./ai/v1/models/', import.meta.url).href;
if (bundled) {
  env.useBrowserCache = false;
}
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
env.backends.onnx.wasm.wasmPaths = new URL('./ai/v1/runtime/', import.meta.url).href;
let loading;
let report;
let queue = Promise.resolve();

function model() {
  if (loading) return loading;
  const transfers = new Map();
  const progress_callback = (event) => {
    const expected = modelFiles[event.file];
    if (!expected) return;
    if (event.status === 'done') transfers.set(event.file, expected);
    if (event.status === 'progress') transfers.set(event.file, Math.min(event.loaded || 0, expected));
    const downloaded = [...transfers.values()].reduce((sum, bytes) => sum + bytes, 0);
    const percent = Math.floor(Math.min(99, (100 * downloaded) / totalBytes));
    report?.(`판독 모델 준비 중 (${percent}%)`);
  };
  loading = Promise.all([
    AutoProcessor.from_pretrained(id, { revision }),
    AutoModelForImageTextToText.from_pretrained(id, {
      revision,
      device: 'wasm',
      dtype: { embed_tokens: 'q8', decoder_model_merged: 'q4', vision_encoder: 'q4f16' },
      progress_callback,
    }),
  ]).catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

const contrast = {
  book: {
    match: [
      'an open book showing two facing pages',
      'a book with its pages spread open',
      'a photo of an open book being read',
    ],
    reject: [
      'a closed book showing its front cover',
      'a closed book',
      'a book cover with the title visible',
      'a closed hardcover book viewed from above',
      'a stack of closed books',
      'a blank notebook',
      'a close-up view of the page edges of a closed book from the side',
      'the tightly stacked page edges of a book with its covers closed',
      'the blank cover of a closed book held in one hand',
      'a hardcover book with the cover closed held by a person',
    ],
    minimum: 0.256,
    margin: 0.005,
  },
  mat: {
    match: ['an unrolled exercise mat on the floor', 'a yoga mat lying flat on the floor'],
    reject: ['a rolled up yoga mat', 'an empty floor', 'an area rug'],
    minimum: 0.2,
    margin: 0.013,
  },
  notebook: {
    match: ['an open notebook with handwritten notes', 'handwriting on a page of an open notebook'],
    reject: ['a blank notebook page', 'a closed notebook', 'a printed book page', 'a laptop screen'],
    minimum: 0.2,
    margin: 0.013,
  },
};
const irrelevant = [
  'an empty table',
  'a person',
  'a cat',
  'a phone',
  'a very dark blurry image',
  'a single loose sheet of paper',
  'a laptop computer',
];
let fastModel;

function clip() {
  if (!fastModel) {
    const version = 'd15189d7028b43f1d3e65039190477f6af591c2a';
    const clipId = 'Xenova/clip-vit-base-patch32';
    fastModel = Promise.all([
      AutoProcessor.from_pretrained(clipId, { revision: version }),
      CLIPVisionModelWithProjection.from_pretrained(clipId, {
        device: 'wasm',
        dtype: 'q4f16',
        revision: version,
      }),
      fetch(new URL('./ai/v1/presets.json', import.meta.url)).then((response) => {
        if (!response.ok) throw new Error('Preset model data is unavailable');
        return response.json();
      }),
    ]).catch((error) => {
      fastModel = undefined;
      throw error;
    });
  }
  return fastModel;
}

async function checkPreset(photo, rule) {
  const [processor, vision, vectors] = await clip();
  const ratio = Math.min(1, 768 / Math.max(photo.width, photo.height));
  const width = Math.round(photo.width * ratio),
    height = Math.round(photo.height * ratio);
  const side = Math.max(width, height);
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext('2d');
  context.fillStyle = '#aaa';
  context.fillRect(0, 0, side, side);
  context.drawImage(photo.toCanvas(), (side - width) / 2, (side - height) / 2, width, height);
  const { image_embeds } = await vision(await processor(RawImage.fromCanvas(canvas)));
  const [embedding] = image_embeds.normalize().tolist();
  const average =
    rule.match.reduce((sum, label) => sum + dot(embedding, vectors[label]), 0) / rule.match.length;
  const rival = Math.max(
    ...[...rule.reject, ...irrelevant].map((label) => dot(embedding, vectors[label])),
  );
  if (average >= rule.minimum && average - rival >= rule.margin) return true;
  if (average < rule.minimum - 0.035 || rival - average > 0.035) return false;
  return null;
}

async function verify({ id, blob, question, preset }) {
  report = (status) => self.postMessage({ id, status });
  try {
    report('AI가 사진을 확인하고 있어요…');
    const photo = await RawImage.fromBlob(blob);
    const rule = contrast[preset];
    if (rule) {
      const obvious = await checkPreset(photo, rule);
      if (obvious !== null) {
        self.postMessage({ id, passed: obvious });
        return;
      }
    }
    if (!loading)
      report(bundled ? '조건을 한 번 더 확인하고 있어요…' : '추가 판독 모델을 내려받는 중이에요.');
    const [processor, vlm] = await model();
    report('AI가 사진의 조건을 확인하고 있어요…');
    const checks = {
      book: 'Is the book actually open with both inside pages facing the camera? If the book is closed or no book is present, answer no. Only answer yes or no.',
      mat: 'Do you see an unrolled exercise or yoga mat lying flat on the floor? If it is rolled up, only a rug, or absent, answer no. Only answer yes or no.',
      notebook:
        'Do you see an open notebook with handwriting on it? If the notebook is not open, has no handwriting, or is absent, answer no. Only answer yes or no.',
    };
    const check =
      checks[preset] ||
      `Does this photo show the following scene? ${question} Answer yes only if the scene is visible. Answer no if it is unclear. Only answer yes or no.`;
    const prompt = processor.apply_chat_template(
      [{ role: 'user', content: [{ type: 'image' }, { type: 'text', text: check }] }],
      { add_generation_prompt: true },
    );
    const inputs = await processor(prompt, [photo], {
      do_image_splitting: false,
      size: { longest_edge: 512 },
    });
    const generated = await vlm.generate({ ...inputs, do_sample: false, max_new_tokens: 4 });
    const answer = processor.tokenizer
      .decode(generated.tolist()[0].slice(inputs.input_ids.dims.at(-1)), { skip_special_tokens: true })
      .trim();
    self.postMessage({ id, passed: /^yes[.!]?$/i.test(answer) });
  } catch (error) {
    console.error('Photo verification failed', error);
    self.postMessage({ id, error: 'Photo verification unavailable' });
  } finally {
    report = undefined;
  }
}
self.onmessage = ({ data }) => {
  queue = queue.then(() => verify(data));
};
