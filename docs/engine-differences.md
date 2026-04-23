# 엔진별 구현 차이

## 공통

- 세 엔진 모두 같은 테스트 케이스를 사용한다.
- 세 엔진 모두 같은 후처리 파서와 같은 scoring을 사용한다.
- 정확도는 `raw`와 `dict_assisted` 두 층으로 분리해 기록한다.

## sherpa-onnx

- 실행 방식: 공식 prebuilt browser wasm + Korean Moonshine v2 tiny offline recognizer
- partial 지원: 아니오
- dictionary 적용: 공통 후처리 사전
- 장점:
  - 로컬 우선
  - 휴대폰/태블릿에서 바로 시험 가능한 공식 browser pack이 있음
- 리스크:
  - 현재 빌드는 streaming zipformer + hotwords 구성이 아님
  - 전체 발화 종료 후 offline decode를 수행하므로 partial 비교에는 불리함
  - 초기 로딩 파일 수와 용량 부담이 있음

## Vosk

- 실행 방식: `vosk-browser`
- partial 지원: 예
- dictionary 적용: grammar phrase set + 공통 후처리
- 장점:
  - local browser engine으로 구성 단순
- 리스크:
  - runtime vocabulary adaptation보다는 grammar-constrained 구성에 가깝다
  - 자유발화 비고에는 불리할 수 있다

## OpenAI gpt-4o-mini-transcribe

- 실행 방식: 브라우저 direct call
- partial 지원: 아니오
- dictionary 적용: domain prompt + 공통 후처리
- 장점:
  - 테스트 시작 장벽이 가장 낮다
- 리스크:
  - 온라인 필수
  - direct-call 보안 위험

보안 경고:

- 이 빌드는 테스트 전용이며 OpenAI API 키가 클라이언트에 노출될 수 있으므로 외부 배포 금지
- 테스트 후 키 폐기 또는 재발급 권장
