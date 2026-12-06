# 한칸

[한칸 캘린더](https://ehddusheo.github.io/turn-alarm/) · [갤럭시용 APK](https://github.com/ehddusheo/turn-alarm/releases/download/v1.9.0/hankan-photo-test.apk)

갤럭시 테스트 앱에서 알림과 **알람 및 리마인더** 권한을 켭니다. 화면이 꺼져 있어도 예정 시각에 알림을 보내고, 알림을 누르면 해당 일정의 사진 미션이 열립니다. 첫 알림만 소리가 나며 10분 미루기는 모든 일정이 하루 한도를 공유합니다. 기본은 하루 2회이며 설정에서 조정할 수 있습니다. 사용 횟수는 기기의 자정에 초기화됩니다. 갤럭시 테스트 앱은 접근성 서비스를 제외한 빌드입니다.

캘린더 상단의 일간·주간·월간 버튼을 누르면 같은 날짜 기준으로 전환합니다. 처음에는 일간 보기가 열리고, 날짜 띠에서 요일을 바꾸거나 날짜 옆 목록 버튼으로 일정을 한 번에 볼 수 있습니다. 일정 블록을 누르면 달력 위에 상세 카드가 열리고, 수정과 사진 미션을 바로 선택할 수 있습니다. 일·주간 보기에서 일정 블록을 길게 누른 채 끌면 15분 단위로 이동합니다. 주간 보기에서는 다른 요일 칸으로도 옮길 수 있고, 화면 가장자리에서는 시간표가 자동으로 스크롤됩니다. 아래쪽 손잡이를 끌면 종료 시각을 바꿀 수 있습니다. **설정 → 캘린더 가져오기**에서 .ics를 선택하면 앞으로 12주의 시간 지정 일정과 반복 일정을 미리 볼 수 있습니다. 가져온 일정에는 제목에 맞는 사진 조건이 채워집니다.

일정을 길게 누른 뒤 손을 떼면 이동·복사·수정·삭제 메뉴가 열립니다. 이동 또는 복사를 고른 뒤 시간 칸을 탭하면 바로 배치됩니다. 반복 일정의 드래그는 선택한 한 건에 적용되며, 삭제할 때는 적용 범위를 고를 수 있습니다. 같은 시각에 여러 일정을 저장할 수 있습니다. 시간표에서 **겹친 일정**을 누르면 각 일정과 같은 시각에 추가하는 버튼이 표시됩니다. **새 일정 → 기존 일정 불러오기**로 날짜는 유지한 채 제목, 시각, 사진 조건을 가져오거나 일정 화면 상단에서 복사할 수 있습니다. 반복은 매일·요일 지정 매주·매월 중 선택하고 종료일을 정합니다. 매월 해당 날짜가 없으면 그 달의 마지막 날을 사용합니다. 반복 일정 수정과 삭제는 이 일정만 또는 이후 일정까지 선택할 수 있습니다.

새 일정은 제목을 쓰면 촬영 안내 한 문장이 자동으로 표시됩니다. 준비 장면이 뚜렷한 제목은 즉시 채우고, 다른 제목은 SigLIP 2로 활동 예시와의 유사도를 비교해 적절한 조건을 추천합니다. 같은 칸에서 고친 문장이 실제 판독 기준이 됩니다. 다시 추천을 누르면 제목 기준으로 돌아갑니다. 시각은 시와 분을 골라 조정하며, 시작을 옮기면 일정 길이를 유지합니다.

기존 APK에 덮어 설치하면 같은 앱 저장소의 일정을 사용합니다. 이전 일정의 종료 시각은 시작 45분 뒤로 표시합니다. 웹과 APK는 각각 기기에 일정을 저장하며, 예약 알림은 Android APK에서 제공됩니다.

## 구현

- 일·주·월 화면 전환은 [Google Calendar](https://support.google.com/calendar/answer/6110849?co=GENIE.Platform%3DAndroid&hl=en-AS), 블록형 주간 시간표는 [에브리타임](https://play.google.com/store/apps/details?hl=ko&id=com.everytime.v2), 사진 미션의 단순한 화면 흐름은 [Alarmy](https://alarmy-android.zendesk.com/hc/en-us/articles/50707015082009--New-Alarm-editor-is-here)를 참고했습니다.
- Android `AlarmManager.setAlarmClock`으로 예약하며 시스템 알림에 일정 ID를 전달합니다. 설정에서 앱을 강제 종료했을 때는 다시 열면 유효한 예약을 재등록합니다.
- 기본 사진 판독은 [SigLIP 2 Base 384](https://huggingface.co/google/siglip2-base-patch16-384)의 [ONNX 변환본](https://huggingface.co/onnx-community/siglip2-base-patch16-384-ONNX/tree/99f5d40afb5331b81eecee4bb02c360fbb9cdf8a)을 사용합니다. 펼친 책·매트·노트·물 미션은 비교할 장면의 텍스트 벡터를 사전 계산하고, 다른 조건은 같은 다국어 모델에서 텍스트와 사진 벡터를 비교합니다. 이 모델의 토큰 임베딩은 `ai/pack-siglip-text.py`로 패킹했습니다. Android APK에 모델이 포함되어 있고, 웹에서는 처음 필요할 때 다운로드합니다. 촬영 임시 파일은 읽은 뒤 삭제합니다. 초대 코드로 연결하는 별도 [한칸 AI 서버](server/README.md)에서 오류가 생기면 기기에서 판독을 시도합니다.
- [ical.js](https://github.com/kewisch/ical.js/tree/v2.2.1)로 .ics 파일을 읽습니다. 시작은 앞쪽 15분 칸, 종료는 뒤쪽 15분 칸에 맞춰 가져옵니다. 서드파티 라이선스는 `licenses/`에 있습니다.

## APK 빌드

JDK 17, Android SDK 플랫폼 35, Build Tools 35.0.0과 zip이 필요합니다. `ANDROID_HOME`, `JAVA_HOME`, `TURN_KEYSTORE`, `TURN_STOREPASS_FILE`을 설정한 뒤 `TURN_PHOTO_TEST=1 android/build-apk.sh path/to/hankan-photo-test.apk`를 실행합니다. 모델과 런타임은 이 저장소에서 읽습니다. 개인 서명 키는 빌드 환경에서 제공합니다.
