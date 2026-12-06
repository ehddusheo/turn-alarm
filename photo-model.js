import {
  AutoProcessor,
  AutoTokenizer,
  RawImage,
  SiglipTextModel,
  SiglipVisionModel,
  dot,
  env,
} from "./ai/v1/runtime/transformers.min.js";
import { evidenceScene } from "./mission-guide.js";

const local = (path) => new URL(path, import.meta.url).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = local("./ai/v1/models/");
env.useBrowserCache =
  self.location.hostname !== "appassets.androidplatform.net";
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
env.backends.onnx.wasm.wasmPaths = local("./ai/v1/runtime/");

const modelId = "onnx-community/siglip2-base-patch16-384-ONNX";
const options = { device: "wasm", dtype: "q4f16" };
const photoPrompt = (description) => `This is a photo of ${description}.`;
let vision;
let text;
let bank;
let examples;
let queue = Promise.resolve();
let latestRecommendation;

function visionModel() {
  vision ||= Promise.all([
    AutoProcessor.from_pretrained(modelId),
    SiglipVisionModel.from_pretrained(modelId, options),
  ]).catch((error) => {
    vision = undefined;
    throw error;
  });
  return vision;
}

function textModel() {
  text ||= Promise.all([
    AutoTokenizer.from_pretrained(modelId),
    SiglipTextModel.from_pretrained(modelId, {
      ...options,
      use_external_data_format: true,
      session_options: { graphOptimizationLevel: "basic" },
    }),
  ]).catch((error) => {
    text = undefined;
    throw error;
  });
  return text;
}

function rules() {
  bank ||= fetch(local("./ai/v1/siglip2-384-presets.json"))
    .then((response) => {
      if (!response.ok) throw new Error("SigLIP 2 text embeddings unavailable");
      return response.json();
    })
    .catch((error) => {
      bank = undefined;
      throw error;
    });
  return bank;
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

async function encodeImage(blob) {
  const [processor, model] = await visionModel();
  const inputs = await processor(await RawImage.fromBlob(blob));
  brightenDarkPhoto(inputs.pixel_values);
  const { pooler_output } = await model(inputs);
  return pooler_output.normalize().tolist()[0];
}

function checkStandard(image, preset, rule) {
  const scores = rule.vectors.map((vector) => dot(image, vector));
  const positive = scores.slice(0, rule.positive);
  const average =
    positive.reduce((sum, score) => sum + score, 0) / positive.length;
  const negatives = scores.slice(rule.positive);
  if (preset === "book") {
    // A close book spread can resemble a single page. Require stronger
    // agreement and a separate margin from covers and screen photos in that case.
    const ordinaryRival = Math.max(
      ...negatives.slice(0, rule.ordinaryNegatives),
    );
    const croppedRival = Math.max(...negatives.slice(rule.ordinaryNegatives));
    const ordinaryMargin = average - ordinaryRival;
    const croppedMargin = average - croppedRival;
    return (
      average >= 0.095 &&
      ((ordinaryMargin >= -0.003 && croppedMargin >= -0.003) ||
        (ordinaryMargin >= -0.009 && croppedMargin >= 0.01) ||
        (average >= 0.118 &&
          ordinaryMargin >= 0.005 &&
          croppedMargin >= -0.011))
    );
  }
  const margin = average - Math.max(...negatives);
  if (preset === "water") return average >= 0.126 && margin >= -0.013;
  if (preset === "notebook") return average >= 0.108 && margin >= 0.002;
  return average >= 0.1 && margin >= 0.008;
}

async function encodeText(prompt) {
  const [tokenizer, model] = await textModel();
  const inputs = tokenizer([prompt], {
    padding: "max_length",
    max_length: 64,
    truncation: true,
  });
  const { pooler_output } = await model(inputs);
  return pooler_output.normalize().tolist()[0];
}

async function checkCustom(image, question, background) {
  const condition = question
    .trim()
    .replace(/^(?:(?:please )?(?:take (?:a|the) photo of|photograph))\s+/i, "")
    .replace(
      /\s*(?:보이게\s*)?(?:사진을?\s*)?(?:찍어\s*주세요|촬영해\s*주세요)[.!。]?$/u,
      "",
    )
    .replace(/^[.?!。！？]+|[.?!。！？]+$/g, "")
    .trim();
  if (!condition) return false;
  const evidence = await encodeText(
    /[^\x00-\x7F]/u.test(condition) ? condition : photoPrompt(condition),
  );
  const match = dot(image, evidence);
  const other = Math.max(...background.map((vector) => dot(image, vector)));
  return match >= 0.1 && match - other >= 0.015;
}

async function recommend({ id, title }) {
  try {
    if (id !== latestRecommendation) return self.postMessage({ id, scene: "" });
    examples ||= fetch(local("./ai/v1/mission-examples.json"))
      .then((response) => {
        if (!response.ok) throw new Error("Mission examples unavailable");
        return response.json();
      })
      .catch((error) => {
        examples = undefined;
        throw error;
      });
    const [vector, bank] = await Promise.all([encodeText(title), examples]);
    // Water is recognized by its explicit title patterns. Its broad embedding
    // overlaps many unrelated short titles in this model.
    const ranked = Object.entries(bank)
      .filter(([scene]) => scene !== "water")
      .map(([scene, anchors]) => [
        scene,
        Math.max(...anchors.map((anchor) => dot(vector, anchor))),
      ])
      .sort((a, b) => b[1] - a[1]);
    const [[scene, score], [, rival]] = ranked;
    self.postMessage({
      id,
      scene:
        scene !== "none" && score >= 0.78 && score - rival >= 0.022
          ? scene
          : "",
    });
  } catch {
    self.postMessage({ id, scene: "" });
  }
}

async function verify({ id, blob, question = "", preset }) {
  try {
    if (!vision) self.postMessage({ id, status: "판독 모델 불러오는 중…" });
    const entries = await rules();
    const scene = preset === "custom" ? evidenceScene(question) : preset;
    const rule = scene && entries[scene];
    if (!rule && !text)
      self.postMessage({ id, status: "판독 모델 불러오는 중…" });
    const [image] = await Promise.all([
      encodeImage(blob),
      rule ? null : textModel(),
    ]);
    self.postMessage({ id, status: "사진 확인 중…" });
    const passed = rule
      ? checkStandard(image, scene, rule)
      : await checkCustom(image, question, entries.background);
    self.postMessage({ id, passed });
  } catch (error) {
    console.error("Photo verification failed", error);
    self.postMessage({ id, error: "Photo verification unavailable" });
  }
}

self.addEventListener("message", ({ data }) => {
  if (data.title) latestRecommendation = data.id;
  queue = queue.then(() => (data.title ? recommend(data) : verify(data)));
});
