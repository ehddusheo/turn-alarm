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
runtime="ai/v1/runtime-4.3.2"
mkdir -p "$build/generated" "$build/classes" "$build/dex" "$build/assets/$runtime"
manifest="$source_dir/AndroidManifest.xml"
resources="$source_dir/res"
photo_test=${TURN_PHOTO_TEST:-0}
if [[ $photo_test == 1 ]]; then
  sed '/<service android:name="\.FocusService"/,/<\/service>/d' "$manifest" > "$build/photo-manifest.xml"
  manifest="$build/photo-manifest.xml"
  cp -R "$resources" "$build/res"
  resources="$build/res"
  rm "$resources/xml/focus_service.xml" "$resources/values/strings.xml"
fi
if [[ ${TURN_DEBUGGABLE:-0} == 1 ]]; then
  sed 's/<application /<application android:debuggable="true" /' "$manifest" > "$build/AndroidManifest.xml"
  manifest="$build/AndroidManifest.xml"
fi
"$tools/aapt2" compile --dir "$resources" -o "$build/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$manifest" --java "$build/generated" \
  -o "$build/unsigned.apk" "$build/resources.zip"
if [[ $photo_test == 1 ]]; then
  find "$source_dir/java" "$build/generated" -name '*.java' ! -name 'FocusService.java' -print > "$build/sources.txt"
  find "$site/android/src/photo-test/java" -name '*.java' -print >> "$build/sources.txt"
else
  find "$source_dir/java" "$build/generated" -name '*.java' -print > "$build/sources.txt"
fi
"$java/bin/javac" --release 8 -classpath "$platform" -d "$build/classes" @"$build/sources.txt"
find "$build/classes" -name '*.class' -print > "$build/classes.txt"
JAVA_HOME="$java" "$tools/d8" --lib "$platform" --min-api 26 --output "$build/dex" @"$build/classes.txt"
cp "$site/index.html" "$site/turn.css" "$site/turn.js" "$site/vision.js" \
  "$site/photo-model.js" "$site/hankan.svg" "$site/calendar-import.js" "$site/schedule-pattern.js" \
  "$site/mission-guide.js" "$site/scene-judge.js" "$site/web-reminders.js" "$build/assets/"
cp -R "$site/vendor" "$site/licenses" "$site/fonts" "$build/assets/"
cp "$site/$runtime/transformers.min.js" "$site/$runtime/"ort-wasm-simd-threaded.* "$build/assets/$runtime/"
cp "$site/ai/v1/siglip2-384-presets.json" "$site/ai/v1/mission-examples.json" \
  "$site/ai/v1/beverage-evidence.json" "$build/assets/ai/v1/"
cp -R "$site/ai/v1/models" "$build/assets/ai/v1/models"
cp "$build/dex/classes.dex" "$build/classes.dex"
(cd "$build" && zip -q -r unsigned.apk classes.dex assets -x 'assets/ai/v1/models/*/onnx/*' && \
  zip -0 -q -r unsigned.apk assets/ai/v1/models/*/*/onnx)
"$tools/zipalign" -f -p 4 "$build/unsigned.apk" "$build/aligned.apk"
JAVA_HOME="$java" "$tools/apksigner" sign --ks "$key" --ks-key-alias turn --ks-pass "file:$password" \
  --out "$output" "$build/aligned.apk"
JAVA_HOME="$java" "$tools/apksigner" verify "$output"
ls -lh "$output"
