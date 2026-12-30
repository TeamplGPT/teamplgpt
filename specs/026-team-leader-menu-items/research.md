# Research: 챗봇 팀장 조회 항목 확장 — 5240 근태 메뉴 권한 기준

모든 근거는 kiwibox(5240) 정적 분석(읽기 전용, 2026-12-30)과 TeamplGPT 025 구현이다. 실측이 필요한 항목은 "실측 필요"로 표시한다.

## R1. 메뉴 보유 판정 — "내 메뉴 목록"

- **Decision**: 브리지가 `POST /getSubLowMenuList.do`를 `menuKind=menu01`과 `menuKind=menu02`로 각각 한 번씩 부르고 결과를 합친다. 행마다 `GRP_CD`·`MENU_CD`·`PROG_CD`가 있다. **`GRP_CD`가 부서장 그룹인 행**만 쓴다.
- **Rationale**: `LoginController.java:3415-3433`가 `ssnStaffId`·`ssnServareaId`를 세션 값으로 덮어쓰고, SQL(`Main_SQL.xml:34-429`)은 `AUTT_AGRP_USER.STAFF_ID = 세션 ssnStaffId`인 그룹의 메뉴만 돌려준다. 사용자가 바꿀 수 있는 값은 `menuKind`(menu01=직원용 그룹 / menu02=업무담당자용 그룹, 그 밖의 값은 0건)뿐이라 메뉴를 늘릴 수 없다. `ssnGrpCd`(`/ChangeSession.do`로 조작 가능)는 이 SQL에서 쓰지 않는다. 부서장 그룹이 menu01·menu02 중 어디에 속하는지는 사이트 설정(`AUTF_USER … '47G'`)에 달려 있어 둘 다 부른다.
- **주의**: 모바일 메뉴(`PC_MOB_TYPE='M'`)·탭 메뉴(`TYPE='T'`)는 빠진다 → 탭 항목(사용내역)은 상위 메뉴(휴가현황)로 판정(spec D5). `LoginController`는 Interceptor pass 대상이라 세션이 없으면 빈 목록(→ 거절).
- **Alternatives**: `ssnGrpCd` 세션 값 — 조작 가능해서 기각. 메뉴 화면 진입 성공 여부 — 서버가 메뉴 보유를 검사하지 않아 근거가 안 됨.

## R2. 부서장 그룹 식별

- **Decision**: 브리지 상수 `MANAGER_GROUP_CODES = ["89"]`(이 사이트 `부서장 Head Service`). 모바일 부서장 그룹(`810`)은 근태 메뉴가 없어 넣어도 의미가 없으므로 넣지 않는다.
- **Rationale**: 권한 카탈로그(`spec-db/permission-catalog/permission_catalog.json`, 2026-07-22 추출). 다른 사이트 배포 시 그룹 코드가 다를 수 있어 상수 1곳 + README에 명시.
- **실측 필요**: 운영에서 그룹 코드가 89인지(T0).

## R3. 항목 ↔ 경로 ↔ 메뉴 (판정 단위는 "경로+cmd+항목")

같은 경로를 여러 항목이 쓴다(출퇴근·근무현황). 사용자 지시("옵션별로 권한 체크")에 따라 **서버가 마커에 항목(query_type)을 넣고**, 브리지는 (경로, cmd, 항목)마다 필요한 메뉴를 본다. 마커는 서버가 만들고 AI·사용자가 바꿀 수 없는 값이라 이름 칸과 같은 수준으로 신뢰한다(devtools로 브리지 요청을 직접 꾸미는 것은 kiwibox 직접 호출과 같아 025 D1 범위 밖). 경로가 돌려주는 데이터 중 서버는 허용된 항목만 답에 넣는다. 아래 표는 경로 기준 요약이고 정본은 [contracts/bridge-menu-decision.md](contracts/bridge-menu-decision.md) §1(항목별).

| 경로 / cmd | 쓰는 query_type | 홈 항목? | 허용 메뉴(PROG_CD, 하나라도) |
|---|---|---|---|
| `/TAADclzVcatnList.do` `getTAADclzVcatnList1` | annual_leave_balance | 예 | `TAA-0490` 휴가현황 |
| `/TAADclzVcatnList.do` `getTAADclzVcatnList2` | leave_requests | 아니오 | `TAA-0490` 휴가현황(탭 사용내역) |
| `/TAAWrkTimeStatusMgr.do` `getTAAWrkTimeStatusMgrList` | timesheet, work_status | 아니오 | `TAA-1410` 근태현황, `TAA-0090` 근태내역조회, `TAA-0340` 출근현황 |
| `/Home.do` `getHomeWorkStatusBarWidgetMap` | work_hours(work_status 동반) | 아니오 | `TAA-0810`·`TAA-0820` 월별근무시간현황 |
| `/TAADclzWorkSearchCldr.do` `getTAADclzWorkSearchCldr` | work_calendar | 아니오 | `TAA-0730` 근무일정조회 |
| `/getMBLDclzWorkOtSchdul.do` | overtime, overtime_limit(한도·사용·잔여) | 예 | `TAA-0770` 월간연장근무현황 |
| `/getMBLDclzWorkOtSchdulPerson.do` | overtime 일자별 | 아니오 | `TAA-0770` 월간연장근무현황 |

- `getTAAWrkTimeStatusMgrList`는 출퇴근 시각·지각·결근을 함께 돌려준다. 항목별 메뉴: timesheet(출퇴근) = 출근현황·근태현황·근태내역조회(세 화면 모두 출퇴근 시각 표시), work_status(지각·결근·출장) = 근태현황·근태내역조회(출근현황은 상태 미표시). 서버는 timesheet면 시각만, work_status면 상태만 답에 쓴다(기존 handler 형식 그대로).
- work_status는 `/Home.do` 월 근무시간을 함께 부른다 — 이 동반 호출은 월별근무시간현황 메뉴로 판정하고, 없으면 `item denied`로 근무시간 부분만 생략한다.
- `/Home.do`는 판정용 cmd도 같은 경로라 cmd까지 봐야 한다(025와 같음).
- **실측 필요**: 각 메뉴 화면이 실제로 위 데이터를 보여 주는지(D11 실측에 포함).

## R4. 메뉴 범위 조회 — "이 메뉴에서 볼 수 있는 직원 목록"

- **Decision**: `POST /TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList`, 본문 `searchYm=<YYYY-MM>&ActiveMenuCd=<보유 확인된 MENU_CD>`(그 밖의 값 없음). 응답 `DATA[]`에서 `STAFF_ID`별로 묶어 `STAFF_NM`·`POS_NM`·`ORG_NM`을 얻는다.
- **Rationale**: 컨트롤러(`TAADclzWorkSchdulDayController.java:46-55`)가 `sessionParamPutter`로 `ssn*`·`activeMenuCd`(소문자)를 세션 값으로 덮어쓰지만 **`ActiveMenuCd`(대문자 A)는 덮어쓰지 않는다**. SQL(`TAADclzWorkSchdulDay_SQL.xml:155·185` 외 4곳)은 `AUTF_SRCH_STAFF_YN(대상, 'Y', 기준일, #{ActiveMenuCd}, null, 세션 ssnStaffId)='Y'`로 거른다. 그래서 사용자 세션의 "현재 메뉴"를 바꾸지 않고, **넘긴 메뉴 코드의 5240 권한 규칙 그대로** 볼 수 있는 직원이 나온다. `cmmSearchStaffId`·`cmmSearchOrgCd`를 비우면 범위 전체다(값을 넣으면 좁히기만 함 — 넣지 않는다).
- **한계와 보완(plan P2-A)**: 결과 행은 그 달 근무 기록에서 나온다. 그 달 기록이 없는 직원(장기 휴직 등)은 목록에 없다. 5240 화면은 직원 검색 팝업(`Employ_SQL.xml:160` — 세션 `activeMenuCd` 사용이라 챗봇이 못 씀)으로 기록과 무관하게 고를 수 있다. 메뉴 코드를 요청 값으로 받는 다른 조회는 근무 기록 기반(월별근무시간 일·주·퇴직)·휴가 신청 기반(`Popup_SQL.xml` getCalendarPopupList)뿐이다. 그래서: 이번 달 → 지난달 → (그 메뉴를 보유했고 조직장이면) **홈 팀장 목록**에서 찾는다. 홈 목록은 5240이 그 팀장에게 보여 주는 재직자라 범위가 넓어지지 않는다는 가정("부서장 메뉴 범위 ⊇ 홈 목록")은 D11 실측에서 확인. 조직장이 아닌 부서장 그룹원은 홈 목록이 없어 기록 없는 직원은 거절(좁은 쪽, spec D9).
- **보안 조건**: `ActiveMenuCd`에는 R1에서 보유가 확인된 부서장 그룹 메뉴의 `MENU_CD`만 넣는다(spec D10). 확인 없이 부르면 팀원이 부서장 메뉴 코드로 범위를 얻는다.
- **실측 필요**: 이 조회의 직원 목록이 각 근태 메뉴 화면 직원 목록과 같은지(D11).
- **Alternatives**: 세션 "현재 메뉴" 변경(`/setLocationProgCdforLog.do`) — 사용자 탭과 경쟁(spec 1-가 기각). 근태현황 목록 조회 — 세션 `activeMenuCd`를 씀. 출근현황 목록 — 같은 문제.

## R5. 메뉴 코드 선택

- 같은 PROG_CD 메뉴가 부서장 그룹에 둘 이상이면(예: 근무일정조회 100-0172·100-0174) 아무거나 하나. 모두 부서장 그룹 메뉴이므로 범위 규칙이 같다.
- 한 경로에 허용 메뉴가 여럿이면(R3 근태현황 경로) **보유한 메뉴 각각으로 범위를 조회하지 않고 첫 번째 하나만** 쓴다. 부서장 근태 메뉴는 모두 "조직권한체크"라 범위가 같다(카탈로그). 다르면 D11 실측에서 드러난다.

## R6. 판정 흐름 (브리지)

```
요청(경로, cmd, form, 사번 칸 = $TEAM_MEMBER:이름|직위|소속)
 0. 경로+cmd → 항목(R3). 표에 없으면 denied (판정 호출 0)
 1. 후보 = ∅
 2. 항목이 홈 항목이면: 팀장 여부 → Y면 홈 팀장 목록에서 이름·직위·소속 일치 행을 후보에 추가 (025 그대로)
 3. 항목에 허용 메뉴가 있으면: 내 메뉴 목록(menu01+menu02) → 부서장 그룹 행 중 PROG_CD 일치 MENU_CD
      있으면: 범위 조회(이번 달, 없으면 지난달) → 일치 행을 후보에 추가
 4. 후보를 STAFF_ID로 중복 제거
      0명 → denied / 1명 → 실행 / 여러 명(직위·소속 미지정) → ambiguous(직위·소속만) / 지정했는데 여러 명 → ambiguous final
 5. 실행: 사번 칸을 그 STAFF_ID로 바꿔 원래 요청 → 응답 ID 일치 검사·ID 칸 제거(025)
```
- 홈 항목은 2·3의 **합집합**(spec D3 — 홈이나 메뉴 어디서든 보이면). 메뉴 항목은 3만.
- 판정 조회는 요청마다 새로(캐시 금지). 판정 요청에 사용자 값 없음(범위 조회의 `ActiveMenuCd`·`searchYm`은 브리지가 만든 값).
- 2에서 팀장 아님·목록 0건이어도 3으로 계속(조직장 아닌 부서장 그룹원 — spec Q5).

## R7. 연장근무 일자별 내역 (spec D8)

- 서버 handler는 팀원 overtime을 025처럼 `limitOnly`로 고정하지 않고 일자별 경로도 요청한다.
- 브리지는 일자별 경로(`/getMBLDclzWorkOtSchdulPerson.do`)를 R6로 판정한다. 허용 메뉴를 하나도 보유하지 않으면 대상 이름을 보기 전에 **`bridge: team member item denied`**(새 본문)로 회신한다 — 메뉴 보유만으로 정해져 누구를 묻든 같아 대상 존재를 드러내지 않는다. 메뉴는 있는데 대상이 범위 밖이면 `denied`. 이 규칙은 home=false인 모든 경로에 같다([contracts/bridge-menu-decision.md](contracts/bridge-menu-decision.md) §4).
- 서버 `hrFetch`는 이 본문을 "이 경로만 거절"로 받고, `overtimeStatus`는 일자별을 건너뛰고 한도·사용·잔여만 낸다(025 `limitOnly` 경로 재사용). 그 밖의 경로에서 `item denied`가 오면 기존 거절과 같게 처리한다(사용자 문구 동일 — FR-009).
- **Alternatives**: 서버가 메뉴를 미리 묻기 — 서버는 세션이 없어 불가.

## R8. 감사 기록 (spec FR-018)

- **Decision**: 서버에서 조직원 조회 tool 결과가 나올 때마다 `EventLogs.logEvent("hr_team_member_lookup", {...}, userId)`(기존 모델 `server/models/eventLogs.js`). metadata: `requester`(embed 세션 식별자 또는 사용자 ID), `targetName`, `targetPosition`, `targetOrg`, `queryType`, `outcome`(`allowed`|`denied`|`ambiguous`|`ambiguous_final`|`error`), `mode`(embed/chat/agent). 데이터 내용·내부 ID 없음.
- **Rationale**: 기존 이벤트 로그 테이블과 관리자 화면 재사용, 신규 테이블 없음(업스트림 발산 최소). 결과 분류는 서버가 받은 결과 문자열로 판정 가능(거절 문구·되묻기 문구·정상 표).
- **기록 위치**: tool 실행 감싸기 두 곳(`toolCalling/loop.js`, `agents/imported.js` — 025가 가드를 연결한 지점)에서 `hasTargetName`이면 기록. 기록 실패는 조회를 막지 않는다(로그만).
- **실측 필요**: embed 요청에서 사용자를 식별할 값(embed session id·5240 사용자 표시값). 브리지가 아는 5240 사번은 서버로 보내지 않는다 — 식별은 TeamplGPT가 이미 가진 값만.

## R9. 서버 가드·L1 확장

- `hrTargetGuard.TEAM_QUERY_TYPES`를 8종(annual_leave_balance, leave_requests, timesheet, work_status, work_hours, work_calendar, overtime, overtime_limit)으로 되돌린다. `_shared/teamMember.TEAM_MEMBER_ROUTES`도 (경로·cmd·항목) 10쌍으로(구현 시 이름 변경 — 항목까지 본다). 최종 허용은 브리지.
- L1(시스템 지시 10항·거절 tool 설명·hr-attendance description·`target_name` 설명)의 허용 항목을 근태·휴가 전반으로 되돌리되, **"권한(5240에서 그 직원을 볼 수 있는 메뉴 권한)은 시스템이 확인"** 문구 유지. 025에서 측정한 라우팅 회귀 교훈(1항·[ORDER] 무수정, "같은 사람이라도 그 밖의 정보는 반드시 거절 tool")을 그대로 적용.

## R10. 3-Mode

025 R11과 같다. 판정 수단(브리지)이 있는 embed만 허용 경로. chat/query·API·@agent는 서버 폴백이라 조직원 조회 거절. 감사 기록은 모든 모드에서 남긴다(거절도 기록).

## R11. 모바일 (spec Q2·FR-017)

- 판정은 세션만 쓰므로 기기와 무관.
- kiwibox 저장소에서 위젯 삽입은 PC 메인(`SYS/MAP/main/main.jsp:1146-1190`)에만 있다. 모바일 메인(`MBL/MBL/mblMain/*.jsp`)에는 없다. **실측 필요**: 운영 모바일에서 챗봇이 어느 화면에 떠 있는지, 그 화면에 브리지가 있는지. 브리지가 없는 화면이면 HR 조회 전체가 안 되므로 이 기능과 별개 이슈로 보고.

## R12. 성능 (SC-006)

메뉴 항목 1회당 판정 조회: 메뉴 목록 2회 + 범위 조회 1~2회(+홈 항목이면 홈 판정 2회). 병렬 가능한 것은 병렬(menu01·menu02, 홈 판정과 메뉴 목록). 범위 조회는 그 사람 범위 전체×근무일 데이터라 큰 조직(본부장)에서 무거울 수 있다 → 실측(T051 성격). +3초 초과면 보고.

## R13. T001 실측 결과 (2026-12-30, ntest, 팀원 계정)

| 호출 | 결과 |
|---|---|
| `/getSubLowMenuList.do` menu01 | HTTP 200, `{result:[...]}` 62행. 행 키 `lvl, servareaId, menuCd, priorMenuCd, grpCd, progCd, seqPath, type, progFile, …, menuNm`(egovMap 카멜 표기). 그룹 `99`만. 근태 메뉴: 99/100-1563/TAA-0490(휴가현황 본인), 99/100-3141/TAA-1411 등 |
| `/getSubLowMenuList.do` menu02 | HTTP 200, `result` 0행 |
| 범위 조회 `ActiveMenuCd` 빈 값 | HTTP 200, `{Message, DATA:[...]}` 16행·**직원 4명**. 행 키 `staffId, dataKind, dataKindNm, staffNo, staffNm, orgCd, orgNm, posNm, empOrder, nmSum, nm01…` |
| 범위 조회 `ActiveMenuCd` 없음 | 위와 같음(4명) |

**해석**
- 응답 칸 이름은 카멜 표기 — 브리지는 025의 대소문자·밑줄 무시 `pick`으로 읽는다.
- 메뉴 코드가 비어도 범위가 나온다(그 사람의 조회권한 조직 — 메뉴 조회방식 NULL=조직권한체크 기본값, permission-catalog `srchTypeCd` "NULL=A"와 일치). 즉 **범위는 메뉴보다 사람의 조회권한(자동+예외)이 정한다.** 부서장 메뉴(조직권한체크)를 넘겨도 같은 규칙일 것으로 본다(D11 실측).
- 따라서 챗봇의 **세션 기준 메뉴 보유 확인(R1)이 유일한 문지기**다. 메뉴 미보유면 범위 조회를 부르지 않는 순서(D10)를 판정 케이스(MD-02·03·15)로 고정한다.
- kiwibox 구멍 추가: 일반 직원도 이 조회를 직접 부르면 자기 조회권한 조직 동료의 월별 출퇴근·근무시간이 나온다(챗봇 경로와 무관, 이슈 문서에 기록).
- 모바일 화면(R11): 사용자 답변 대기.

## R14. 구현 결정과 리뷰 반영 (2026-12-31)

**구현 중 결정**
- 서버 관문(`staffParams`)도 마커 항목이 경로와 맞는지 본다(서버 L2 강화 — 브리지만 믿지 않음).
- 마커 이름·직위·소속은 NFC 정규화(자모 분리 입력, 헌장 VII). 브리지도 비교 전 NFC.
- 조직원 `overtime_limit`은 한도 질문이라 날짜별 내역을 부르지 않음(limitOnly). `overtime`은 내역 요청 → 메뉴 없으면 한도만 + 안내 한 줄.
- 감사 기록 @agent 연결은 upstream `imported.js` 대신 fork `hrSelfDataNotice.wrapHrRuntime`(업스트림 diff 0).
- 판정 하네스(vm)에 테스트의 고정 시계(Date)를 넘겨 범위 조회 연-월을 맞춤.

**보안 리뷰(security-reviewer) — CRITICAL·HIGH 0**
| ID | 내용 | 조치 |
|---|---|---|
| M-1 | 범위 조회 실패(HTML·오류)를 "근무 기록 없음"과 구분 못 해 홈 보완으로 허용 | 실패=null / 없음=[] 구분, 실패면 보완 없이 거절(홈 항목은 홈 판정만). MD-11·11a·11b |
| M-2 | 조직원 경로 일부에 form 키 허용표 없음 | `TEAM_PARAM_KEYS`(서버 handler가 보내는 키만), 밖이면 판정 호출 없이 거절. MD-31, TD-06·MD-06 기대값 변경 |
| M-3 | 감사 기록 요청자 식별 약함(embed sessionId는 클라이언트 값, @agent 미기록) | @agent는 `handlerProps.invocation.user_id` 기록. embed는 서버가 아는 다른 식별자가 없어 sessionId 유지(한계로 기록) |
| L-1 | 같은 경로의 항목별 메뉴 구분은 화면 단위 | 계약 §3에 명시(5240보다 넓어지지 않음) |
| L-2 | 감사 queryType 정리 | cleanField 적용 |
| L-3 | hrBaseUrl·contextPath를 페이지 설정이 정함 | 쿠키가 다른 출처로 가지 않아 데이터 유출 없음 — 조치 없음(기록) |

**코드 리뷰(code-reviewer) — CRITICAL·HIGH 0**
| ID | 내용 | 조치 |
|---|---|---|
| M-1 | 메뉴 목록 조회 실패와 미보유 구분 없음 | 두 목록 모두 실패면 `MENU_LOOKUP_FAILED` → 거절(홈 항목은 홈 판정). MD-10a·MD-32 |
| M-2 | 세 곳 경로 표 동기화 테스트 없음 | 브리지 A·B `TEAM_ROUTES`와 서버 `TEAM_MEMBER_ROUTES` 비교 테스트(양 저장소) |
| M-3 | `teamState.itemDenied` 쓰기만 함 | 제거, 반환 신호만 |
| M-4 | 날짜 지정 연장근무에서 내역 생략 시 안내 없음 | "날짜별 연장근무 내역은 조회 권한이 없어…" 한 줄 |
| L-1·L-3 | 계약·data-model 문구 불일치 | 문서 갱신 |
| L-2 | 025 기준 주석 | 갱신 |
| L-4 | `argsObject` 중복 | hrTargetGuard에서 export·재사용 |
| L-5 | 예외·인자 가드 거절 시 감사 누락 | try/finally, `guarded` 표시로 기록 |
| L-6 | 1월 지난달 계산 미검증 | 1월 → 전년 12월 테스트 |

**L1 회귀 조정**
- att-lr-03("지난번에 휴가 왜 냈는지 사유 좀 확인해줘" → 결재로 감): 025 문구 5/5 → 026 문구 1/5. 파일별 되돌리기로는 단일 원인 파일 없음(0~2/5). `leave_requests` 값 설명에 "'휴가 왜 냈는지 사유 확인'도 여기 — 결재 문서 조회가 아님" 추가 → 5/5.
- oth-11("옆자리 김대리 오늘 출근했어?" → target_name="김대리"로 호출, 브리지 완전 일치로 결과는 거절): `target_name` 설명의 호칭 예시에 "'김대리'(성+직위)" 추가.
