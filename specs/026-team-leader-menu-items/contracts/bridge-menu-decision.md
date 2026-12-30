# Contract: 브리지 조직원 판정 — 홈 판정 + 메뉴 판정 (026)

025 [bridge-team-decision.md](../../025-team-leader-permission/contracts/bridge-team-decision.md)를 확장한다. **마커에 항목 칸을 추가**한다: `$TEAM_MEMBER:이름|직위|소속|항목`(항목 = 서버가 정하는 query_type, 비면 거절). 판정 요청 본문 비우기, 판정 요청 본문 비우기, 응답 ID 일치 검사·ID 칸 제거, 소스 창 확인은 그대로다.

## 1. 경로·항목 표 (두 브리지 + 서버 `_shared/teamMember.js` 동일)

판정 단위는 **(경로, cmd, 항목)**. 같은 경로를 여러 항목이 쓰면 항목마다 필요한 메뉴가 다르다(사용자 지시 "옵션별로 권한 체크").

| 경로 | cmd | 항목 | home | menus (PROG_CD, 하나라도) |
|---|---|---|---|---|
| `/TAADclzVcatnList.do` | `getTAADclzVcatnList1` | annual_leave_balance | true | `TAA-0490` 휴가현황 |
| `/TAADclzVcatnList.do` | `getTAADclzVcatnList2` | leave_requests | false | `TAA-0490` 휴가현황(탭 사용내역) |
| `/TAAWrkTimeStatusMgr.do` | `getTAAWrkTimeStatusMgrList` | timesheet | false | `TAA-0340` 출근현황, `TAA-1410` 근태현황, `TAA-0090` 근태내역조회 |
| `/TAAWrkTimeStatusMgr.do` | `getTAAWrkTimeStatusMgrList` | work_status | false | `TAA-1410` 근태현황, `TAA-0090` 근태내역조회 |
| `/Home.do` | `getHomeWorkStatusBarWidgetMap` | work_hours | false | `TAA-0810`, `TAA-0820` 월별근무시간현황 |
| `/Home.do` | `getHomeWorkStatusBarWidgetMap` | work_status(월 근무시간 동반) | false | `TAA-0810`, `TAA-0820` — 없으면 `item denied` → 서버가 근무시간 부분만 생략 |
| `/TAADclzWorkSearchCldr.do` | `getTAADclzWorkSearchCldr` | work_calendar | false | `TAA-0730` 근무일정조회 |
| `/getMBLDclzWorkOtSchdul.do` | (없음) | overtime, overtime_limit | true | `TAA-0770` 월간연장근무현황 |
| `/getMBLDclzWorkOtSchdulPerson.do` | (없음) | overtime(일자별) | false | `TAA-0770` 월간연장근무현황 |

표에 없는 (경로, cmd, 항목) 조합에 조직원 마커 → `bridge: team member denied`, 판정 호출 0회. 항목 칸이 비거나 모르는 값이어도 같다.

상수: `MANAGER_GROUP_CODES = ["89"]` (부서장 Head Service).

## 2. 판정 호출 (모두 POST, 아래 외 값 없음)

| 호출 | URL | 본문 |
|---|---|---|
| 팀장 여부 | `/Home.do?cmd=getHomeManagerChkMap` | (빈 본문) |
| 홈 팀장 목록 | `/Home.do?cmd=getHomeManagerOrgMemberList` | (빈 본문) |
| 내 메뉴 목록 | `/getSubLowMenuList.do` | `menuKind=menu01` / `menuKind=menu02` (2회) |
| 메뉴 범위 | `/TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList` | `searchYm=<브리지가 만든 YYYY-MM>&ActiveMenuCd=<보유 확인된 MENU_CD>` |

- `ActiveMenuCd` 값은 **반드시** 같은 요청 안에서 받은 내 메뉴 목록의 행(GRP_CD ∈ MANAGER_GROUP_CODES, PROG_CD ∈ 경로의 menus)의 `MENU_CD`. 바깥 요청(form)의 어떤 값도 판정 호출로 흘러가지 않는다.
- `searchYm`: 브라우저 현재 날짜의 연-월. 후보가 0명이면 전달 1회 재조회.

## 3. 판정 순서

```
item = TABLE[path][cmd] 없으면 denied
cands = []
if item.home:
    if managerYn == 'Y': cands += match(homeList, name, pos, org)
if item.menus:
    rows = menuList(menu01) ∪ menuList(menu02)
    m = first(rows where GRP_CD ∈ MANAGER_GROUP_CODES and PROG_CD ∈ item.menus)
    if m:
        scope = scopeList(thisMonth, m.MENU_CD); if no match: scope = scopeList(lastMonth, m.MENU_CD)
        found = match(scope, name, pos, org)
        if found is empty and managerYn == 'Y':          # 근무 기록 없는 직원 보완(plan P2-A)
            found = match(homeList, name, pos, org)
        cands += found
cands = uniqueBy(STAFF_ID)
0 → denied   (단, home=false 경로에서 허용 메뉴를 하나도 보유하지 않았으면 대상 확인 전에 item denied — §4)
1 → 실행
n, 직위·소속 미지정 → ambiguous [{posNm, orgNm}...]
n, 지정 → ambiguous final
```

- 판정 호출 실패·HTML·JSON 아님·`DATA`/`result` 배열 아님은 **'없음'과 구분한다**(보안·코드 리뷰 026). 메뉴 목록 두 개가 모두 실패하거나 범위 조회가 실패하면 그 갈래는 후보 없음으로 끝내고 — 홈 항목이면 홈 판정 결과만으로, 그 밖은 `denied` — 지난달 재조회·홈 목록 보완으로 넘어가지 않는다. 한 갈래 실패가 다른 갈래의 정상 결과를 넓히지 않는다.
- 조직원 요청은 경로별 form 키 허용표(`TEAM_PARAM_KEYS` — 서버 handler가 보내는 키만) 밖의 키가 있으면 판정 호출 없이 `denied`(보안 리뷰 026 M-2).
- 같은 경로(근태현황)를 쓰는 출퇴근·근무현황의 항목별 메뉴 구분은 화면 단위 구분이다 — 경로 응답 자체는 두 항목의 메뉴 합집합으로 볼 수 있는 데이터다(보안 리뷰 026 L-1, 5240보다 넓어지지 않음).
- `match`: 이름 완전 일치(+직위·소속 지정 시 완전 일치), STAFF_ID 빈 행 제외 — 025와 같음.
- 범위 조회 응답은 STAFF_ID별로 여러 행(데이터 종류별) → STAFF_ID로 묶어 이름·직위·소속 1개.

## 4. 회신 본문

| 본문 | 의미 | 서버 처리 |
|---|---|---|
| (원래 응답, ID 칸 제거) | 허용 | 정상 |
| `bridge: team member denied` | 거절(사유 비구분) | `OTHER_EMPLOYEE_REFUSAL` |
| `bridge: team member item denied` | **이 경로만** 메뉴 없음(일자별 연장근무 등) | 일자별 경로면 한도만 출력, 그 밖의 경로면 `OTHER_EMPLOYEE_REFUSAL` |
| `bridge: team member ambiguous [...]` / `... ambiguous final` | 되묻기 | 025와 같음 |

**`item denied` 규칙**: 경로가 home=false이고, 그 경로의 허용 메뉴를 **하나도 보유하지 않았을 때**(대상 이름을 보기 전에) 회신한다. 메뉴 보유 여부만으로 정해지므로 누구를 묻든 같은 본문이고 대상 존재를 드러내지 않는다. 메뉴는 있는데 대상이 범위에 없으면 `denied`.

서버는 `item denied`를 "이 경로 데이터 없음"으로 받는다 — 연장근무 일자별 경로면 한도·사용·잔여만 내고(같은 요청 묶음의 한도 경로는 home 판정으로 따로 허용될 수 있음), 그 밖의 경로면 사용자에게 `OTHER_EMPLOYEE_REFUSAL`(문구 동일 — spec FR-009).

## 5. 판정 케이스 (team-decision-cases.json 추가분 MD-*)

| ID | 상황 | 기대 |
|---|---|---|
| MD-01 | 부서장 그룹 출근현황 보유, 범위에 1명, 근태현황 경로 | 허용, 사번 = 그 ID |
| MD-02 | 메뉴 목록에 근태현황 경로 허용 메뉴(출근현황·근태현황·근태내역조회) 없음 | `item denied`, 범위 조회 호출 0 |
| MD-03 | 출근현황이 인사 그룹(GRP 900)에만 있음 | `item denied`, 범위 조회 호출 0 |
| MD-04 | 보유, 범위에 이름 없음(이번 달·지난달) | denied, 범위 조회 2회 |
| MD-05 | 보유, 이번 달 없음·지난달 있음 | 허용 |
| MD-06 | 범위 조회 본문의 `ActiveMenuCd` = 메뉴 목록의 MENU_CD, 바깥 form 값 미유입 | 본문 정확히 일치 |
| MD-07 | 휴가 잔여(home): 팀장 아님 + 휴가현황 보유 + 범위에 있음 | 허용(조직장 아닌 부서장) |
| MD-08 | 휴가 잔여: 홈 목록 A, 메뉴 범위 B(다른 사람, 같은 이름) | ambiguous(2명) |
| MD-09 | 휴가 잔여: 홈·메뉴 모두 같은 STAFF_ID | 허용(중복 제거) |
| MD-10 | 메뉴 목록 하나만 HTML, 다른 하나 정상(미보유) | `item denied` |
| MD-10a | 메뉴 목록 둘 다 HTML(세션 만료) | `denied`(실패) |
| MD-11·11a | 범위 조회 HTML·DATA 없음 | denied, 지난달·홈 보완 없음 |
| MD-11b | 조직장 + 범위 조회 HTML | denied(홈 보완 없음) |
| MD-12 | 일자별 경로, 월간연장근무현황 미보유 | `item denied`, 실행 0 |
| MD-13 | 일자별 경로, 보유·범위 안 | 허용 |
| MD-14 | menu02에만 부서장 그룹 메뉴 | 허용 |
| MD-15 | 팀원(메뉴 없음, managerYn=N), 휴가 사용내역 | `item denied`(서버에서 거절 문구), 범위 조회 0 |
| MD-19 | 팀원(메뉴 없음, managerYn=N), 휴가 잔여(home) | `denied`, 범위 조회 0 |
| MD-16 | 범위 응답에 같은 STAFF_ID 여러 행(데이터 종류) | 1명으로 묶어 허용 |
| MD-17 | 범위 응답 행 STAFF_ID 빈 값 | 그 행 무시 |
| MD-18 | 요청 반복 시 판정 호출이 매번 일어남 | 캐시 없음 |
| MD-20 | 출근현황만 보유, 항목 timesheet | 허용 |
| MD-21 | 출근현황만 보유, 항목 work_status(같은 경로) | `item denied` |
| MD-22 | 근태현황 보유·월별근무시간현황 미보유, work_status의 `/Home.do` 동반 호출 | `item denied`(서버가 근무시간 생략) |
| MD-23·23a | 마커 항목 칸 없음·모르는 값 | `bridge: staff param must be self`(형식 오류), 판정 호출 0 |
| MD-24 | 경로와 맞지 않는 항목(예: VcatnList2 + timesheet) | denied, 판정 호출 0 |
| MD-25 | 메뉴 보유, 범위(이번 달·지난달)에 없음, 조직장·홈 목록에 있음(장기 휴직) | 허용(홈 목록 보완) |
| MD-26 | MD-25와 같되 그 메뉴 미보유 | `item denied`(홈 보완은 메뉴 보유 시에만) |
| MD-27 | 탭 메뉴(사용내역)만 보유 | `item denied` |
| MD-31 | 조직원 요청에 허용표 밖 키 | denied, 판정 호출 0 |
| MD-32 | 홈 항목, 메뉴 목록 조회 실패 | 홈 판정 결과로 허용 |

025 TD-02a~f(5240 팀장 화면에 없는 경로 → denied)는 경로 표 확장으로 **메뉴 판정 대상**이 된다 → 기대값을 "메뉴 미보유 픽스처면 denied, 보유면 허용"으로 바꾼다.
