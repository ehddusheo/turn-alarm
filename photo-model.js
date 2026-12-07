import {
  AutoProcessor,
  AutoTokenizer,
  RawImage,
  SiglipTextModel,
  SiglipVisionModel,
  dot,
  env,
} from "./ai/v1/runtime-4.3.2/transformers.min.js";
import { evidenceScene } from "./mission-guide.js";
import { judgeScene } from "./scene-judge.js?v=1.11.0";

const local = (path) => new URL(path, import.meta.url).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL("./ai/v1/models/", import.meta.url).pathname;
env.useBrowserCache =
  self.location.hostname !== "appassets.androidplatform.net";
env.cacheKey = "hankan-models-4.3.2";
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
env.backends.onnx.wasm.wasmPaths = local("./ai/v1/runtime-4.3.2/");

const modelId = "onnx-community/siglip2-base-patch16-384-ONNX";
const options = { device: "wasm", dtype: "q4f16" };
const photoPrompt = (description) => `This is a photo of ${description}.`;
let vision;
let text;
let bank;
let drinks;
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

function beverageRules() {
  drinks ||= fetch(local("./ai/v1/beverage-evidence.json"))
    .then((response) => {
      if (!response.ok) throw new Error("Beverage evidence unavailable");
      return response.json();
    })
    .catch((error) => {
      drinks = undefined;
      throw error;
    });
  return drinks;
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

async function encodeImage(photo) {
  const [processor, model] = await visionModel();
  const inputs = await processor(photo);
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

function normalizeCondition(question) {
  return question
    .trim()
    .replace(/^[.?!。！？]+|[.?!。！？]+$/g, "")
    .replace(
      /^(?:please\s+)?(?:take\s+(?:a|the)\s+photo\s+of|photograph)\s+/i,
      "",
    )
    .replace(
      /\s*(?:(?:이|가)?\s*보이게\s*)?(?:(?:을|를)\s*)?(?:사진(?:을|으로)?\s*)?(?:찍기|찍어\s*줘|찍어\s*주세요|찍으세요|촬영하기|촬영해\s*주세요|촬영하세요)$/u,
      "",
    )
    .replace(/[.?!。！？]+$/g, "")
    .trim();
}

function beverageKind(condition) {
  if (
    /^(?:(?:탄산\s*)?음료(?:수)?\s*(?:캔|한\s*캔)|캔\s*(?:탄산\s*)?음료(?:수)?|(?:an?\s+)?(?:(?:aluminum|aluminium)\s+)?(?:(?:soda|soft drink|beverage|drink|cola)\s+can|can\s+of\s+(?:soda|a soft drink|a beverage|cola)))$/i.test(
      condition,
    )
  )
    return "can";
  if (
    /^(?:(?:(?:마실|준비한|탄산)\s*)?음료(?:수)?|캔[·ㆍ,]\s*병[·ㆍ,]\s*컵에\s*담긴\s*음료(?:수)?|마실\s*(?:것|거)|(?:an?\s+)?(?:drink|beverage|soda|soft drink))$/i.test(
      condition,
    )
  )
    return "any";
  return "";
}

function checkBeverage(image, kind, { positives, rivals }, waterRule) {
  const average = (vectors) =>
    vectors.reduce((sum, vector) => sum + dot(image, vector), 0) /
    vectors.length;
  const maximum = (vectors) =>
    Math.max(...vectors.map((vector) => dot(image, vector)));
  const can = average(positives.can);
  const bottle = average(positives.bottle);
  const cup = average(positives.cup);
  const screen = maximum(rivals.screen);
  const surroundings = maximum(rivals.surroundings);
  const bestMatch = kind === "can" ? can : Math.max(can, bottle, cup);
  if (screen > bestMatch + 0.017) return "screen";

  // Background labels can still match the desk underneath a real drink.
  // Compare the matching container against its lookalikes, with a small tie allowance.
  const canRival = maximum(rivals.foodAndSpray);
  const matchCan =
    can >= 0.112 && can >= canRival + 0.005 && can >= surroundings - 0.009;
  const plausibleCan = can >= 0.085 && can >= canRival - 0.013;
  if (matchCan) return "pass";
  if (kind === "can") return plausibleCan ? "search" : "fail";
  const bottleRival = maximum(rivals.bottle);
  const emptyCup = maximum(rivals.emptyCup);
  const matchBottle =
    bottle >= 0.098 &&
    bottle >= bottleRival - 0.014 &&
    bottle >= surroundings - 0.005;
  const matchCup =
    cup >= 0.06 && cup >= emptyCup && cup >= surroundings - 0.015;
  if (matchBottle || matchCup || checkStandard(image, "water", waterRule))
    return "pass";
  const plausibleBottle = bottle >= 0.081 && bottle >= bottleRival - 0.014;
  const plausibleCup = cup >= 0.055 && cup >= emptyCup - 0.006;
  return plausibleCan || plausibleBottle || plausibleCup ? "search" : "fail";
}

async function verifyBeverage(photo, kind, references, waterRule, id) {
  const score = checkBeverage(
    await encodeImage(photo),
    kind,
    references,
    waterRule,
  );
  if (score === "pass" || score === "fail" || score === "screen")
    return score === "pass";
  self.postMessage({ id, status: "사진 속 음료를 다시 확인 중…" });
  const x = Math.round(photo.width * 0.15);
  const y = Math.round(photo.height * 0.15);
  const closeup = await photo.crop([
    x,
    y,
    photo.width - x - 1,
    photo.height - y - 1,
  ]);
  return (
    checkBeverage(await encodeImage(closeup), kind, references, waterRule) ===
    "pass"
  );
}

async function checkCustom(image, condition, background) {
  if (!condition) return false;
  const evidence = await encodeText(
    /[^\x00-\x7F]/u.test(condition) ? condition : photoPrompt(condition),
  );
  const match = dot(image, evidence);
  const other = Math.max(...background.map((vector) => dot(image, vector)));
  return match >= 0.1 && match - other >= 0.015;
}

function zoomable(photo, condition) {
  return (
    Math.min(photo.width, photo.height) >= 320 &&
    !/전체|모두|없|비어|빈\s|\b(?:all|entire|whole|without|only|empty|no)\b/i.test(
      condition,
    )
  );
}

async function verifyScene(photo, condition, id) {
  const update = (status) => self.postMessage({ id, status });
  try {
    const answer = await judgeScene(photo, condition, update);
    if (answer !== "unclear" || !zoomable(photo, condition)) return answer;
    const x = Math.round(photo.width * 0.12);
    const y = Math.round(photo.height * 0.12);
    const zoomed = await photo.crop([
      x,
      y,
      photo.width - x - 1,
      photo.height - y - 1,
    ]);
    return await judgeScene(zoomed, condition, update);
  } catch (error) {
    console.warn("Scene model unavailable", error);
    update("기기에서 사진을 다시 확인 중…");
    return "unavailable";
  }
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
    const condition = normalizeCondition(question);
    const scene = preset === "custom" ? evidenceScene(question) : preset;
    const drink =
      scene === "beverage"
        ? "any"
        : preset === "custom" && beverageKind(condition);
    const photo = await RawImage.fromBlob(blob);
    if (drink) {
      const [references, entries] = await Promise.all([
        beverageRules(),
        drink === "any" ? rules() : null,
      ]);
      const passed = await verifyBeverage(
        photo,
        drink,
        references,
        entries?.water,
        id,
      );
      self.postMessage({
        id,
        passed,
      });
      return;
    }
    const entries = await rules();
    const rule = scene && entries[scene];
    let passed = false;
    if (rule) {
      if (!vision) self.postMessage({ id, status: "판독 모델 불러오는 중…" });
      passed = checkStandard(await encodeImage(photo), scene, rule);
    } else if (condition) {
      const answer = await verifyScene(photo, condition, id);
      if (answer === "unavailable") {
        passed = await checkCustom(
          await encodeImage(photo),
          condition,
          entries.background,
        );
      } else {
        passed = answer === "yes";
      }
    }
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
