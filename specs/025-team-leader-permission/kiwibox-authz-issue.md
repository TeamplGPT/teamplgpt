# kiwibox(5240) 타인 조회 권한 강제 미흡 — kiwibox 팀 전달용 (specs/025 FR-015)

> **내부 문서 — 위젯·외부 채널로 노출 금지.** 엔드포인트·SQL 이름은 수정 위치 특정용이다.
> 작성 2026-12-30, 근거: kiwibox 소스 정적 분석(읽기 전용). 실서버 재현은 하지 않았다.

## 요약

여러 조회 엔드포인트가 **대상 직원을 클라이언트 파라미터로 받고, 서버에서 로그인 세션 기준 권한을 강제하지 않는다.** 화면의 "본인만(P)" 설정(`srchTypeCd`)은 세션에 저장만 되고 실제 제한은 브라우저 스크립트(`cmmStaffSearch.js`)에서만 걸린다. 따라서 로그인한 직원이 브라우저 개발자도구로 대상 사번(내부 STAFF_ID)만 바꾸면 같은 회사 다른 직원의 급여·근태·인사 정보를 조회할 수 있다.

TeamplGPT 챗봇은 이 구멍을 챗봇 경로에서 막았지만(브리지 본인 강제·팀장 판정), **kiwibox를 직접 호출하는 공격은 kiwibox에서만 막을 수 있다.**

## 엔드포인트별 현황

| 엔드포인트(cmd) | 대상 파라미터 | 서버 권한 함수 | 우회 |
|---|---|---|---|
| `/getMBLPrtEmpCard.do` | `searchStaffId` | 조건부 | `cnfgVal03=YES`(클라이언트 값)면 `searchStaffId`로 조회, `cnfgVal01`을 비우면 `AUTF_SRCH_STAFF_YN` 미적용 |
| `SALSalaryDtstmnMgr` `getSALSalaryDtstmnMgrList`/`List2` | `cmmSearchStaffId` | 조건부 | `searchType=mobile`(클라이언트 값)이면 `AUTF_SRCH_STAFF_YN` 미적용 |
| `SALSalaryDtstmnMgr` `getSALSalaryDtstmnMgrMap` | `cmmSearchStaffId` | **없음** | 사번만 바꾸면 조회 |
| `SALSalaryBassMgr` `getSALSalaryBassMgrTab110List` | `staffId` | **없음** | 사번만 바꾸면 조회 |
| `TAADclzWorkSearchCldr` `getTAADclzWorkSearchCldr` | `searchId` | **없음** | 사번만 바꾸면 조회 |
| `PRCHrBassiemMgrTab220` `getPRCHrBassiemMgrTab220List` | `staffId` | **없음** | 사번만 바꾸면 조회 |
| `TAADclzVcatnList` `getTAADclzVcatnList2` | `staffId` | **없음** | 사번만 바꾸면 조회 |
| `LONLoanReqstListMgr` `getLONLoanReqstListMgrList1` | `cmmSearchStaffId` | 없음 | 사번 누락 시 전사 대출내역(카탈로그 주석) |

(연말정산 YTA 계열·결재함·증명서 대부분은 `activeMenuCd` 기준 `AUTF_SRCH_STAFF_YN`이 걸려 있다.)

### 메뉴 권한 자체의 서버 검증 부재 (2026-12-30 추가)

| 위치 | 문제 |
|---|---|
| `SYS/CMM/interceptor/Interceptor.java` `preHandle` (37-168) | 로그인 세션·Referer만 검사한다. 요청한 메뉴·프로그램을 그 사용자의 권한그룹이 가졌는지는 서버가 확인하지 않는다(메뉴 노출은 화면 메뉴 트리로만 제한) |
| `activeMenuCd` (예: `MBLDclzWorkOtSchdulController.java:47`, `MBLWrkTimeListMgrController.java:43`) | 요청 파라미터를 그대로 세션에 넣고, SQL의 `AUTF_SRCH_*`가 그 메뉴 코드로 조회 범위를 판정한다. 사용자가 자기 권한그룹에 없는 메뉴 코드(예: 부서장 메뉴)를 넣었을 때 함수가 거부하는지는 함수 본문(DB) 확인 필요 |
| `/ChangeSession.do` (`SYS/MAP/main/MainController.java:353-366`) | 세션의 `ssnGrpCd`·`ssnSearchType`·`ssnDataRwType`을 요청 값으로 검증 없이 바꾼다. 이 값을 권한 판정에 쓰는 화면이 있으면 권한그룹 사칭이 된다 |

| `/TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList` (`TAADclzWorkSchdulDay_SQL.xml:155·185`) | 메뉴 코드 칸 `ActiveMenuCd`(대문자 A)는 세션 값으로 덮어쓰이지 않는 요청 값이다. 비워 보내도 조직권한체크 기본값으로 범위가 나와, **일반 직원이 자기 조회권한 조직 동료의 월별 출퇴근·근무시간을 조회**할 수 있다(실측 2026-12-30, 팀원 계정 4명) |

권고 4: 요청 메뉴(`activeMenuCd`)가 세션 사용자의 권한그룹 메뉴(`AUTT_AGRP_USER`+`AUTT_AGRP_MENU`)에 있는지 인터셉터에서 확인한다. 권고 5: `/ChangeSession.do`는 바꾸려는 그룹이 그 사용자의 `AUTT_AGRP_USER`에 있을 때만 허용한다.

## 권고

1. 직원 셀프서비스 화면용 조회는 **대상 사번을 서버에서 세션 `ssnStaffId`로 강제**한다(클라이언트 값을 받지 않음).
2. 관리자·조직장 화면용 조회는 `AUTF_SRCH_STAFF_YN(…, activeMenuCd, …, ssnStaffId)='Y'`를 **조건 없이** 적용한다. `searchType`·`cnfgVal0X` 같은 클라이언트 값으로 권한 함수가 빠지는 분기를 없앤다.
3. `srchTypeCd=P`(본인만) 메뉴는 서버 인터셉터에서 대상 파라미터를 세션 값으로 덮어쓴다.

## 참고 — 잘 된 예

`Home.do?cmd=getHomeManagerChkMap`·`getHomeManagerOrgMemberList`는 컨트롤러가 요청 값 뒤에 세션 값을 넣어(`HomeController.java:262-269, 623-627`) 클라이언트가 주체를 바꿀 수 없다. TeamplGPT 팀장 판정이 이 두 조회를 근거로 쓴다.
