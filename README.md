# 한칸

[한칸 캘린더](https://ehddusheo.github.io/turn-alarm/) · [갤럭시용 APK](https://github.com/ehddusheo/turn-alarm/releases/download/v1.3.0/hankan-android.apk)

갤럭시 앱에서 알림과 **알람 및 리마인더** 권한을 켭니다. 앱의 **집중 잠금 설정**에서 **한칸 집중 잠금** 접근성 서비스를 켜면 일정 중 일반 앱에서 사진 미션으로 돌아옵니다. 화면이 꺼져 있으면 예정 시각에 알림을 보내고, 알림을 누르면 해당 일정이 열립니다. 첫 알림만 소리가 나며 10분 미루기는 날짜마다 모든 일정이 한도를 공유합니다. 기본은 하루 2회이며 설정에서 조정할 수 있습니다. 기기의 자정을 기준으로 다음 날 한도가 시작됩니다. 사진 승인, 미루기, 일정 종료 시 그 일정의 집중 잠금이 풀립니다. 전화와 시스템 설정은 계속 사용 가능합니다. [Android 접근성 권한 안내](https://support.google.com/android/answer/12623953?hl=ko)

캘린더 상단의 일간·주간·월간 버튼을 누르면 같은 날짜 기준으로 전환합니다. 일·주간 보기에서 빈 칸을 눌러 일정을 추가하고, 일정 블록의 위쪽 손잡이를 끌어 이동하거나 아래쪽 손잡이를 끌어 종료 시각을 조정합니다. **설정 → 캘린더 가져오기**에서 .ics를 선택하면 앞으로 12주의 시간 지정 일정과 반복 일정을 미리 볼 수 있습니다. 선택한 항목에 사진 조건을 적용한 뒤 추가합니다.

기존 APK에 덮어 설치하면 같은 앱 저장소의 일정을 사용합니다. 이전 일정의 종료 시각은 시작 45분 뒤로 표시합니다. 웹과 APK는 각각 기기에 일정을 저장하며, 예약 알림과 집중 잠금은 APK에서 제공됩니다.

## 구현

- 일·주·월 화면 전환은 [Google Calendar](https://support.google.com/calendar/answer/6110849?co=GENIE.Platform%3DAndroid&hl=en-AS), 블록형 주간 시간표는 [에브리타임](https://play.google.com/store/apps/details?hl=ko&id=com.everytime.v2), 사진 미션의 단순한 화면 흐름은 [Alarmy](https://alarmy-android.zendesk.com/hc/en-us/articles/50707015082009--New-Alarm-editor-is-here)를 참고했습니다.
- Android `AlarmManager.setAlarmClock`으로 예약하며 시스템 알림에 일정 ID를 전달합니다. 설정에서 앱을 강제 종료했을 때는 다시 열면 유효한 예약을 재등록합니다. 접근성 서비스는 현재 앱의 창 전환 이벤트만 받아 집중 잠금을 구현합니다.
- 펼친 책, 운동 매트, 노트 조건은 [SigLIP 2 Base 224](https://huggingface.co/google/siglip2-base-patch16-224)의 [ONNX 변환본](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/ba1f3b0843f24bc5417d38e19c37b287d719b2f4)을 사용합니다. 모델 성능을 보정하기 위해 긍정 및 혼동 장면의 텍스트 벡터를 미리 계산하고, 앱에서 사진 벡터만 계산합니다. 직접 입력한 조건은 [CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32)으로 비교합니다. 기기 내 판독을 기본으로 제공합니다. Android에서 **설정 → OpenAI 연결 설정**에 개인 API 키를 등록하면 한칸 서버가 GPT-5.4 mini로 사진을 판독합니다. **설정 → 모델별 비용**에서 이번 달과 지난달 요청 수, 토큰과 예상 비용을 볼 수 있습니다. [OpenAI 연결 방법](server/README.md)을 참조하세요. 촬영 임시 파일은 읽은 뒤 삭제합니다.
- [ical.js](https://github.com/kewisch/ical.js/tree/v2.2.1)로 .ics 파일을 읽습니다. 시작은 앞쪽 15분 칸, 종료는 뒤쪽 15분 칸에 맞춰 가져옵니다. 서드파티 라이선스는 `licenses/`에 있습니다.

## APK 빌드

JDK 17, Android SDK 플랫폼 35, Build Tools 35.0.0과 zip이 필요합니다. `ANDROID_HOME`, `JAVA_HOME`, `TURN_KEYSTORE`, `TURN_STOREPASS_FILE`을 설정한 뒤 `android/build-apk.sh path/to/hankan-android.apk`를 실행합니다. 모델과 런타임은 이 저장소에서 읽습니다. 개인 서명 키는 빌드 환경에서 제공합니다.
