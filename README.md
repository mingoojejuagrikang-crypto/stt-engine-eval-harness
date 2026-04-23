# STT Engine Eval Harness

음성인식 엔진 선정용 최소 기능 PWA 하네스입니다. 이번 단계의 목적은 제품화가 아니라 `sherpa-onnx`, `Vosk`, `OpenAI gpt-4o-mini-transcribe`를 같은 테스트 세트와 같은 로그 포맷으로 비교해 정확도와 속도를 검증하는 것입니다.

중요 경고:

- 이 빌드는 테스트 전용이며 OpenAI API 키가 클라이언트에 노출될 수 있으므로 외부 배포 금지
- 테스트 후 키 폐기 또는 재발급 권장

## 현재 범위

- 엔진 선택
- guided prompt 방식 테스트 실행
- 오인식 사전 선적용
- 공통 로그 저장
- 엔진별 비교 통계
- 엔진 추천 리포트 export

이번 단계에서 의도적으로 제외한 항목:

- 업무 입력용 정교한 폼 UX
- 장기 운영용 로그 관리 화면
- derived field 중심 입력 흐름
- 배포 보안 구조

## 엔진 구성

### 1. sherpa-onnx

- 현재 테스트 구성: 공식 prebuilt browser WebAssembly + Korean Moonshine v2 tiny VAD+ASR
- 앱 동작 방식: sherpa는 브라우저에서 offline decode를 수행하고, 도메인 사전은 공통 후처리 파서에서 적용
- 장점:
  - 로컬 우선
  - 폰/태블릿에서도 바로 시험 가능한 공식 browser pack이 있음
- 주의:
  - 현재 자동 준비 빌드는 원래 목표였던 streaming zipformer + hotwords가 아니라 Moonshine v2 tiny offline decode 경로다
  - partial 결과는 제공하지 않는다
  - 모델 크기와 초기 로딩 부담이 있다
  - iPhone Safari/PWA에서 메모리와 초기화 시간이 제약이 될 수 있음

### 2. Vosk

- 목표 구성: `vosk-browser` + `vosk-model-small-ko-0.22`
- 앱 동작 방식: grammar phrase set과 공통 후처리 파서 적용
- 장점:
  - 브라우저에서 비교적 단순하게 구동 가능
  - 로컬 우선 비교에 적합
- 주의:
  - 이 앱의 adaptation은 완전한 동적 LM 재학습이 아니라 browser recognizer grammar 제약에 가깝다
  - 따라서 README와 UI에서는 `base vocabulary` 대비 `grammar-assisted` 성격으로 표기한다
  - small model 특성상 숫자/짧은 명령에는 유리할 수 있으나 자유발화 비고에는 불리할 수 있음

### 3. OpenAI gpt-4o-mini-transcribe

- 목표 구성: 브라우저 direct call 테스트
- 앱 동작 방식: 사용자가 입력한 API 키로 `/v1/audio/transcriptions` 직접 호출
- 장점:
  - 모델 준비가 가장 단순
  - 서버리스 테스트 시작이 빠름
  - 도메인 prompt로 초기 bias를 주기 쉬움
- 주의:
  - 온라인 필수
  - 키가 클라이언트에 저장될 수 있음
  - 외부 배포 금지

## 지원 기기와 제약

우선순위 기준:

1. iPhone Safari / 홈 화면 PWA
2. Android 태블릿 Chrome
3. 노트북 Chrome

제약을 숨기지 않고 UI와 README에 같이 표시합니다.

- iPhone Safari:
  - 마이크 권한, AudioContext 재개, PWA standalone 동작이 탭 모드와 다를 수 있음
  - local wasm 엔진은 초기 메모리 부담이 큼
- Android Chrome:
  - local engine 테스트에 가장 무난한 편
- 노트북 Chrome:
  - 비교용 기준 환경으로 좋음
- OpenAI:
  - 오프라인 상태에서는 비활성화됨
- `1초 이내 TTS 시작`은 목표 측정값이지 보장값이 아님

## 데이터 자산

생성 기준 파일:

- workbook: `/Users/kangmingoo/Downloads/2025_노지감귤 생육데이터.xlsx`
- legacy logs:
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-17 2.zip`
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-17 4.zip`
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-20 2.zip`
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-20.zip`
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-21 2.zip`
  - `/Users/kangmingoo/Downloads/voice-logs-2026-04-21.zip`

생성 산출물:

- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/src/generated/fieldCatalog.json`
- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/src/generated/field_aliases.json`
- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/src/generated/value_aliases.json`
- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/src/generated/phrase_fallbacks.json`
- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/src/generated/testCases.json`

## 오인식 사전 적용 범위와 한계

- 적용 순서:
  1. phrase fallback 비교
  2. field alias 비교
  3. value alias 정규화
  4. 공통 파서로 field/value 분리
- 적용 범위:
  - 항목명 오인식 보정
  - 숫자/소수점 발화 정규화
  - value-only 보정
- 한계:
  - 사전은 정적 bootstrap 자산이다
  - 이번 단계에서는 실험 중 자동 학습하지 않는다
  - 사전 보정 후 성능과 엔진 raw 성능을 분리해서 봐야 한다

## 테스트 세트

- `Core Numeric Suite`: 33개
  - `조사나무`, `조사과실`, `횡경`, `종경`, `과중`, `과피중`, `과피두께x4`, `당도`, `적정`, `착색`, `비파괴`
  - 각 필드 `low / median / high`
- `Alias Stress Suite`: 10개
  - legacy 오인식 중심
- `Remark Suite`: 3개
  - 짧은 현장 메모형 문장

프리셋:

- `Compatibility Smoke (10)`
- `Primary Benchmark (46)`
- `Secondary Validation (20)`

## 모델 준비

### 평가 자산 생성

```bash
cd /Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS
python3 scripts/build_eval_assets.py
```

### Vosk 모델 준비

```bash
cd /Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS
python3 scripts/prepare_models.py
```

이 스크립트는 기본적으로 `vosk-model-small-ko-0.22`를 내려받아 browser용 `tar.gz`로 준비하고, sherpa용 공식 Korean Moonshine v2 tiny browser pack도 같이 준비합니다.

### sherpa browser pack 준비

`python3 scripts/prepare_models.py`를 실행하면 공식 prebuilt Korean Moonshine v2 tiny VAD+ASR browser pack도 같이 받아옵니다.

현재 sherpa 테스트 빌드의 실제 방식:

- 공식 prebuilt Korean Moonshine v2 tiny VAD+ASR wasm pack 사용
- 브라우저 내 offline decode
- 공통 오인식 사전 후처리 적용

즉, 이번 저장소에서 바로 테스트 가능한 sherpa는 `streaming zipformer + hotwords` 완전 동일 구성이 아니라, 휴대폰/태블릿 비교가 가능한 현실적인 browser pack 경로입니다.

필요 파일:

- `sherpa-onnx-asr.js`
- `sherpa-onnx-wasm-main-vad-asr.js`
- `sherpa-onnx-wasm-main-vad-asr.wasm`
- `sherpa-onnx-wasm-main-vad-asr.data`

참고:

- `tokens.txt`, `moonshine-encoder.ort`, `moonshine-merged-decoder.ort`는 별도 파일이 아니라 `sherpa-onnx-wasm-main-vad-asr.data` 안에 포함된다

배치 위치:

- `/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/public/model-assets/sherpa`

참고 문서:

- [sherpa browser wasm](https://k2-fsa.github.io/sherpa/onnx/wasm/index.html)
- [sherpa release assets](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.37)

정리:

- `Vosk`: 바로 비교 가능
- `OpenAI`: API 키 입력 후 바로 비교 가능
- `sherpa-onnx`: 이제 `prepare_models.py` 실행 시 같이 준비되며, 현재 방식은 Moonshine v2 tiny offline decode 기반

## 실행

```bash
cd /Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS
npm install
npm run dev
```

앱 안에는 아래 탭이 있습니다.

- `테스트 방법`: 실행 순서와 권장 기기 순서를 확인
- `테스트 실행`: 엔진 선택, preset 선택, 시작/정지
- `로그`: 최근 로그와 실패 케이스, export
- `통계`: 엔진별 비교 통계와 추천 결과

## smoke 점검

로컬 preview나 배포 URL을 모바일 해상도로 빠르게 눌러보려면 아래 스크립트를 사용할 수 있습니다.

```bash
cd /Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS
npm run smoke:local
```

```bash
cd /Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS
npm run smoke:pages
```

## 로그와 리포트

- 런 로그는 IndexedDB에 저장
- JSON export 지원
- CSV export 지원
- 엔진 추천 리포트 Markdown export 지원

로그 스키마와 엔진 차이는 아래 문서를 참고하세요.

- [engine-differences.md](/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/docs/engine-differences.md)
- [log-schema.md](/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/docs/log-schema.md)
- [future-improvements.md](/Users/kangmingoo/workspace_ai_codex/projects/test_STT_to_TTS/docs/future-improvements.md)
