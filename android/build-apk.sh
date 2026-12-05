#!/usr/bin/env bash
set -euo pipefail

site=$(cd "$(dirname "$0")/.." && pwd)
sdk=${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK}
java=${JAVA_HOME:?Set JAVA_HOME to JDK 17}
key=${TURN_KEYSTORE:?Set TURN_KEYSTORE to the PKCS12 release keystore}
password=${TURN_STOREPASS_FILE:?Set TURN_STOREPASS_FILE to the private password file}
output=${1:?Specify the APK output path}
if [[ $output != /* ]]; then output="$PWD/$output"; fi
mkdir -p "$(dirname "$output")"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
source_dir="$site/android/src/main"
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
mkdir -p "$build/generated" "$build/classes" "$build/dex" "$build/assets/ai/v1/runtime"
manifest="$source_dir/AndroidManifest.xml"
if [[ ${TURN_DEBUGGABLE:-0} == 1 ]]; then
  sed 's/<application /<application android:debuggable="true" /' "$manifest" > "$build/AndroidManifest.xml"
  manifest="$build/AndroidManifest.xml"
fi
"$tools/aapt2" compile --dir "$source_dir/res" -o "$build/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$manifest" --java "$build/generated" \
  -o "$build/unsigned.apk" "$build/resources.zip"
find "$source_dir/java" "$build/generated" -name '*.java' -print > "$build/sources.txt"
"$java/bin/javac" --release 8 -classpath "$platform" -d "$build/classes" @"$build/sources.txt"
find "$build/classes" -name '*.class' -print > "$build/classes.txt"
JAVA_HOME="$java" "$tools/d8" --lib "$platform" --min-api 26 --output "$build/dex" @"$build/classes.txt"
cp "$site/index.html" "$site/turn.css" "$site/turn.js" "$site/vision.js" "$site/photo-model.js" "$build/assets/"
cp "$site/ai/v1/runtime/transformers.min.js" "$site/ai/v1/runtime/ort-wasm-simd-threaded.jsep.mjs" \
  "$site/ai/v1/runtime/ort-wasm-simd-threaded.jsep.wasm" "$build/assets/ai/v1/runtime/"
cp -R "$site/licenses" "$build/assets/licenses"
cp "$site/ai/v1/presets.json" "$build/assets/ai/v1/"
cp -R "$site/ai/v1/models" "$build/assets/ai/v1/models"
rm "$build/assets/ai/v1/models/Xenova/clip-vit-base-patch32/onnx/text_model_quantized.onnx"
model_id=HuggingFaceTB/SmolVLM2-500M-Video-Instruct
revision=4cde9d208e19519c36917aa170fffc7e381aa0ad
weights="${TURN_MODEL_DIR:-$build/weights}"
mkdir -p "$weights"
destination="$build/assets/ai/v1/models/$model_id"
mkdir -p "$destination"
while read -r _ file; do
  if [[ ! -f "$weights/$file" ]]; then
    mkdir -p "$(dirname "$weights/$file")"
    curl --fail --silent --show-error --location --retry 2 "https://huggingface.co/$model_id/resolve/$revision/$file" -o "$weights/$file"
  fi
  mkdir -p "$(dirname "$destination/$file")"
  cp "$weights/$file" "$destination/$file"
done < "$site/android/vision-assets.sha256"
(cd "$destination" && shasum -a 256 -c "$site/android/vision-assets.sha256")
cp "$build/dex/classes.dex" "$build/classes.dex"
(cd "$build" && zip -q -r unsigned.apk classes.dex assets -x 'assets/models/*/onnx/*' 'assets/ai/v1/models/*/onnx/*' && \
  zip -0 -q -r unsigned.apk "assets/ai/v1/models/$model_id/onnx" "assets/ai/v1/models/Xenova/clip-vit-base-patch32/onnx")
"$tools/zipalign" -f -p 4 "$build/unsigned.apk" "$build/aligned.apk"
JAVA_HOME="$java" "$tools/apksigner" sign --ks "$key" --ks-key-alias turn --ks-pass "file:$password" \
  --out "$output" "$build/aligned.apk"
JAVA_HOME="$java" "$tools/apksigner" verify "$output"
ls -lh "$output"
