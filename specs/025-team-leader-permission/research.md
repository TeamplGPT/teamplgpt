# Research: 챗봇 팀장 권한 추가 (025)

조사일 2026-12-30. 근거는 코드 위치로 적는다(경로는 리포 루트 기준, `AS` = `server/storage/plugins/agent-skills`).

## R1. 팀원 표시(마커) 형식

- **Decision**: `$TEAM_MEMBER:<정규화된 이름>`. 이름은 앞뒤 공백 제거·연속 공백 1칸으로 정규화하고, 길이 1~30자, `$`·`:`·제어문자·줄바꿈이 없어야 한다. 위반이면 서버가 HR 호출 없이 거절한다.
- **Rationale**: 기존 `$SELF_STAFF_ID`와 같은 "사번 자리 표시" 방식이라 관문·브리지 구조를 그대로 확장한다(`AS/_shared/hrSession.js:16`, 브리지 A `:23`, B `:25`). 접두로 본인 마커와 확실히 구분된다.
- **Alternatives**: 별도 form 키(`targetName`)로 전달 — 브리지의 허용 키 규칙(`areParamKeysAllowed`)을 경로마다 늘려야 하고, 사번 칸이 본인 마커로 남아 "본인 조회로 새는" 실수 위험이 있어 기각.

## R2. 서버에서 마커를 넣는 지점

- **Decision**: 새 모듈 `AS/_shared/teamMember.js`가 `staffMarkerFor(targetName)`(이름 없으면 `$SELF_STAFF_ID`, 있으면 팀원 마커)를 제공한다. 사번 칸을 채우는 세 곳이 이 값을 쓰게 바꾼다:
  - `AS/hr-attendance/handler.js:258-263`(staffParam 키 채움), handler 시그니처 `:171`에 `target_name` 추가
  - `AS/_shared/workHours.js:114-118`(workHoursForm)
  - `AS/_shared/overtimeStatus.js:114-123, 194-198`(limitForm·personForm·range form)
- **Rationale**: 마커 하드코딩이 세 곳에 흩어져 있다(조사 결과). 한 함수로 모아야 일부 경로만 본인으로 새는 일이 없다.
- **헌장 IV(handler 무수정) 예외**: 이 변경은 LLM 행태 제어가 아니라 파라미터 계약(`target_name`)과 조회 대상 결정이다. LLM 행태는 plugin.json description(L1)으로 제어한다. plan Complexity Tracking에 기록.

## R3. 서버 사번 관문 확장

- **Decision**: `selfStaffProblem`(`AS/_shared/staffParams.js:55-60`)을 "허용 마커" 판정으로 바꾼다.
  - 한 요청의 사번 칸 값은 **모두 같은 하나의 마커**여야 한다(본인 마커 또는 팀원 마커). 섞이면 거절.
  - 팀원 마커는 **근태·휴가 경로 허용 목록**(아래 R5 표)에만 허용한다. 그 밖의 경로에 오면 거절.
  - `hrFetch` 서버 폴백(`hrSession.js:142-153`)은 팀원 마커가 있으면 kiwibox를 부르지 않고 `OTHER_EMPLOYEE_REFUSAL`을 돌려준다(spec FR-014). 지금 구조로는 치환 안 된 문자열이 kiwibox로 그대로 나가므로 반드시 막는다.
- **Rationale**: 관문은 위임·폴백 공통 진입점(`hrSession.js:90`)이라 한 곳에서 보증된다.

## R4. skill·조회 유형 단위 가드 (`target_name`이 엉뚱한 skill로 갈 때)

- **위험**: LLM이 "김철수 급여"에 `hr-salary`를 `target_name`과 함께 부르면, hr-salary handler는 그 인자를 무시하고 **본인 급여**를 돌려준다 → 그 사람 것처럼 답할 위험.
- **Decision**: HR tool 실행을 감싸는 공통 계층에 가드를 둔다 — `server/utils/hrTargetGuard.js`(신규). 인자에 `target_name`이 있고 (skill≠hr-attendance 또는 query_type이 8종이 아님 또는 이름 형식 위반)이면 handler를 부르지 않고 `OTHER_EMPLOYEE_REFUSAL`을 결과로 준다. 연결 지점: chat/query·embed·API는 `server/utils/chats/toolCalling/loop.js`(HR 실행 직전, `:419` 부근), @agent는 `server/utils/agents/imported.js` `wrapHrRuntime`(`hrSelfDataNotice.js:191-210`).
- **Rationale**: 플러그인 폴더는 운영에서 리포 밖일 수 있어(`hrSelfDataNotice.js` 주석) skill 공통 판단은 서버 utils에 두는 기존 방식을 따른다. hr-attendance handler 안에서도 같은 검사를 한 번 더 한다(이중).
- **Alternatives**: 모든 HR skill plugin.json에 `target_name`을 거절용으로 추가 — 7개 skill description 변경·회귀 범위가 커서 기각.

## R5. 근태·휴가 경로 허용 목록 (팀원 마커 허용 범위)

> **2026-12-30 개정(spec D3)**: 아래 표는 최초 8종 기준이다. 5240 팀장 화면 항목으로 좁혀 현재 허용 경로는 `/TAADclzVcatnList.do`(`getTAADclzVcatnList1`, 휴가 잔여)와 `/getMBLDclzWorkOtSchdul.do`(연장근무 한도) 둘뿐이고, 연장근무는 일자별 내역 경로를 부르지 않는다(`limitOnly`). R4 가드의 허용 query_type도 3종(`annual_leave_balance`·`overtime`·`overtime_limit`)이다.

| query_type | 경로 / cmd | 사번 키 |
|---|---|---|
| annual_leave_balance | `/TAADclzVcatnList.do` / `getTAADclzVcatnList1` | staffId, cmmSearchStaffId |
| leave_requests | `/TAADclzVcatnList.do` / `getTAADclzVcatnList2` | staffId, cmmSearchStaffId |
| timesheet, work_status | `/TAAWrkTimeStatusMgr.do` / `getTAAWrkTimeStatusMgrList` | cmmSearchStaffId |
| work_status(월 근무시간 동반), work_hours | `/Home.do` / `getHomeWorkStatusBarWidgetMap` | cmmSearchStaffId |
| work_calendar | `/TAADclzWorkSearchCldr.do` / `getTAADclzWorkSearchCldr` | searchId, cmmSearchStaffId |
| overtime, overtime_limit | `/getMBLDclzWorkOtSchdul.do`, `/getMBLDclzWorkOtSchdulPerson.do` | cmmSearchStaffId |

- 구 연장근무 `/TAADclzWorkOtSchdul.do`는 제거 예정 경로라 허용 목록에 넣지 않는다.
- 같은 목록을 서버 관문·브리지 A·브리지 B가 각자 가진다(기존 3곳 동기화 관례, `staffParams.js:9-11`). 계약 정본: [contracts/team-member-marker.md](contracts/team-member-marker.md).

## R6-2026-12-30. 판정 근거 교체 — 5240 팀장 기준 (R6·R7 대체)

- **Decision**: 사용자 결정("5240이 정하는 대로 무조건 따라")에 따라 판정 근거를 5240 홈의 팀장 조회 두 개로 바꾼다. [contracts/bridge-team-decision.md](contracts/bridge-team-decision.md)가 정본이며 아래 R6·R7의 "나 확인 + 조직 구성원 목록" 방식은 **폐기**한다.
  1. `POST /Home.do?cmd=getHomeManagerChkMap` 본문 없음 → `map.managerYn === "Y"`
  2. `POST /Home.do?cmd=getHomeManagerOrgMemberList` 본문 없음 → `DATA[]`의 `staffId`·`staffNm`·`posNm`·`orgNm`
- **근거(코드)**:
  - 컨트롤러가 `requestObjectMap.put("ssnStaffId", session…)` 등으로 요청 값 **뒤에** 세션 값을 넣는다(`kiwibox/.../SYS/CMM/home/HomeController.java:262-269, 623-627`) → 요청 조작으로 판정 주체가 바뀌지 않는다.
  - 팀장 여부: `ORGF_PRIOR_ORG(ssnServareaId, ssnStaffId, 오늘, '0YN', 'ADMIN')='Y'`(`Home_SQL.xml` getHomeManagerChkMap).
  - 조직원 범위: `ORGF_CHIEF(조직, …) = ssnStaffId`인 모든 조직(원소속·겸직 조직장)과 `ORGF_LINE`으로 찾은 **모든 하위 조직**의 `APMT_HST_DAY` 원소속 재직자(`OFFICE_STAT_CD<>'90'`), 회사는 세션 `ssnCorpId`. `searchOrgCd`는 결과에서 그 조직의 조직장 한 명을 빼는 데만 쓰여 범위를 넓히지 못한다.
  - 5240 화면 호출: `home.jsp:61`(managerYn, 본문 없음), `home.jsp:300-309`(조직원 목록, 본문 없음, `staffId`·`staffNm`·`posNm` 사용 → 응답 키는 camelCase).
- **이전 방식 대비**: 세션 기준 나 확인(인사카드 조회)·조직장 행 비교·겸직 판별이 필요 없다. 브리지 내부 호출 수는 2회로 같다.
- **확인 필요(T0)**: 본문 없이 호출할 때 `searchOrgCd`가 비어 `ORGF_CHIEF(…, NULL, …)` 결과로 행이 사라지지 않는지(5240 화면이 같은 방식으로 동작하므로 정상일 것으로 본다). 응답 키 형태.

## R6. 브리지 판정 흐름과 삽입 위치 (폐기 — R6-2026-12-30 참조, 삽입 위치·문법 내용만 유효)

- **Decision**: 두 브리지 모두 기존 검사(경로·cmd·값·키·queryId)를 그대로 통과한 뒤, 사번 칸 값이 팀원 마커이면 fetch 전에 **판정 단계(Promise)**를 끼운다(A `_onMessage` 340 루프 직전, B 리스너 377 직전). 판정은 [contracts/bridge-team-decision.md](contracts/bridge-team-decision.md) 순서:
  1. 나 확인 — 브리지 내부 fetch `/getMBLPrtEmpCard.do`, **본문 없음**(searchStaffId·cnfgVal03 미전송). 응답 1행에서 내 내부 ID·조직코드.
  2. 구성원 목록 — `/getMBLHrBassiemMemberList.do`, `searchOrgCd=<1의 조직코드>`, `searchTypeVal=N`, `searchSymd=<오늘 YYYY-MM-DD>`.
  3. 조직장(SEQ_NO=1) 행이 정확히 1개이고 그 ID가 1의 나와 같아야 팀장.
  4. 이름 일치(정규화 후 완전 일치): 1명이면 그 ID로 치환, 0명이면 거부, 2명 이상이면 동명이인 응답. 이름이 나 자신이면 내 ID로 치환(spec 엣지 케이스: 본인 조회 처리).
- 내부 판정 fetch는 바깥 요청 검사(REQUIRED_STAFF_PARAMS 등)를 거치지 않는 브리지 내부 호출이다. 바깥에서 오는 `/getMBLPrtEmpCard.do` 요청 규칙은 그대로 둔다.
- **사칭 방지**: 판정에 `config.staffId`(A)·`#searchUserId`(B)를 쓰지 않는다. 판정 결과를 저장하지 않는다(요청마다).
- **문법**: A는 ES5 IIFE(`var`·`.then`, async 없음) 유지, B도 Promise 체인으로 같은 모양(tsconfig target es5).

## R7. kiwibox 응답 키 대소문자

- **사실**: 판정에 쓰는 SQL은 `resultType="egovMap"`이다. eGov `EgovMap`은 컬럼명을 camelCase로 바꾸는 것이 일반적이지만(mock `mock-hr-api.js:193-211`도 `staffId`·`orgCd`), 기존 handler 컬럼 맵은 대문자(`NAME`, `STAFF_NM`)를 쓴다.
- **Decision**: 브리지는 키를 **대소문자·카멜/스네이크 무관**하게 읽는다(`staffId|STAFF_ID`, `orgCd|ORG_CD`, `seqNo|SEQ_NO`, `staffNm|STAFF_NM`, `orgNm|ORG_NM`, `posNm|POS_NM`). 실제 형태는 T0(아래 R13) 실호출로 확정하고 테스트 픽스처를 실측 형태로 맞춘다.

## R8. 거절·동명이인 응답 계약 (브리지 → 서버)

- **Decision**: 기존 회신 형식 `{ok:false, status:0, body:'bridge: <사유>'}`(A `_reply` 251-263, B 303-309)를 따른다.
  - `bridge: team member denied` — 팀장 아님·목록에 없음·판정 조회 실패·키 누락 등 **모든 거부를 한 사유로**(FR-010: 팀장 여부 비노출).
  - `bridge: team member ambiguous ` + JSON 배열 `[{"posNm":"…"}]` — 동명이인(팀장 확인 후에만 도달). 직위만, 내부 ID·사번·소속 없음(직속 팀이라 소속은 모두 같다).
  - `bridge: team member ambiguous final` — 직위까지 지정했는데도 여러 명.
  - `hrFetch` 위임 분기(`hrSession.js:114-119`)가 이 body들을 알아보고 `OTHER_EMPLOYEE_REFUSAL`, 직위 되묻기 안내, 조회 불가 안내로 바꾼다([contracts/bridge-team-decision.md §3](contracts/bridge-team-decision.md)).
  - **동명이인 구분(사용자 결정 2026-12-30)**: 새 선택 인자 `target_position`을 두고 마커를 `$TEAM_MEMBER:<이름>|<직위>`로 확장한다. 브리지는 이름과 직위(`POS_NM`)가 모두 맞는 한 명만 인정한다. 직책(RES_NM, 예: 팀장)은 구분에 쓰지 않는다. 대안 "동명이인은 조회 불가로 끝냄"은 사용자 요청으로 기각.
- 오류 문구 표(`extras/kiwibox-bridge/README.md:56-68`)에 두 사유를 추가한다.

## R8-2026-12-30. 동명이인 구분에 소속 추가

- 5240 팀장 조직원 목록에는 하위 조직이 포함되어 다른 팀에 같은 이름·직위가 있을 수 있다. 마커를 `$TEAM_MEMBER:<이름>|<직위>|<소속>`(빈 칸 허용)으로, LLM 인자에 `target_org`를 추가한다. ambiguous 회신은 `[{posNm, orgNm}]`(직위·소속만). 정본: [contracts/team-member-marker.md](contracts/team-member-marker.md), [contracts/bridge-team-decision.md](contracts/bridge-team-decision.md).

## R9. 결과 첫 줄 "누구의 정보인지"

> 2026-12-30 개정: 첫 줄은 `> 조회 대상: <이름>`에 AI가 넘긴 직위·소속이 있으면 덧붙인다. 하위 조직 포함으로 "(팀원)" 표기는 쓰지 않는다. 브리지가 확인한 직위·소속을 서버로 돌려주는 방식은 회신 정규화(`{ok,status,body}`) 때문에 v1에서 하지 않는다.

- **사실**: 서버는 대상의 소속을 모른다(소속은 브리지만 안다). 결과 회신은 `{ok,status,body}`로 정규화되어(okrservice `clientTools.ts:60-91`) 추가 필드가 서버까지 오지 않는다.
- **Decision**: handler가 결과 제목 줄 바로 다음(`afterTitle`, `handler.js:463-469`; 연장근무·근무시간도 같은 방식)에 `> 조회 대상: <이름> (팀원)`을 넣는다. 직속 조직만 허용하므로 소속은 항상 팀장 본인 팀과 같다 → 이름만으로 구분된다. 빈 결과·오류(`> ⚠️` 시작)에는 넣지 않는다(`loop.js:446-447` 가드 판정 보호).
- spec D14의 "이름·소속"을 "이름 + (팀원)"으로 좁힌다 — 사용자 확인 필요 항목.

## R10. 다른 직원 거절 층 조정 (spec D10)

바뀌는 문구(정본: [contracts/llm-guidance.md](contracts/llm-guidance.md)):

| 층 | 위치 | 변경 |
|---|---|---|
| 시스템 지시 1항 | `server/utils/hrSkillGuard.js:49` | "별도 표시가 없는 한 본인 기준" 유지 + "hr-attendance의 target_name 예외" 한 문장 |
| 시스템 지시 10항·[ORDER] | `hrSkillGuard.js:58, 62` | 다른 직원의 **근태·휴가**(8종) 질문은 tool 없이 거절하지 말고 hr-attendance에 `target_name`으로 호출. 그 밖은 지금처럼 거절. "팀 휴가자"(팀 전체 일괄)는 여전히 거절 |
| 거절 tool 설명 | `server/utils/hrSelfDataNotice.js:50-54` | 다른 직원의 근태·휴가 질문은 이 tool이 아니라 hr-attendance(target_name)로 |
| 결과 안내 | `hrSelfDataNotice.js:20-31` | `target_name` 조회 결과에는 `SELF_DATA_NOTICE` 대신 `TEAM_DATA_NOTICE`(이 결과는 지정한 팀원의 것, 다른 사람 질문엔 쓰지 말 것, 내부 식별자 금지) |
| skill 설명 | `AS/hr-attendance/plugin.json` description·params | "다른 직원의 근태는 제공하지 않습니다" → "팀장은 직속 팀원의 근태·휴가를 target_name으로 조회할 수 있습니다(권한은 시스템이 확인)". `target_name` 파라미터 추가 |
| handler L2 | `AS/_shared/otherEmployee.js` | `vacation_calendar` 차단 유지(팀 일괄) |

- **사실**: 거절은 지금 LLM 판단에만 의존하며 이름 검출 코드가 없다(조사 결과). 따라서 이 변경은 LLM 행태 변경 → 헌장 III에 따라 E2E 시나리오 먼저.
- **문구 일치 테스트**(수정 대상): `server/__tests__/storage/plugins/agent-skills/other-employee-block.test.js:46-55`, `server/__tests__/utils/hrSelfDataNotice.test.js`, `server/utils/chats/toolCalling/__tests__/loop.test.js`, `server/__tests__/agents/imported.hrNotice.test.js`, `server/__tests__/utils/hrTableBlocks.test.js`, `server/evals/hr-routing/run.js`, `server/scripts/e2e-embed-hr-skill/scenarios.json`. 거절 문구 자체(`OTHER_EMPLOYEE_REFUSAL`)는 바꾸지 않는다.

## R11. 3-Mode 영향

| 모드 | HR 호출 | 팀원 조회 결과 |
|---|---|---|
| embed 위젯(`client_tool_execution=true`) | 브리지 위임 | **정상 동작(팀장만)** |
| embed(브리지 없음)·chat/query·API | `toolCallingLoop` → 서버 폴백 | 거절(R3) |
| @agent | aibitat → 서버 폴백, 거절 tool 없음 | 거절(R3) |
| react | HR tool 없음(`react/index.js:44-46`) | 해당 없음 |

L1 문구 변경은 모든 모드에 적용되므로 @agent E2E와 embed E2E 둘 다 돌린다.

## R12. 성능

- 팀원 조회 1건당 브리지 내부 호출 2회가 추가된다. 근태 조회 대부분은 kiwibox 호출 1~3회라 +2~6회.
- 연장근무 연도 질의는 월별 루프(`overtimeStatus.js:275-285`)라 호출 수가 많다(최대 수십 회) → 팀원 대상일 때 판정도 그만큼 반복.
- **Decision**: v1은 요청마다 판정(spec FR-003)을 지키고, quickstart에서 시간을 잰다. SC-006(+2초)을 넘으면 그때 "같은 tool 실행 안에서만 판정 공유"(서버가 실행 단위 토큰을 마커에 실어 보내고 브리지가 그 토큰 범위에서만 재사용)를 별도 결정으로 올린다. 지금은 넣지 않는다(재사용은 spec 변경 사항).

## R13. kiwibox 실호출 확인 (T0, 구현 전 선행)

**2026-12-30 개정 — 5240 팀장 기준 확인 항목(이것이 유효)**: 팀장 계정·팀원 계정(가능하면 본부장·겸직 조직장 계정도)으로 5240 홈에서
1. `Home.do?cmd=getHomeManagerChkMap`(본문 없음) → 팀장 `managerYn=Y`, 팀원 `N`.
2. `Home.do?cmd=getHomeManagerOrgMemberList`(본문 없음) → 팀장 계정에서 5240 홈 "내 기록 보기" 드롭다운의 조직원과 같은 목록이 오는지(SC-007), 응답 키 형태, 팀원 계정에서는 0행인지.
3. 두 조회가 브리지와 같은 same-origin·Referer 조건에서 성공하는가.
확인 실패 시 구현을 멈추고 사용자에게 보고한다. 아래 1~5(이전 방식)는 참고용.

**T001 결과(2026-12-30, ntest, 팀원 계정, 사용자 실행)**:
- `getHomeManagerChkMap` → HTTP 200, 최상위 키 `map`, `map` 키 `managerYn`, 값 `N`.
- `getHomeManagerOrgMemberList` → HTTP 200, 최상위 키 `Message`·`DATA`, `DATA` 0행.
- 거절 쪽(팀장 아님 → N·0행)과 응답 래퍼는 설계와 일치. **팀장 계정은 없어 허용 쪽(Y·행 키 형태)은 미확인** — 사용자 결정(2026-12-30): 구현은 진행하고 팀장 계정 확인을 **출시(기능 활성화) 전 필수 게이트**로 둔다(tasks T052). 미확인 형태가 달라도 판정은 거절로 떨어진다(fail-closed).
- 비교 화면 정정: 5240 홈 "내 기록 보기" 드롭다운은 현재 팀장에게도 숨김(`home.jsp:77`, `getOrgMemberList()` 호출 주석 `:87`). 팀장에게 보이는 조직 화면은 연차·연장근무 카드 `⋯` → "조직정보 상세보기" 팝업(`getHomeAnleavDataMapDetail` 등, 조직장 조직+하위 조직 범위). SC-007 비교는 이 팝업 인원으로 한다.

이전 방식 확인 항목(폐기): 정적 분석만으로 정한 가정 3가지를 테스트 서버(ntest)에서 확인한다. 팀장 계정·팀원 계정 세션이 필요하다(사용자 제공).
1. 본문 없는 `/getMBLPrtEmpCard.do`가 세션 본인 1행을 돌려주는가, 키 이름(대소문자)은 무엇인가.
2. `/getMBLHrBassiemMemberList.do`가 조직장 행에 `SEQ_NO=1`과 내부 ID를 주는가. 조직장이 자기 조직 목록에 포함되는가(화상조직·상위 조직 소속 조직장 예외 SQL 있음).
3. 위 두 조회가 브리지와 같은 same-origin·Referer 조건에서 성공하는가.
4. **겸직 판별**: 구성원 목록 SQL은 겸직 발령자(`APOIN_TYPE=2`)도 포함한다(`MBLHrBassiemList_SQL.xml` getMBLHrBassiemMemberList의 `case when M.APOIN_TYPE = '2'`). 응답에 겸직 여부를 가릴 키가 있는지 확인한다. 없으면 겸직자를 가려낼 수 없으므로 판정 근거를 다시 정한다(예: 대상 후보마다 세션 기준이 아닌 원소속 확인 수단 검토). 가려낼 수 없으면 **기능을 열지 않는다**(보안 최우선 원칙).
5. 직무대행 조직장이 `SEQ_NO=1`로 표시되는지 확인한다. 대행자가 조직장으로 나오면 spec D5(대행 미지원)와 어긋나므로 사용자에게 보고한다.
- 확인 실패 시: 판정 근거를 다시 정하고 사용자에게 보고한다(설계 재검토). 확인 결과는 `research.md` R13에 추가 기록.

## R14. 테스트 전략

| 층 | 무엇을 | 어디서 |
|---|---|---|
| L3 E2E(LLM 행태) | 다른 직원 근태·휴가 질문에 hr-attendance를 부르는지(서버 폴백이라 결과는 거절), 근태 외 다른 직원 질문은 tool 없이 거절, 본인 질문 회귀 없음 | `server/scripts/e2e-hr-skill/scenarios.json`(@agent), `server/scripts/e2e-embed-hr-skill/scenarios.json`(embed) |
| L2 서버 | 마커 주입(8종 전부), 관문(혼합·경로 밖 거절), 폴백 거절, target 가드(R4), 첫 줄, TEAM_DATA_NOTICE | jest — `hrHandlerHarness`(가짜 transport가 form 기록), `self-staff-guard.test.js` 확장, 신규 `hrTargetGuard.test.js` |
| L2 브리지 | 판정 케이스 표(팀장 허용·팀원 거부·DOM/config 사칭·조직코드 주입·동명이인·없는 이름·조직장 공석·판정 조회 실패·키 대소문자) | A: `server/__tests__/extras/kiwibox-bridge.test.js`(vm 로드), B: okrservice `hrBridge.test.ts` — **같은 케이스 표 JSON**을 양쪽에 두고(`extras/kiwibox-bridge/team-decision-cases.json` 정본, okrservice에 사본) 동기화 테스트가 사본 일치를 검사 |
| L2 통합 | handler → (실제) 브리지 A 판정 → 가짜 kiwibox 응답 | 신규 jest: 하네스의 transport가 브리지 A를 vm으로 불러 `_onMessage`에 연결 |

- E2E 러너가 브리지를 흉내 내지 않으므로(조사 결과) 팀장 성공 경로의 LLM 포함 E2E는 v1 범위 밖. 대신 위 L2 통합 + quickstart 수동 확인(ntest, 팀장·팀원 계정).
- 기존 E2E 기대값 변경: `K69`("@agent 김기현 연차 알려줘", 지금 `tool_call:false`)는 `tool_call:true` + 거절 답(폴백) + `mock_url_pattern:null`로 바뀐다. 같은 패턴의 K73·K74도 재검토.
- mock(`mock-hr-api.js`) 구성원 목록에 `STAFF_ID`·`SEQ_NO`가 없어 E2E에는 영향 없으나, T0 결과 형태로 픽스처를 맞춘다.

## R15. kiwibox 이슈 문서 (FR-015)

- `specs/025-team-leader-permission/kiwibox-authz-issue.md`에 엔드포인트별 우회 방법(클라이언트 값으로 권한 함수 해제·권한 함수 부재)과 권고(사번 파라미터를 서버 세션 기준으로 강제, AUTF_SRCH_STAFF_YN 무조건 적용)를 정리한다. 내부 설계 정보라 위젯·외부로 노출하지 않는다.

## R16. 구현 중 확인·결정 (2026-12-30)

- **L1 최종형**: 시스템 지시는 10항만 바꾼다(예외 + 거절 예시 교체). 10·11항 분리·1항/[ORDER] 예외는 라우팅 회귀로 되돌렸다. 운영 위젯의 주 제어점은 거절 tool 설명이다. 상세·측정치: [contracts/llm-guidance.md](contracts/llm-guidance.md).
- **보안 리뷰(security-reviewer) 결과 — CRITICAL·HIGH 0**:
  - M-1 조직원 응답 원문에 내부 ID·사번 칸이 실려 서버까지 감 → 브리지 A·B가 회신 전 재귀 제거, 서버 `hrFetch`도 한 번 더 제거(`scrubIdKeys`). **반영**.
  - L-1 `hrTargetGuard`가 정확한 키·소문자 이름에만 걸림 → tool 이름 소문자 비교, 사람을 가리키는 다른 인자 이름(target·employee·staff·emp·member·person·name·사번·이름·직원·성명)에 값이 오면 거절. **반영**.
  - L-2 응답이 정말 그 사람 것인지 미확인 → 브리지가 응답 행의 `staffId`가 판정 ID와 다르면 거절(ID 제거 전). **반영**.
  - L-3 브리지 A가 `event.source` 미검증 → 추가(B와 같게). **반영**.
  - L-4 조회 항목이 5240 팀장 화면보다 넓음(휴가 사유 등) — **사용자 확인 필요(열린 결정)**.
  - L-5(기존) 본인 조회는 페이지 값(DOM·config)을 신뢰 / L-6 조직원 데이터가 embed 대화 기록에 남음 — 범위 밖, 기록만.
- **위젯 E2E 버그 2건(수정)**: ① 근무시간 모듈이 조회 실패를 "—" 표로 그려 거절 뒤에 표·조회 대상 줄이 붙음 → `hrFetch`가 요청 전용 맥락에 `teamBlocked`를 남기고 handler가 그 문구만 반환. ② 본인+타인 섞인 답에서 조직원 조회가 거절 결과일 때 표가 붙음 → loop가 조직원 조회 거절 결과도 `refused`로 봄.
- **E2E 인프라**: Node 18이 `localhost`를 ::1로 풀어 mock(:8000, IPv4)·서버 폴백이 실패 → 서버(`yarn dev:all`)와 러너 모두 `NODE_OPTIONS=--dns-result-order=ipv4first`. 개발 서버는 `server/` 전체를 감시해 E2E 중 `server/` 아래 파일(테스트·평가 리포트 포함)을 바꾸면 재시작돼 결과가 무효가 된다. 위젯 러너는 `tool_call`(=HR 요청 여부) 의미를 유지하고, 실제 호출 tool을 보는 `invoked_tool_pattern`을 새로 뒀다.
