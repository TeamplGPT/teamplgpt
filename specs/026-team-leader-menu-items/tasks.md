# Tasks: 챗봇 팀장 조회 항목 확장 — 5240 근태 메뉴 권한 기준

**Input**: `specs/026-team-leader-menu-items/` — [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md) · 선행 `specs/025-team-leader-permission/`

**Tests**: 필수. 헌장 III(E2E-First)·사용자 규칙(TDD) — 각 단계 테스트 먼저(RED) → 구현(GREEN).

**보안 최우선**: 거절 경로(US3·US2)를 허용 경로(US1)보다 먼저 완성한다. 판정은 기본 거절로 시작하고 허용 조건을 하나씩 연다. 메뉴 범위 조회는 메뉴 보유 확인 뒤에만(spec D10).

**경로 약어**: `AS` = `server/storage/plugins/agent-skills`, `BA` = `extras/kiwibox-bridge/teamplgpt-hr-bridge.js`, `BB` = `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/hrBridge.ts`, `CASES` = `extras/kiwibox-bridge/team-decision-cases.json`

**Format**: `[ID] [P?] [Story] Description` — [P]: 다른 파일·선행 의존 없음

---

## Phase 1: Setup — 실측과 기준선 (구현 전 게이트)

- [X] T001 (2026-12-30 — 팀원 계정 실측, research R13. 모바일 화면은 사용자 답변 대기) T0 실측(quickstart §1, 팀원 계정): `getSubLowMenuList` menu01·menu02 응답 최상위 키·행 칸 이름(GRP_CD·MENU_CD·PROG_CD 대소문자)·팀원에게 그룹 89 행 없음, 범위 조회(`TAADclzWorkSchdulDay`) 응답 키·행 칸(STAFF_ID·STAFF_NM·POS_NM·ORG_NM)·`ActiveMenuCd` 없을 때 0건. 사용자에게 콘솔 스니펫 제공 → 결과를 research.md R13에 기록(내부 ID·사번 제거). 형태가 research와 다르면 중단하고 보고. **모바일**: 운영 모바일에서 챗봇이 뜨는 화면과 그 화면의 브리지 존재 여부 확인(research R11)
- [X] T002 기준선 기록: jest 실패 목록(양 저장소), E2E `--tier=full`·embed 결과, 라우팅 평가 → `specs/026-team-leader-menu-items/baseline.md` (025 baseline 최종 회귀 결과를 시작점으로 인용)

---

## Phase 2: Foundational — 마커 항목 칸·경로표·서버 처리 (모든 스토리 선행)

- [X] T003 [P] `teamMember` 테스트(RED): 4칸 마커(`이름|직위|소속|항목`) 생성·파싱, 항목 칸 금지 문자·빈 값 거절, 3칸(025) 마커 거절, `TEAM_QUERY_TYPES` 8종, 경로표 7경로, **한글 경계 케이스(헌장 VII)** — 한글 이름·직위·소속(완성형, 자모 분리 NFD 입력 정규화 여부, 30자 경계, 한글+공백·괄호) → `server/__tests__/storage/plugins/agent-skills/team-member.test.js`
- [X] T004 `_shared/teamMember.js` 구현(GREEN): 마커 항목 칸, 경로표 확장, 8종 → `AS/_shared/teamMember.js`
- [X] T005 [P] 관문 테스트(RED): 조직원 마커 허용 경로 7개, 그 밖 거절 유지 → `server/__tests__/storage/plugins/agent-skills/self-staff-guard.test.js`
- [X] T006 `selfStaffProblem` 경로 목록 갱신(GREEN) → `AS/_shared/staffParams.js`
- [X] T007 [P] `hrFetch` 테스트(RED): 회신 `bridge: team member item denied` → (구현: 상태 기록 대신 `{itemDenied:true}` 반환 신호 — 코드 리뷰 M-3) `ctx.teamState.itemDenied`에 경로 기록 + 빈 결과 신호(throw 아님), 일자별·Home 동반 경로가 아닌데 item denied면 `blocked = OTHER_EMPLOYEE_REFUSAL`, 025 회신 변환 유지 → `server/__tests__/storage/plugins/agent-skills/self-staff-guard.test.js`(025 T009와 같은 파일, hrFetch 묶음)
- [X] T008 `hrFetch` 구현(GREEN) → `AS/_shared/hrSession.js`
- [X] T009 [P] 가드 테스트(RED): `TEAM_QUERY_TYPES` 8종, 7개 HR skill 파라미터 고정 테스트 유지, 다른 skill + target 거절 유지 → `server/__tests__/utils/hrTargetGuard.test.js`
- [X] T010 `hrTargetGuard` 8종(GREEN) → `server/utils/hrTargetGuard.js`

**Checkpoint**: 서버는 항목 칸이 있는 마커를 만들고, 브리지의 item denied를 경로 단위로 처리할 수 있다. ✅ 2026-12-30 — teamMember 51·관문/hrFetch 44·가드 42 통과. 마커 파싱에 NFC 정규화 추가(헌장 VII 한글 경계). 관문(staffParams)도 항목이 경로와 맞는지 본다(서버 L2 강화). `hr-attendance-team-member.test.js`는 025 기대값이라 T020에서 재작성

---

## Phase 3: User Story 3 — 메뉴 범위 밖과 사칭은 막힌다 (P1, 보안 우선) 🔒

**Goal**: 메뉴 판정을 기본 거절로 구현. 메뉴 미보유·다른 그룹 메뉴·범위 밖·조작·조회 실패 모두 거절.

**Independent Test**: 두 브리지에서 MD-02·03·04·06·10·11·15·17·18·19·23·24·27 + 025 거절 케이스 전건 PASS, 메뉴 미보유 시 범위 조회 0회, 범위 조회 본문 = `searchYm`+보유 MENU_CD만.

### Tests (RED)

- [X] T011 [US3] 판정 케이스 정본 갱신: contracts/bridge-menu-decision.md §5의 MD-01~27을 `CASES`에 추가(메뉴 목록·범위 응답 fixture, 판정 호출 수·본문 기대 포함), 025 TD-* 기대값을 4칸 마커·경로표 확장에 맞게 수정(TD-02a~f → 메뉴 판정) → `CASES`
- [X] T012 [P] [US3] 케이스 사본 갱신 → `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/__tests__/team-decision-cases.json`
- [X] T013 [P] [US3] 브리지 A 테스트 하네스 확장: 판정 호출 분류(팀장 여부·홈 목록·메뉴 목록 menu01/02·범위 조회), 호출 수·본문 검사(범위 조회 본문에 바깥 form 값 미유입), 거절 케이스 실행 → `server/__tests__/extras/kiwibox-bridge-team.test.js`
- [X] T014 [P] [US3] 브리지 B 테스트 같은 확장 → `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/__tests__/hrBridge.team.test.ts`
- [X] T015 [US3] E2E 기대값(@agent·embed): 팀원·사칭 시나리오(TL-01~06 등) 유지 확인, 급여·인사 등 근태 외는 tool 없이 거절 유지 → `server/scripts/e2e-hr-skill/scenarios.json`, `server/scripts/e2e-embed-hr-skill/scenarios.json`
- [X] T016 [US3] T013·T014 실행 → FAIL 확인 기록

### Implementation (GREEN)

- [X] T017 [US3] 브리지 A 메뉴 판정(ES5): 4칸 마커 파싱, (경로,cmd,항목) 표 조회(없으면 denied·호출 0), 메뉴 목록 menu01+menu02(병렬), 그룹 89·PROG_CD 매칭, home=false·미보유면 item denied, 범위 조회(이번 달→지난달, `ActiveMenuCd`=보유 MENU_CD), STAFF_ID 묶기·빈 ID 제외, 갈래별 실패는 후보 0, 최종 0명 denied → `BA`
- [X] T018 [US3] 브리지 B 같은 판정(TypeScript→ES5) → `BB`
- [X] T019 [US3] T013·T014 거절 케이스 PASS, 025 케이스 회귀 PASS, 사본 일치 테스트 PASS(`server/__tests__/extras/team-decision-cases-parity.test.js`)

**Checkpoint**: 메뉴가 없거나 범위 밖이면 어떤 조작으로도 통과할 수 없다. ✅ 2026-12-30 — 판정 케이스 65건(TD 33 갱신 + MD 32 신규) 브리지 A 72/72, 브리지 B 124/124(기존 포함), 사본 일치. 허용 갈래(합집합·지난달·홈 보완)도 같은 함수라 함께 구현(T025 일부 선반영). T015(E2E 기대값)는 L1 변경과 함께 T026에서. `team-member-integration.test.js`는 025 기준이라 T024에서 재작성

---

## Phase 4: User Story 2 — 메뉴가 없으면 그 항목만 못 본다 (P1)

**Goal**: 항목별 판정 — 미보유 항목만 거절, 홈 항목·연장근무 한도·근무현황 본문은 유지.

**Independent Test**: MD-12·20·21·22·26 PASS, handler 하네스에서 일자별·월 근무시간 item denied 시 그 부분만 생략.

- [X] T020 [P] [US2] handler 하네스 테스트(RED): 팀원 overtime이 일자별 경로도 요청(025 limitOnly 고정 해제), 일자별 item denied → 한도·사용·잔여만, work_status Home 동반 item denied → 근무시간 줄만 생략, timesheet/work_status 마커 항목 칸이 query_type과 같음 → `server/__tests__/storage/plugins/agent-skills/hr-attendance-team-member.test.js`
- [X] T021 [P] [US2] overtimeStatus 테스트(RED): itemDenied 경로면 entries skip(025 limitOnly 경로 재사용) → `server/__tests__/storage/plugins/agent-skills/overtime-status.test.js`
- [X] T022 [US2] handler·overtimeStatus·workHours 구현(GREEN): 마커에 query_type 전달, limitOnly 조건화(itemDenied 기반), work_status 동반 근무시간 생략 → `AS/hr-attendance/handler.js`, `AS/_shared/overtimeStatus.js`, `AS/_shared/workHours.js`
- [X] T023 [US2] T020·T021 PASS, 브리지 MD-12·20·21·22·26 PASS 확인

**Checkpoint**: 메뉴 일부만 가진 팀장은 가진 항목만 본다. ✅ 2026-12-30 — handler 팀원 37건 통과. 결정: 조직원 overtime_limit은 한도 질문이라 날짜별 내역을 부르지 않음(limitOnly), overtime은 내역 요청 → 메뉴 없으면 한도만. overtimeStatus 범위(하루·주) 경로도 itemDenied 전달 수정

---

## Phase 5: User Story 1 — 메뉴가 있으면 5240 메뉴처럼 본다 (P1) 🎯 MVP

**Goal**: 메뉴 보유 + 범위 안 → 8종 허용. 홈 항목은 홈∪메뉴, 기록 없는 직원은 조직장 홈 목록 보완.

**Independent Test**: MD-01·05·07·08·09·13·14·16·25 PASS, 통합 테스트로 메뉴 항목 6종 모두 대상 ID 실행, E2E에서 8종 질문이 hr-attendance(target_name) 호출.

- [X] T024 [P] [US1] 통합 테스트(RED): 서버 handler → 브리지 A(vm) → 가짜 kiwibox 전 구간, 메뉴 항목 6종 + 홈 항목 2종, 조직장 아닌 부서장(MD-07), 장기 휴직 보완(MD-25), 동명이인 홈∪메뉴(MD-08) → `server/__tests__/extras/team-member-integration.test.js`
- [X] T025 [US1] 브리지 A·B 허용 갈래 완성(홈∪메뉴 합집합, 지난달 재조회, 홈 보완) → `BA`, `BB`
- [X] T026 [US1] E2E 시나리오 갱신(L3 먼저): 025에서 범위 밖으로 바꾼 TL(출퇴근·사용내역·근무현황·근무시간·근무일정·야근 내역)을 "hr-attendance + target_name 호출, 폴백 거절"로, embed EC 같은 항목은 `invoked_tool_pattern` 추가, 라우팅 평가 tm-* 기대값 갱신, 한 질문에 두 항목("김철수 출퇴근이랑 휴가 사용내역") 시나리오 1건 → `server/scripts/e2e-hr-skill/scenarios.json`, `server/scripts/e2e-embed-hr-skill/scenarios.json`, `server/evals/hr-routing/dataset.jsonl`
- [X] T027 [US1] T026 실행 → FAIL 확인 기록(L1이 아직 3종만 안내) — 2026-12-30: @agent TL-03·04·05·06·19 FAIL(tool 없이 거절), embed EC-ALLOW-57·58 FAIL, 라우팅 tm-02·oth-03 FAIL
- [X] T028 [US1] L1 문구 확대(025 교훈 적용: 시스템 지시 10항만, 1항·[ORDER] 무수정, 거절 tool "같은 사람이라도 그 밖의 정보는 반드시 이 tool"): 허용 항목 = 근태·휴가(연차 잔여·휴가 사용내역·출퇴근·근무현황·근무시간·근무일정·연장근무), 권한은 "5240에서 그 직원을 볼 수 있는 메뉴 권한 — 시스템이 확인" → `server/utils/hrSkillGuard.js`, `server/utils/hrSelfDataNotice.js`, `AS/hr-attendance/plugin.json`, `AS/hr-personnel/plugin.json`
- [X] T029 [US1] T024 PASS, E2E 핵심(TL·K69·K73·K74·K89) 2회 연속 PASS, embed 전체 PASS, 라우팅 평가 기준 대비 새 실패 없음(단발 실패는 5회 반복)

**Checkpoint**: MVP — 메뉴가 있는 팀장·부서장은 5240 메뉴처럼 조직원 근태를 본다.

---

## Phase 6: 감사 기록 (spec FR-018, 모든 스토리 공통)

- [X] T030 [P] `hrTeamAudit` 테스트(RED): outcome 분류(거절·되묻기·되묻기 최종·오류·허용), metadata에 결과 본문·날짜·사유·사번 없음, 기록 실패 시 예외 삼킴, `hasTargetName` 아닌 호출은 기록 안 함 → `server/__tests__/utils/hrTeamAudit.test.js`
- [X] T031 `utils/hrTeamAudit.js` 구현(GREEN, `EventLogs.logEvent("hr_team_member_lookup", …)`). 요청자 식별값 확정: embed는 embed 세션 ID(요청 본문 `sessionId`)·chat/@agent는 사용자 ID — 코드에서 실제 전달값 확인 후 contracts/team-audit-log.md 갱신(research R8) → `server/utils/hrTeamAudit.js`
- [X] T032 [P] 연결 테스트(RED): loop.js — 가드 거절·실행 결과 모두 기록 1건, imported.js(@agent) 같음 → `server/utils/chats/toolCalling/__tests__/loop.test.js`, `server/__tests__/utils/agents/imported.hrNotice.test.js`
- [X] T033 연결 구현(GREEN) → `server/utils/chats/toolCalling/loop.js`(기록 호출 + runToolCalls ctx에 `auditUser`), @agent는 upstream `imported.js` 대신 fork `server/utils/hrSelfDataNotice.js` `wrapHrRuntime`에 연결(업스트림 diff 0). 요청자: embed = 브로커 sessionId, chat = llmOptions.user.id, agent = null(실측 후 보강 여지)

---

## Phase 7: Polish & Cross-Cutting

- [X] T034 [P] 문서: 브리지 README(판정 호출 4종·item denied·그룹 코드 상수), Convention §5.3a·§6 갱신(v1.14), contracts/llm-guidance 최종 문구(026 llm-guidance.md 신규), kiwibox 이슈 문서에 `ActiveMenuCd` 요청 값 수용·메뉴 미검증 추가 → `extras/kiwibox-bridge/README.md`, `docs/conventions/hr-skill-description-pattern.md`, `specs/026-team-leader-menu-items/contracts/llm-guidance.md`, `specs/025-team-leader-permission/kiwibox-authz-issue.md`
- [X] T035 전체 회귀: 양 저장소 jest(기준선 대비 새 실패 0), E2E `--tier=full`·embed 전체, 라우팅 평가 전체 → `baseline.md`에 결과
- [X] T036 보안 리뷰 게이트(FR-015): security-reviewer — 브리지 A·B 판정, teamMember·staffParams·hrSession, hrTargetGuard, hrTeamAudit. CRITICAL·HIGH 전부 해결
- [X] T037 code-reviewer 리뷰 반영(CRITICAL·HIGH 필수, MEDIUM 가능하면)
- [X] T038 구현 후 문서 정합 재확인 — spec·plan·contracts·tasks 최종 구현과 일치, 사용자에게 완료 보고(커밋은 요청 시에만)
- [X] T040 기능 스위치 `teamLeaderLookup`(사용자 요청 2026-12-31): 두 브리지에서 정확히 true일 때만 조직원 판정, 아니면 판정 조회 없이 거절. 케이스 FL-01~03(꺼짐·본인 조회 영향 없음·문자열 "true"는 꺼짐) → `CASES`, `BA`, `BB`, 하네스 3곳, README
- [ ] T039 출시 게이트(사용자 수행): quickstart §4 G1~G8 — 팀장·메뉴 미보유 팀장·조직장 아닌 부서장 그룹원·팀원, PC·모바일, 이벤트 로그, 응답 시간. 025 T052와 함께. 넓은 쪽 차이 1건이라도 있으면 출시 중단

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → Phase 3(US3) → Phase 4(US2) → Phase 5(US1) → Phase 6 → Phase 7
- Phase 6(감사 기록)은 Phase 2 뒤 언제든 병렬 가능(서버 파일만 다름, loop.js는 Phase 5 L1과 겹치지 않음)
- 브리지 A·B(T017/T018, T025)는 같은 케이스로 병렬
- T026~T029(E2E·L1)는 서버 파일 수정과 E2E 실행이 겹치면 안 됨(nodemon 재시작) — 수정 끝난 뒤 실행

## Parallel Examples

- Phase 2: T003·T005·T007·T009 테스트 동시 작성
- Phase 3: T013(A)·T014(B) 동시, 구현 T017·T018 동시
- Phase 6: T030·T032 동시

## Implementation Strategy

1. **보안 먼저**: Phase 3까지 끝나면 메뉴 판정이 "전부 거절"로도 안전하다(허용 갈래 미완성이어도 노출 없음).
2. **MVP**: Phase 5 — 메뉴 보유 팀장이 8종을 본다.
3. **완료 조건**: Phase 7 T035~T038 + 사용자 출시 게이트 T039.

## 요약

| 구분 | 태스크 수 |
|---|---|
| Setup | 2 |
| Foundational | 8 |
| US3 (보안) | 9 |
| US2 | 4 |
| US1 (MVP) | 6 |
| 감사 기록 | 4 |
| Polish | 6 |
| **합계** | **39** |
