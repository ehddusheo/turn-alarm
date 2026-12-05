# 턴

[턴 캘린더](https://ehddusheo.github.io/turn-alarm/) · [갤럭시용 APK](https://github.com/ehddusheo/turn-alarm/releases/download/v1.0.0/turn-android.apk)

갤럭시 앱에서 알림과 **알람 및 리마인더** 권한을 허용하고 일정을 추가하세요. Android의 예약 알림을 누르면 해당 일정의 사진 미션이 열립니다. 첫 예약은 소리 알림, 미룬 시각은 무음 알림으로 표시하며 10분 미루기는 일정당 두 번까지입니다.

브라우저에 저장한 일정과 앱에 저장한 일정은 각자의 기기 저장소를 사용합니다. 브라우저에서도 사진 판독을 열 수 있으며, 잠금 화면의 예약 알림은 설치된 앱에서 제공합니다.

## 구현

- 월간 캘린더, 알림 시각, 사진 조건을 한 화면 흐름에 배치했습니다. 일정 입력과 사진 미션 화면 구성은 [Alarmy의 알람 편집기](https://alarmy-android.zendesk.com/hc/en-us/articles/50707015082009--New-Alarm-editor-is-here)를 참고했습니다.
- Android `AlarmManager.setAlarmClock`으로 예약하고, 알림에서 각 일정 ID에 대응하는 화면을 엽니다. Android 설정에서 앱을 강제 종료하면 예약은 앱을 다시 열 때 등록됩니다. 재부팅은 부팅 완료 후 아직 유효한 알림을 다시 등록합니다.
- 기본 사진 조건은 [CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32)으로 먼저 확인합니다. 애매한 사례와 직접 입력한 조건은 [SmolVLM2-500M](https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct)가 사진과 조건을 함께 확인합니다. 앱에 두 모델이 포함되어 있습니다. 판독은 로컬 WebView 워커에서 실행되고, 카메라 임시 파일은 읽은 뒤 삭제합니다.
- 코드와 어댑터는 `index.html`, `turn.js`, `photo-model.js`, `android/`에 있습니다. 서드파티 라이선스는 `licenses/`에 있습니다.

## APK 빌드

JDK 17, Android SDK 플랫폼 35, Build Tools 35.0.0, `curl`, `shasum`, `zip`이 필요합니다. `ANDROID_HOME`, `JAVA_HOME`, `TURN_KEYSTORE`, `TURN_STOREPASS_FILE`을 설정한 뒤 `android/build-apk.sh path/to/turn-android.apk`를 실행하세요. `TURN_MODEL_DIR`을 지정하면 이미 내려받은 SmolVLM2 파일을 재사용하며, 빌드에서 모든 파일을 고정 리비전과 SHA-256으로 검증합니다. 개인 서명 키는 저장소에 포함되지 않습니다.
