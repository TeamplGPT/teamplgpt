# Implementation Plan: 챗봇 팀장 권한 추가 — 5240 팀장 조직원 근태·휴가 조회

**Branch**: `feature/skill-modify-hrchat-merge` (teamplgpt) · okrservice도 같은 이름의 기능 브랜치 | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/025-team-leader-permission/spec.md`

## Summary

5240이 조직장으로 판정한 팀장이 위젯 챗봇에서 **5240 홈이 그 팀장에게 보여 주는 조직원** 한 명의 5240 팀장 화면 항목(연차·보상휴가 잔여, 연장근무 한도·사용·잔여 — spec D3, 2026-12-30 개정. 최초 계획은 근태·휴가 8종)을 이름으로 물을 수 있게 한다(범위는 5240과 정확히 같음 — 겸직 조직장·하위 조직 포함). AI는 `target_name`(+필요하면 `target_position`·`target_org`)만 넘기고, 서버는 사번 자리에 `$TEAM_MEMBER:<이름>|<직위>|<소속>` 표시를 넣어 브라우저 브리지로 위임한다([contracts/team-member-marker.md](contracts/team-member-marker.md)). 브리지는 요청마다 **5240 홈과 같은 두 세션 기준 조회**(팀장 여부·팀장 조직원 목록)를 값 없이 부르고, 그 목록 안에서만 이름을 내부 ID로 바꿔 실행한다([contracts/bridge-team-decision.md](contracts/bridge-team-decision.md)). 5240 서버가 세션 값으로 덮어쓰므로 화면·설정·요청 값으로는 판정이 바뀌지 않는다. 그 밖의 다른 직원 질문은 지금처럼 거절하고, 서버 폴백·@agent 경로에서는 조직원 조회를 거절한다.

## Technical Context

**Language/Version**: JavaScript(Node, TeamplGPT server·agent-skills), 브라우저 ES5 IIFE(`extras/kiwibox-bridge/teamplgpt-hr-bridge.js`), TypeScript → ES5(okrservice `widgets/client/messenger/widget/hrBridge.ts`)

**Primary Dependencies**: 기존 `_shared/hrSession.hrFetch`(위임·폴백), `_shared/staffParams`(사번 관문), `utils/hrSelfDataNotice`·`utils/hrSkillGuard`(다른 직원 거절 층), `toolCalling/loop.js`·`agents/imported.js`(HR 실행 감싸기). 신규 외부 의존성 없음

**Storage**: 없음(판정 결과 저장·캐시 금지)

**Testing**: TeamplGPT jest(`hrHandlerHarness`, `self-staff-guard`, 브리지 A vm 로드 테스트), okrservice jest(jsdom `hrBridge.test.ts`), E2E `server/scripts/e2e-hr-skill`(@agent)·`server/scripts/e2e-embed-hr-skill`(embed), 라우팅 평가 `server/evals/hr-routing`

**Target Platform**: 위젯 챗봇(embed + 브리지 위임)에서 동작. chat/query·API·@agent는 거절 경로만

**Project Type**: HR agent-skill(서버 plugin) + 서버 utils + 웹 위젯 브리지 2종

**Performance Goals**: 팀원 질문 응답 시간이 본인 질문 대비 +2초 이내(SC-006). 판정용 kiwibox 조회 2회/요청

**Constraints**: kiwibox 무수정 · 판정은 요청마다(캐시 금지) · 내부 ID는 브라우저 밖으로 안 나감 · 브리지 A ES5 유지 · `OTHER_EMPLOYEE_REFUSAL` 문구 불변 · 업스트림 파일 무변경

**Scale/Scope**: TeamplGPT — hr-attendance(handler·plugin.json), `_shared` 4개(teamMember 신규·staffParams·hrSession·workHours·overtimeStatus), utils 3개(hrTargetGuard 신규·hrSkillGuard·hrSelfDataNotice), 실행 감싸기 2곳(loop.js·imported.js), 브리지 A + README + 판정 케이스 JSON, 테스트·E2E 시나리오. okrservice — hrBridge.ts + 테스트 + 케이스 사본

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 판정 | 비고 |
|---|---|---|
| I. 최소 범위·업스트림 발산 최소화 | 통과 | fork 전용 HR skill·utils·브리지만. `loop.js`·`imported.js`는 이미 fork HR 훅이 있는 지점에 한 줄 연결. 신규 로직은 신규 파일(`teamMember.js`, `hrTargetGuard.js`)로 격리 |
| II. 스펙 비례 | 통과 | 파라미터 계약 변경 + 권한 판정 방식 변경 + 2저장소 → 트랙 5 진행 중(spec 승인 2026-12-30) |
| III. E2E-First | 준수 | 시나리오 append → FAIL 확인 → L1 문구 수정 → 전건 PASS(tasks Phase 2). 기존 K69 등 기대값 변경을 먼저 반영 |
| IV. Description-Driven·Multi-Layer | 준수(예외 기록) | L1 plugin.json·시스템 지시·거절 tool 설명, L2 서버 관문·target 가드·브리지 판정, L3 E2E. **handler 수정 예외**: Complexity Tracking 참조 |
| V. 3-Mode 일관성 | 확인 → 계획 반영 | research R11: embed(브리지)만 허용 경로, chat/query·API·@agent는 거절, react는 HR tool 없음. @agent E2E + embed E2E 둘 다 실행 |
| VI. Conventional Commits 한국어 | 준수 예정 | scope `team-leader-permission`, 사용자 요청 시에만 커밋 |
| VII. i18n | 해당 없음 | 위젯 UI 문자열 추가 없음(답변 본문·서버 문구만) |
| Convention(HR description) | 준수 | 새 파라미터 `target_name` — 주기 파라미터 아님 → T-A/T-B 해당 없음. §5 경계 키워드 표 갱신, §6.2 회귀 절차 |
| 보안(사용자 규칙) | 준수 | 입력 검증(이름 형식), fail-closed, 내부 식별자 비노출, 위젯 내부 설계 비공개 |

Phase 1 후 재확인: 판정이 브라우저에 있다는 점은 spec D1(기준 A)·D2의 결정 범위 안이다. 위반 없음, 통과.

## Project Structure

### Documentation (this feature)

```text
specs/025-team-leader-permission/
├── spec.md
├── plan.md                         # 이 파일
├── research.md                     # R1~R15
├── data-model.md
├── quickstart.md                   # T0 실호출·테스트·E2E·수동 확인
├── contracts/
│   ├── team-member-marker.md       # 서버↔브리지 마커 계약
│   ├── bridge-team-decision.md     # 브리지 판정 순서·회신·케이스 TD-01~18
│   └── llm-guidance.md             # L1 문구 초안
├── kiwibox-authz-issue.md          # (tasks에서 작성) kiwibox 팀 전달용
├── checklists/requirements.md
└── tasks.md                        # /speckit-tasks
```

### Source Code

```text
teamplgpt/
├── server/storage/plugins/agent-skills/
│   ├── _shared/
│   │   ├── teamMember.js           # 신규: 이름 정규화·검증, staffMarkerFor, 팀원 허용 경로 목록
│   │   ├── staffParams.js          # 관문: 단일 마커·팀원 마커 경로 제한
│   │   ├── hrSession.js            # 폴백 팀원 마커 거절, 브리지 denied/ambiguous 변환
│   │   ├── workHours.js            # 마커 주입 → staffMarkerFor
│   │   └── overtimeStatus.js       # 마커 주입 → staffMarkerFor
│   └── hr-attendance/
│       ├── handler.js              # target_name 받기·검증·마커·첫 줄
│       └── plugin.json             # description·target_name (L1)
├── server/utils/
│   ├── hrTargetGuard.js            # 신규: target_name이 엉뚱한 skill/유형이면 거절
│   ├── hrSkillGuard.js             # 시스템 지시 1·10항·[ORDER]
│   └── hrSelfDataNotice.js         # 거절 tool 설명, TEAM_DATA_NOTICE
├── server/utils/chats/toolCalling/loop.js   # hrTargetGuard 연결
├── server/utils/agents/imported.js          # hrTargetGuard 연결(@agent)
├── extras/kiwibox-bridge/
│   ├── teamplgpt-hr-bridge.js      # 판정 단계
│   ├── team-decision-cases.json    # 신규: 판정 케이스 정본
│   └── README.md                   # 오류 문구 표
├── server/__tests__/...            # 관문·가드·안내·하네스·브리지·통합
├── server/scripts/e2e-hr-skill/scenarios.json
├── server/scripts/e2e-embed-hr-skill/scenarios.json
└── server/evals/hr-routing/        # 라우팅 평가 케이스

okrservice/widgets/client/messenger/widget/
├── hrBridge.ts                     # 판정 단계(A와 동일)
└── __tests__/
    ├── hrBridge.test.ts
    └── team-decision-cases.json    # 사본(정본과 일치 검사)
```

**Structure Decision**: 기존 HR skill·브리지 구조를 확장한다. 판정 로직은 두 브리지에 각각 구현하되 같은 케이스 JSON으로 동기화한다(공유 모듈은 A가 빌드 없는 ES5 파일이라 불가).

## 구현 순서 (tasks의 뼈대)

1. **T0 kiwibox 실호출 확인**(quickstart §0) — 팀장·팀원 테스트 계정 필요. 가정이 틀리면 중단.
2. **L3 먼저**: E2E 시나리오 추가(다른 직원 근태·휴가 8종 → 호출+거절, 근태 외·호칭·일괄 → tool 없이 거절, K69/K73/K74 기대값 변경), 라우팅 평가 케이스 → FAIL 확인.
3. **서버 L2**: teamMember.js → 관문·폴백 → handler·workHours·overtimeStatus 마커 → hrTargetGuard + 연결 → 안내문·첫 줄. 각각 jest 먼저.
4. **L1 문구**: plugin.json·hrSkillGuard·거절 tool 설명(contracts/llm-guidance.md) → E2E PASS까지 조정, 문구 일치 테스트 갱신.
5. **브리지 A**: 판정 케이스 JSON → 테스트 → 구현 → README.
6. **브리지 B**(okrservice): 케이스 사본 → 테스트 → 구현.
7. **통합 테스트**: handler → 브리지 A → 가짜 kiwibox.
8. **kiwibox 이슈 문서**, 전체 회귀(E2E full·embed·jest 양 저장소), quickstart §3 수동 확인.
9. **보안 리뷰 게이트**(spec FR-017): security-reviewer로 서버 관문·target 가드·두 브리지 판정을 검토. CRITICAL·HIGH 0건이 될 때까지 완료 보고 금지.

> **보안 최우선**: 5240이 그 팀장에게 보여 주는 조직원만, 5240이 판정한 팀장만, 판정은 세션 기준 5240 조회로만. T0에서 두 조회의 세션 기준 동작·5240 홈 목록과의 일치가 확인되지 않으면 구현을 진행하지 않고 사용자에게 보고한다.

## 사용자 확인이 필요한 plan 결정 (spec과 다른 점)

| # | spec | plan 제안 | 이유 |
|---|---|---|---|
| P1 | D9·US4: 동명이인 | **확정(2026-12-30)**: 직위·소속을 보여 주며 되묻고, `target_position`·`target_org`로 모두 맞는 한 명을 조회. 그래도 여러 명이면 조회 불가 안내 | 5240 범위에 하위 조직이 포함되어 소속도 구분에 쓴다(R8-2026-12-30) |
| P2 | D14: 첫 줄 표기 | `> 조회 대상: <이름>` + AI가 넘긴 직위·소속 | 서버는 브리지가 확인한 직위·소속을 받지 못한다(회신 정규화, R9). 확인 필요 |
| P3 | D5: 조회 범위 | **확정(2026-12-30)**: 5240 팀장 조직원 목록과 동일(겸직 조직장·하위 조직 포함, 겸직 발령자 제외) | 사용자 결정 "5240이 정하는 대로 무조건 따라"(R6-2026-12-30) |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| handler.js 수정(헌장 IV 무수정 원칙) | `target_name` 파라미터를 받고 사번 칸 마커를 바꾸는 것은 파라미터 계약·조회 대상 결정(L2 코드)이지 LLM 행태 제어가 아니다. 마커 주입 지점이 handler·workHours·overtimeStatus에 하드코딩돼 있다 | description만으로는 사번 칸을 바꿀 수 없다. 별도 skill 신설은 8종 조회 로직을 복제해야 해서 회귀·발산이 더 크다 |
| 판정 로직 2중 구현(브리지 A·B) | 두 위젯(TeamplGPT 임베드, insa.team)이 각자 브리지를 가진다 | A는 빌드 없는 ES5 파일이라 B와 모듈 공유 불가. 같은 케이스 JSON + 사본 일치 테스트로 동기화 |
| 서버 공통 가드 신설(`hrTargetGuard`) | LLM이 `target_name`을 급여 등 다른 skill에 붙이면 그 handler가 인자를 무시하고 본인 데이터를 돌려줘 타인 것처럼 답할 위험(R4) | 7개 skill 모두에 거절 파라미터 추가는 description 회귀 범위가 훨씬 크다 |
