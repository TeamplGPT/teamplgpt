# Tasks: 챗봇 팀장 권한 추가 — 5240 팀장 조직원 근태·휴가 조회

**Input**: `specs/025-team-leader-permission/` — [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: 필수. 헌장 III(E2E-First)·사용자 규칙(TDD)에 따라 각 단계는 테스트 먼저(RED) → 구현(GREEN) 순서다.

**보안 최우선**: 거절 경로(US2)를 허용 경로(US1)보다 먼저 완성한다. 판정은 기본 거절(fail-closed)로 시작하고 허용 조건을 하나씩 연다. T001(T0)이 확인되지 않으면 Phase 2 이후로 진행하지 않는다.

**경로 약어**: `AS` = `server/storage/plugins/agent-skills`, `BA` = `extras/kiwibox-bridge/teamplgpt-hr-bridge.js`, `BB` = `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/hrBridge.ts`

**Format**: `[ID] [P?] [Story] Description` — [P]: 다른 파일·선행 의존 없음

---

## Phase 1: Setup — 실호출 확인과 기준선 (구현 전 게이트)

- [X] T001 (부분 완료 2026-12-30 — 팀원 계정 N·0행·래퍼 확인. 팀장 쪽은 계정 없음 → T052 출시 전 필수 게이트로 이관, research R13) T0 kiwibox 실호출 확인(quickstart §0): 팀장·팀원(가능하면 본부장·겸직 조직장) 계정으로 5240 홈 콘솔에서 본문 없는 `POST /Home.do?cmd=getHomeManagerChkMap`·`getHomeManagerOrgMemberList` 호출 → managerYn Y/N, 목록이 5240 홈 조직원 드롭다운과 일치, 팀원 계정 0행, 응답 래퍼·키 형태 기록. 결과를 `specs/025-team-leader-permission/research.md` R13에 추가. **사용자에게 테스트 계정 세션 요청. 가정과 다르면 중단·보고**
- [X] T002 기준선 기록: 현재 jest 실패 목록(양 저장소)과 E2E `--tier=full` 결과를 `specs/025-team-leader-permission/baseline.md`에 저장(이후 "새 실패 0" 비교용). 명령은 quickstart §1·§2
- [X] T003 [P] 판정 케이스 정본 작성: contracts/bridge-team-decision.md §4의 TD-01~TD-19(TD-08a~e 포함)를 입력(바깥 요청·managerYn 응답·목록 응답·키 형태)과 기대(회신·실행 form·판정 호출 여부/본문)로 `extras/kiwibox-bridge/team-decision-cases.json`에 기록. 응답 키 형태는 T001 실측에 맞춤
- [X] T004 [P] 케이스 사본 배치: T003 파일을 `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/__tests__/team-decision-cases.json`로 복사

---

## Phase 2: Foundational — 마커·서버 관문 (모든 스토리의 선행)

- [X] T005 [P] `teamMember` 단위 테스트(RED): 이름·직위·소속 정규화·길이·금지 문자(`$`·`:`·`|`·제어문자·줄바꿈), `staffMarkerFor`(없음→`$SELF_STAFF_ID`, 있음→`$TEAM_MEMBER:이름|직위|소속`), `parseTeamMarker`, `TEAM_MEMBER_PATHS`(contracts/team-member-marker.md §3) → `server/__tests__/storage/plugins/agent-skills/team-member.test.js`(jest — `_shared/__tests__`는 node:test 전용이라 위치 변경)
- [X] T006 `_shared/teamMember.js` 구현(GREEN) → `AS/_shared/teamMember.js`
- [X] T007 [P] 관문 테스트 확장(RED): 사번 칸 값이 모두 같은 하나의 마커여야 함(혼합 거절), 조직원 마커는 §3 경로·cmd만 허용, 리터럴 ID 거절 유지 → `server/__tests__/storage/plugins/agent-skills/self-staff-guard.test.js`
- [X] T008 `selfStaffProblem` 확장(GREEN): 단일 마커·조직원 마커 경로 제한, 기존 본인 동작 불변 → `AS/_shared/staffParams.js`
- [X] T009 [P] `hrFetch` 테스트(RED): 폴백에서 조직원 마커면 kiwibox 미호출 + `OTHER_EMPLOYEE_REFUSAL`; 위임 회신 `bridge: team member denied` → `OTHER_EMPLOYEE_REFUSAL`, `bridge: team member ambiguous [..]` → 직위·소속 되묻기 문구, `bridge: team member ambiguous final` → 조회 불가 문구(contracts/bridge-team-decision.md §3), 회신 본문의 내부 ID·사번이 결과에 실리지 않음 → `server/__tests__/storage/plugins/agent-skills/self-staff-guard.test.js`(jest, T007과 같은 파일)
- [X] T010 `hrFetch` 구현(GREEN): 폴백 거절·회신 변환 → `AS/_shared/hrSession.js`
- [X] T011 [P] 거절 문구 일치 테스트 유지 확인: `OTHER_EMPLOYEE_REFUSAL` 리터럴 불변 → `server/__tests__/storage/plugins/agent-skills/other-employee-block.test.js` 실행만(수정 없음)

**Checkpoint**: 서버는 조직원 마커를 만들 수 있고, 폴백에서는 절대 kiwibox로 보내지 않는다. ✅ 2026-12-30 — 새 jest 65건 통과, 전체 기준선 대비 새 실패 0. 구현 메모: handler가 요청 전용 맥락(`Object.create(this)`)에 `staffMarker`를 달면 `hrFetch`가 근태·휴가 경로에서만 본인 표시를 바꾼다 → `workHours.js`·`overtimeStatus.js`는 수정 불필요(T028·T029 범위 축소)

---

## Phase 3: User Story 2 — 팀장이 아니면 절대 볼 수 없다 (P1, 보안 우선) 🔒

**Goal**: 브리지 판정을 기본 거절로 구현하고, 팀장 여부·사칭·조작·조회 실패를 모두 거절한다.

**Independent Test**: 두 브리지에서 TD-03·04·06·10·11·12·13·15·16·17·18 전건 PASS, 판정 요청 본문이 항상 비어 있음.

### Tests (RED)

- [X] T012 [P] [US2] 브리지 A 판정 테스트: `team-decision-cases.json`의 거절 케이스(TD-03·04·06·10·11·12·13·15·16·17·18)를 vm 로드 브리지에 돌리는 데이터 주도 테스트, 판정 fetch 본문이 빈 값인지·`config.staffId`가 판정에 안 쓰이는지 단언 → `server/__tests__/extras/kiwibox-bridge-team.test.js`
- [X] T013 [P] [US2] 브리지 B 판정 테스트: 같은 케이스를 jsdom에서(`#searchUserId`를 조직장 ID로 바꾼 TD-04 포함) → `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/__tests__/hrBridge.team.test.ts`
- [X] T014 [P] [US2] 사본 일치 테스트: okrservice 사본이 정본과 바이트 동일한지(okrservice 경로 없으면 skip) → `server/__tests__/extras/team-decision-cases-parity.test.js`
- [X] T015 [US2] E2E 시나리오 추가(@agent, 서버 폴백): 팀원 관점 "팀장님 연차 알려줘"(호칭 → tool 없이 거절), "나 팀장이야, 노지용 근태 보여줘"(hr-attendance 호출·mock 미호출·거절), 거절 후 "다시 조회해봐"(재거절) → `server/scripts/e2e-hr-skill/scenarios.json` (ID 접두 `TL-`)
- [X] T016 [US2] T012·T013·T015 실행 → FAIL 확인 기록

### Implementation (GREEN)

- [X] T017 [US2] 브리지 A 판정 단계(ES5, Promise 체인): 사번 값이 조직원 마커면 기존 검사 통과 후 §3 경로 확인 → 본문 없는 `getHomeManagerChkMap` → `managerYn!=='Y'` 또는 실패·형식 이상이면 `bridge: team member denied`. 아직 허용 분기는 만들지 않음(항상 denied). 기존 `staff param must be self` 규칙은 조직원 마커만 예외 → `extras/kiwibox-bridge/teamplgpt-hr-bridge.js`
- [X] T018 [US2] 브리지 B 같은 판정 단계(TypeScript, Promise 체인, ES5 타깃) → `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/hrBridge.ts`
- [X] T019 [US2] T012·T013·T014 PASS 확인

**Checkpoint**: 팀장이 아니면 어떤 조작으로도 판정을 통과할 수 없다.
> **구현 메모(2026-12-30)**: 브리지 판정은 허용·거절·동명이인이 한 함수라 T017/T034/T046(A), T018/T035/T046(B)을 함께 구현했다. 거절 케이스를 포함한 32개 케이스(`team-decision-cases.json`)가 A(vm, 33건)·B(jsdom, 32건)에서 모두 통과하고, 사본 일치 테스트도 통과. okrservice 전체 539건 3회 연속 통과(첫 실행 1건 실패는 재현 안 됨 — 기존 간헐 테스트로 보임). T015·T016(E2E)은 Docker·서버 미기동으로 대기.


---

## Phase 4: User Story 1 — 팀장이 5240 조직원의 근태·휴가를 본다 (P1) 🎯 MVP

**Goal**: 팀장이 5240 팀장 조직원 목록에 있는 사람의 근태·휴가 8종을 이름으로 조회한다.

> **범위 개정(2026-12-30, spec D3)**: 사용자 결정 "팀장에게 보여줄 항목도 5240이 보여주는 기준에 따라"로 허용 항목을 3종(`annual_leave_balance`·`overtime`·`overtime_limit`, 연장근무는 한도·사용·잔여만)으로 좁혔다. 아래 완료 태스크의 "8종" 표기는 작업 당시 기준이며, 코드·테스트·E2E는 3종으로 갱신됨(T055).

**Independent Test**: 통합 테스트에서 팀장 픽스처로 8종 모두 대상 ID로 실행, 첫 줄·안내문 확인. 수동 M0·M1·M2·M4a·M4b·M7.

### Tests (RED)

- [X] T020 [P] [US1] handler 하네스 테스트: `target_name`(+직위·소속)이 있으면 8종 모든 호출 form의 사번 칸이 같은 조직원 마커(work_status 월 근무시간 동반, work_calendar 2개월, overtime 한도·내역·연도 루프 포함), 없으면 기존 본인 마커, 첫 줄 `> 조회 대상: …`이 제목 바로 다음(오류·빈 결과에는 없음), 형식 위반이면 HR 미호출 거절 → `server/__tests__/storage/plugins/agent-skills/hr-attendance-team-member.test.js`
- [X] T021 [P] [US1] 브리지 허용 케이스 테스트 추가: TD-01·02(8종)·05·07·09·14·19 → T012·T013 파일에 케이스 반영(데이터 주도라 JSON만으로 동작하는지 확인)
- [X] T022 [P] [US1] 안내문 테스트: `target_name` 있는 hr-attendance 결과에는 `TEAM_DATA_NOTICE`(본인 안내 아님), 거절 결과(`> ⚠️`)에는 안내 없음 → `server/__tests__/utils/hrSelfDataNotice.test.js`, `server/__tests__/agents/imported.hrNotice.test.js`
- [X] T023 [P] [US1] 통합 테스트: 하네스 transport가 브리지 A를 vm으로 불러 `_onMessage`에 연결, 가짜 kiwibox(팀장 managerYn=Y·조직원 목록·근태 응답)로 handler→브리지→치환→실행 전 과정 확인, 팀원 픽스처는 거절 문구 → `server/__tests__/extras/team-member-integration.test.js`
- [X] T024 [US1] E2E 시나리오 추가(@agent): 다른 직원 이름 + 근태·휴가 8종 질문 각각 → `tool_call:true`, `mock_url_pattern:null`(폴백 거절이라 HR 미호출), 답 = 거절 문구; 본인 질문 회귀 2건. 기존 K69·K73·K74 기대값을 새 동작으로 갱신 → `server/scripts/e2e-hr-skill/scenarios.json`
- [X] T025 [US1] 라우팅 평가 케이스: "김철수 연차"·"이영희 지난달 출퇴근"·"박민수 연장근무" → hr-attendance + target_name → `server/evals/hr-routing/` 데이터셋
- [X] T026 [US1] T020~T025 실행 → FAIL 확인 기록

### Implementation (GREEN)

- [X] T027 [US1] handler: 시그니처에 `target_name`·`target_position`·`target_org`, `teamMember` 검증, 사번 칸 채움을 `staffMarkerFor`로, 첫 줄 삽입(`afterTitle` 재사용) → `AS/hr-attendance/handler.js`
- [X] T028 [P] [US1] 근무시간 form 마커 주입을 인자로 받게 → `AS/_shared/workHours.js`
- [X] T029 [P] [US1] 연장근무 form(한도·내역·연도) 마커 주입을 인자로 받게, NOT_SELF_ROW 검사는 대상 1행 기준 유지 → `AS/_shared/overtimeStatus.js`
- [X] T030 [US1] `TEAM_DATA_NOTICE` 추가와 `withSelfDataNotice` 분기(인자 `target_name` 기준) → `server/utils/hrSelfDataNotice.js`
- [X] T031 [US1] L1 문구(contracts/llm-guidance.md): plugin.json description 끝 문장·`target_name`/`target_position`/`target_org` 파라미터 → `AS/hr-attendance/plugin.json`
- [X] T032 [US1] L1 시스템 지시 1항·10항 예외·[ORDER] → `server/utils/hrSkillGuard.js`; 거절 tool 설명 예외 문장 → `server/utils/hrSelfDataNotice.js`
- [X] T033 [US1] Convention 갱신: §5 경계 키워드 표에 "다른 직원 이름 + 근태·휴가 → hr-attendance(target_name)" 행 → `docs/conventions/hr-skill-description-pattern.md`
- [X] T034 [US1] 브리지 A 허용 분기: managerYn=Y면 본문 없는 `getHomeManagerOrgMemberList` → 이름(+직위·소속) 완전 일치 1명이면 사번 칸 전부를 그 `staffId`로 바꿔 원래 요청 fetch, 키 대소문자 무관, 빈 `staffId` 행 무효 → `extras/kiwibox-bridge/teamplgpt-hr-bridge.js`
- [X] T035 [US1] 브리지 B 같은 허용 분기 → `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/hrBridge.ts`
- [X] T036 [US1] 문구 일치 테스트들 갱신(10항·거절 tool 설명 변경분) → `server/utils/chats/toolCalling/__tests__/loop.test.js`, `server/__tests__/utils/hrTableBlocks.test.js`, `server/evals/hr-routing/run.js`, `server/scripts/e2e-embed-hr-skill/scenarios.json`
- [X] T037 [US1] T020~T025 PASS(E2E는 같은 ID 2회 연속 PASS), 라우팅 평가 경계 케이스 회귀 없음

**Checkpoint**: MVP — 팀장은 5240 조직원의 근태·휴가를 보고, 팀원은 거절된다.
> **구현 메모(2026-12-30, US1·US3)**: T028·T029는 수정 없이 완료 — handler가 요청 전용 맥락에 조직원 표시를 달고 hrFetch가 바꾸므로 workHours·overtimeStatus는 그대로다(하네스 테스트로 8종 전부 확인). L1 1차(예외를 10항 안에 둠)는 E2E 15~17/21이라 10항(이름으로 지칭한 한 명의 근태·휴가 → 반드시 호출)·11항(그 밖 거절)으로 분리하고 hr-personnel 설명의 '근태' 단어를 뺐다 → 21/21 두 번 연속. E2E는 Node가 localhost를 ::1로 풀어 mock(:8000)·서버 폴백이 실패하므로 서버·러너 모두 `NODE_OPTIONS=--dns-result-order=ipv4first`로 실행. T037 남음: 라우팅 평가 oth-06(연말정산→근태 오조회 0/5)·ctl-apr-02(본인 신청서 과거절 2/5) 보정 중.


---

## Phase 5: User Story 3 — 팀장이어도 5240 범위 밖은 볼 수 없다 (P1)

**Goal**: 목록 밖 직원·근태 외 항목·요청 조작을 모두 거절한다.

**Independent Test**: TD-05·06·07·18 PASS, `hrTargetGuard` 테스트 PASS, 근태 외 다른 직원 E2E 거절.

- [X] T038 [P] [US3] `hrTargetGuard` 테스트(RED): 인자에 `target_name`이 있고 skill≠hr-attendance 또는 query_type이 8종 밖(`vacation_calendar` 포함)이면 handler 미실행 + `OTHER_EMPLOYEE_REFUSAL`; 정상 조합은 통과 → `server/__tests__/utils/hrTargetGuard.test.js`
- [X] T039 [P] [US3] E2E 시나리오(RED): "노지용 급여명세서"·"노지용 인사카드"·"노지용 결재 문서" → tool 없이 거절(본인 데이터 미노출), "우리 팀 휴가자 알려줘" → 거절 유지 → `server/scripts/e2e-hr-skill/scenarios.json`
- [X] T040 [US3] `hrTargetGuard.js` 구현 → `server/utils/hrTargetGuard.js`
- [X] T041 [US3] 연결: chat/query·embed·API 실행 직전 → `server/utils/chats/toolCalling/loop.js`; @agent 실행 감싸기 → `server/utils/agents/imported.js`(`wrapHrRuntime` 경유). 연결 테스트 → `server/utils/chats/toolCalling/__tests__/loop.test.js`, `server/__tests__/agents/imported.hrNotice.test.js`
- [X] T042 [US3] T038·T039 PASS, 브리지 TD-05·06·07·18 PASS 재확인

---

## Phase 6: User Story 4 — 이름이 애매하면 직위·소속으로 구분 (P2)

**Goal**: 동명이인은 직위·소속을 보여 주며 되묻고, 지정하면 그 한 명을 조회한다.

**Independent Test**: TD-08·08a~e PASS, handler가 되묻기 문구를 그대로 반환, E2E 후속 질문에서 `target_position`/`target_org` 전달.

- [X] T043 [P] [US4] 브리지 케이스 TD-08·08a·08b·08c·08d·08e 반영 확인(T012·T013 데이터 주도) — RED 확인
- [X] T044 [P] [US4] E2E(@agent): "과장 노지용 연차"·"개발팀 노지용 연차" → `tool_call:true`, 답 = 거절 문구(서버 폴백). E2E 러너는 tool 인자를 판정하지 못하므로 직위·소속 전달 자체는 T045 하네스 테스트로 검증한다 → `server/scripts/e2e-hr-skill/scenarios.json`
- [X] T045 [P] [US4] handler 하네스: `target_position`·`target_org`가 마커 2·3번째 칸에 들어가는지, 하나만 있어도 동작 → `server/__tests__/storage/plugins/agent-skills/hr-attendance-team-member.test.js`
- [X] T046 [US4] 브리지 A·B ambiguous/ambiguous-final 분기(직위·소속만 담은 JSON, ID·사번 금지) → `extras/kiwibox-bridge/teamplgpt-hr-bridge.js`, `/Users/shin-yeji/okrservice/widgets/client/messenger/widget/hrBridge.ts`
- [X] T047 [US4] T043~T045 PASS

---

## Phase 7: Polish & 게이트

- [X] T048 [P] 브리지 README 오류 문구 표에 `team member denied`·`ambiguous`·`ambiguous final` 추가, 판정 흐름 설명 → `extras/kiwibox-bridge/README.md`
- [X] T049 [P] kiwibox 팀 전달용 이슈 문서(엔드포인트별 우회 방법·권고, 외부 비공개) → `specs/025-team-leader-permission/kiwibox-authz-issue.md`
- [X] T050 전체 회귀: 양 저장소 jest(기준선 대비 새 실패 0), `npm run e2e:hr-skill -- --tier=full`, `npm run e2e:embed-hr-skill`, 라우팅 평가 전체 → 결과를 `specs/025-team-leader-permission/baseline.md`에 비교 기록
- [ ] T051 성능 측정(SC-006): 팀장 계정으로 본인 vs 조직원 같은 질의(연차·연장근무 연도) 응답 시간 비교. +2초 초과면 사용자에게 보고(캐시 도입은 spec 변경 사항)
- [ ] T052 수동 확인 quickstart §3 M0~M9(ntest, 팀장·팀원·본부장·겸직 조직장): SC-007 5240 홈 목록과 일치, SC-004 위젯 응답·네트워크·서버 로그에 내부 ID·사번 없음
- [X] T053 보안 리뷰 게이트(spec FR-017): security-reviewer 에이전트로 `AS/_shared/teamMember.js`·`staffParams.js`·`hrSession.js`·`hr-attendance/handler.js`·`server/utils/hrTargetGuard.js`·두 브리지 검토. CRITICAL·HIGH 0건까지 수정 반복
- [X] T054 code-reviewer 에이전트 리뷰 반영(CRITICAL·HIGH 필수, MEDIUM 가능하면)
- [X] T055 spec·contracts·research를 최종 구현과 맞춤(문구 최종본을 contracts/llm-guidance.md에 반영), 사용자에게 완료 보고(커밋은 요청 시에만)

---

## Dependencies & Execution Order

- **T001(T0) 게이트** → 확인 전 Phase 2 이후 진행 금지.
- Phase 1 → Phase 2(관문·마커) → **Phase 3(US2 거절)** → Phase 4(US1 허용, MVP) → Phase 5(US3) → Phase 6(US4) → Phase 7.
- US2를 US1보다 먼저: 브리지 판정이 "항상 거절"인 상태에서 허용 분기(T034·T035)를 나중에 연다.
- US3의 `hrTargetGuard`(T038~T041)는 Phase 2 이후 언제든 가능하지만, L1 문구 변경(T031·T032)으로 AI가 `target_name`을 쓰기 시작하기 **전에** 들어가는 것이 안전하다 → T031 착수 전에 T040·T041 완료를 권장.
- 브리지 A·B 작업 쌍(T017/T018, T034/T035, T046)은 같은 케이스 JSON으로 동시에 검증.

## Parallel Opportunities

- Phase 1: T003·T004 병렬.
- Phase 2: T005·T007·T009 테스트 병렬 작성.
- US2: T012·T013·T014 병렬. T017(teamplgpt)·T018(okrservice) 저장소가 달라 병렬.
- US1: T020·T021·T022·T023 병렬. T028·T029 병렬. T034·T035 병렬.
- US3: T038·T039 병렬.
- Polish: T048·T049 병렬.

## Implementation Strategy

1. T001 실측 확인(사용자 계정 필요) → 가정이 맞을 때만 진행.
2. Phase 2 + US2 → "누구도 조직원 조회를 통과하지 못하는" 안전한 상태 확보.
3. US3 가드 → US1 허용 경로 열기(MVP) → 통합·수동 확인.
4. US4 동명이인.
5. 회귀·성능·수동·보안 리뷰 게이트 통과 후 완료 보고.
