import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  SiglipVisionModel,
  dot,
  env,
} from "./ai/v1/runtime/transformers.min.js";

const local = (path) => new URL(path, import.meta.url).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = local("./ai/v1/models/");
env.useBrowserCache =
  self.location.hostname !== "appassets.androidplatform.net";
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
env.backends.onnx.wasm.wasmPaths = local("./ai/v1/runtime/");

const siglipId = "onnx-community/siglip2-base-patch16-224-ONNX";
const clipId = "Xenova/clip-vit-base-patch32";

const defaultThreshold = { min: 0.1, margin: 0.008 };
const generalScenes = [
  "an unrelated room without the requested object",
  "an ordinary scene with none of the requested activity",
  "a blank wall or bare floor",
  "a hand holding a phone",
  "an empty table",
  "a blurry or dark photograph with nothing recognizable",
];
let standard;
let custom;
let queue = Promise.resolve();
const options = { device: "wasm" };

function standardModel() {
  standard ||= Promise.all([
    AutoProcessor.from_pretrained(siglipId),
    SiglipVisionModel.from_pretrained(siglipId, { ...options, dtype: "q4f16" }),
    fetch(local("./ai/v1/siglip2-presets.json?v=1.1.0")).then((response) => {
      if (!response.ok) throw new Error("SigLIP 2 text embeddings unavailable");
      return response.json();
    }),
  ]).catch((error) => {
    standard = undefined;
    throw error;
  });
  return standard;
}

function customModel() {
  custom ||= Promise.all([
    AutoProcessor.from_pretrained(clipId),
    CLIPVisionModelWithProjection.from_pretrained(clipId, {
      ...options,
      dtype: "q4f16",
    }),
    AutoTokenizer.from_pretrained(clipId),
    CLIPTextModelWithProjection.from_pretrained(clipId, {
      ...options,
      dtype: "q8",
    }),
  ]).catch((error) => {
    custom = undefined;
    throw error;
  });
  return custom;
}

function brightenDarkPhoto(tensor) {
  // SigLIP normalizes each channel from [0, 1] to [-1, 1].
  const pixels = tensor.data;
  const plane = pixels.length / 3;
  let luminance = 0;
  for (let i = 0; i < plane; i++) {
    luminance +=
      0.2126 * pixels[i] +
      0.7152 * pixels[i + plane] +
      0.0722 * pixels[i + 2 * plane];
  }
  const exposure = (1 + luminance / plane) / 2;
  if (exposure >= 0.31) return;
  const gain = Math.min(2.3, 0.42 / Math.max(exposure, 0.02));
  for (let i = 0; i < pixels.length; i++)
    pixels[i] = Math.min(1, (pixels[i] + 1) * gain - 1);
}

async function checkStandard(photo, preset) {
  const [processor, model, bank] = await standardModel();
  const inputs = await processor(photo);
  if (preset === "book") brightenDarkPhoto(inputs.pixel_values);
  const { pooler_output } = await model(inputs);
  const [image] = pooler_output.normalize().tolist();
  const rule = bank[preset];
  const scores = rule.vectors.map((vector) => dot(image, vector));
  const positive = scores.slice(0, rule.positive);
  const average =
    positive.reduce((sum, score) => sum + score, 0) / positive.length;
  const rival = Math.max(...scores.slice(rule.positive));
  if (preset === "book") {
    // Cropped-page prompts can also match a clear spread. Only allow a close
    // cropped-page score when the independent open-book prompts agree strongly.
    const gap = average - rival;
    const ordinaryRival = Math.max(
      ...scores.slice(rule.positive, rule.positive + rule.ordinaryNegatives),
    );
    return (
      average >= 0.102 &&
      average - ordinaryRival >= 0.002 &&
      (gap >= 0.002 || (average >= 0.145 && gap >= -0.01))
    );
  }
  return (
    average >= defaultThreshold.min &&
    average - rival >= defaultThreshold.margin
  );
}

async function checkCustom(photo, question) {
  const [processor, vision, tokenizer, text] = await customModel();
  const condition = question.trim().replace(/^[.?!]+|[.?!]+$/g, "");
  if (!condition) return false;
  const prompts = [condition, ...generalScenes].map(
    (label) => `A photo of ${label}.`,
  );
  const inputs = tokenizer(prompts, {
    padding: true,
    truncation: true,
    max_length: 77,
  });
  const [{ image_embeds }, { text_embeds }] = await Promise.all([
    processor(photo).then((input) => vision(input)),
    text(inputs),
  ]);
  const [image] = image_embeds.normalize().tolist();
  const [match, ...others] = text_embeds
    .normalize()
    .tolist()
    .map((vector) => dot(image, vector));
  return match >= 0.22 && match - Math.max(...others) >= 0.02;
}

async function verify({ id, blob, question = "", preset }) {
  try {
    self.postMessage({ id, status: "사진 확인 중…" });
    const photo = await RawImage.fromBlob(blob);
    const passed = ["book", "mat", "notebook"].includes(preset)
      ? await checkStandard(photo, preset)
      : await checkCustom(photo, question);
    self.postMessage({ id, passed });
  } catch (error) {
    console.error("Photo verification failed", error);
    self.postMessage({ id, error: "Photo verification unavailable" });
  }
}

self.addEventListener("message", ({ data }) => {
  queue = queue.then(() => verify(data));
});
