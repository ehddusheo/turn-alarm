import {
  AutoModelForImageTextToText,
  AutoProcessor,
} from "./ai/v1/runtime-4.3.2/transformers.min.js";

const modelId = "onnx-community/LFM2.5-VL-450M-ONNX";
let verifier;

function loadVerifier() {
  verifier ||= Promise.all([
    AutoProcessor.from_pretrained(modelId),
    AutoModelForImageTextToText.from_pretrained(modelId, {
      device: "wasm",
      dtype: "q4f16",
      session_options: { graphOptimizationLevel: "basic" },
    }),
  ])
    .then(([processor, model]) => {
      processor.image_processor.do_image_splitting = false;
      return { processor, model };
    })
    .catch((error) => {
      verifier = undefined;
      throw error;
    });
  return verifier;
}

export async function judgeScene(photo, condition, update) {
  if (!verifier)
    update(
      self.location.hostname === "appassets.androidplatform.net"
        ? "판독 모델 준비 중…"
        : "AI 판독 모델 불러오는 중…",
    );
  const { processor, model } = await loadVerifier();
  update("사진 속 장면 확인 중…");
  const scale = Math.min(1, 384 / Math.max(photo.width, photo.height));
  const view =
    scale === 1
      ? photo
      : await photo.resize(
          Math.max(1, Math.round(photo.width * scale)),
          Math.max(1, Math.round(photo.height * scale)),
        );
  const prompt = processor.apply_chat_template(
    [
      {
        role: "user",
        content: [
          { type: "image" },
          {
            type: "text",
            text: `Is this visible in the photo: ${condition}? Answer yes or no.`,
          },
        ],
      },
    ],
    { add_generation_prompt: true },
  );
  const inputs = await processor(view, prompt, { add_special_tokens: false });
  const output = await model.generate({
    ...inputs,
    max_new_tokens: 2,
    do_sample: false,
  });
  const answer = processor
    .batch_decode(output.slice(null, [inputs.input_ids.dims.at(-1), null]), {
      skip_special_tokens: true,
    })[0]
    .trim();
  if (/^yes\b/i.test(answer)) return "yes";
  if (/^no\b/i.test(answer)) return "no";
  return "unclear";
}
