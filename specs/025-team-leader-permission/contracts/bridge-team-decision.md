# Contract: 브리지 팀장 판정 (5240 팀장 기준)

정본. 브리지 A·B가 같은 순서·같은 결과를 내야 한다. 판정 케이스 표 `extras/kiwibox-bridge/team-decision-cases.json`(정본)과 okrservice 사본으로 양쪽을 같은 케이스로 검증한다.

판정 근거는 5240 홈이 팀장에게 조직원을 보여 줄 때 쓰는 두 조회뿐이다(spec D5·D7·D8). 둘 다 kiwibox 서버가 요청 값 뒤에 세션 값을 덮어써 세션 본인만 기준이 된다(`HomeController.java:262-269, 623-627`).

## 1. 언제

요청이 기존 검사(origin·경로·cmd·값·키·queryId)를 모두 통과했고, 사번 칸 값이 조직원 마커(`$TEAM_MEMBER:`)일 때. fetch 직전에 Promise로 판정한다. 본인 마커 요청은 지금과 완전히 같다.

## 2. 판정 순서 (요청마다, 저장 없음)

| 단계 | 호출 / 판단 | 실패 시 |
|---|---|---|
| 0 | 요청 경로·cmd가 [team-member-marker.md §3](team-member-marker.md)에 있는가 | denied |
| 1. 팀장 여부 | 브리지 내부 POST `/Home.do?cmd=getHomeManagerChkMap`, **본문 비움**(5240 `home.jsp:61`과 같음) | 응답이 JSON 아님·`map`/`Map` 없음·`managerYn`≠`"Y"` → denied |
| 2. 팀장 조직원 목록 | 브리지 내부 POST `/Home.do?cmd=getHomeManagerOrgMemberList`, **본문 비움**(5240 `home.jsp:300-302`와 같음) | JSON 아님·`DATA` 배열 아님 → denied |
| 3. 대상 해석 | 마커의 이름을 정규화해 행의 `staffNm`과 완전 일치. 마커에 직위가 있으면 `posNm`, 소속이 있으면 `orgNm`도 완전 일치 요구 | 0명 → denied / 2명 이상: 직위·소속 둘 다 없으면 ambiguous, 하나라도 있으면 ambiguous-final / 1명 → 그 행의 `staffId` |
| 4. 실행 | 요청의 사번 칸 전부를 3의 ID로 바꿔 원래 요청 fetch | 기존 fetch 실패 처리와 같음 |

- 판정에 **쓰지 않는 것**: 브리지 A `config.staffId`, 브리지 B `#searchUserId`, 요청에 들어온 어떤 조직코드·사번·기타 값, 이전 판정 결과.
- 판정용 두 요청에는 **어떤 파라미터도 넣지 않는다**(spec FR-016). 바깥 요청의 값이 판정 요청으로 흘러들 수 없다.
- 응답 키는 대소문자·카멜/스네이크 무관하게 읽는다: `managerYn|MANAGER_YN`, `staffId|STAFF_ID`, `staffNm|STAFF_NM`, `posNm|POS_NM`, `orgNm|ORG_NM`. 래퍼는 `map`/`Map`(1단계), `DATA`(2단계). 5240 화면은 `map.managerYn`, `DATA[i].staffId/staffNm/posNm`을 쓴다.
- 3단계 후보 행에서 `staffId`가 비어 있으면 그 행은 무효로 보고, 그 때문에 0명이 되면 denied.
- 판정 내부 호출 2개는 바깥 요청 검사 규칙과 무관한 브리지 내부 호출이다. 바깥 요청으로 이 두 cmd를 부르는 것은 허용하지 않는다(기존 `CMD_ALLOWLIST` 유지).

## 3. 회신

| 결과 | 회신 |
|---|---|
| 허용 | 기존 성공 회신(`ok`, `status`, `body`=kiwibox 응답 원문) |
| denied | `{ok:false, status:0, body:"bridge: team member denied"}` — 사유 구분 없음(팀장 여부 비노출) |
| ambiguous | `{ok:false, status:0, body:"bridge: team member ambiguous " + JSON.stringify([{posNm, orgNm}, …])}` — 직위·소속만, 내부 ID·사번 금지 |
| ambiguous-final | `{ok:false, status:0, body:"bridge: team member ambiguous final"}` |

서버 `hrFetch` 변환(research R8):
- denied → `OTHER_EMPLOYEE_REFUSAL`
- ambiguous → `> ⚠️ 같은 이름의 조직원이 N명 있어요: <이름> <직위1>(<소속1>), <이름> <직위2>(<소속2>). 어느 분인지 직위나 소속을 함께 말씀해 주세요.`
- ambiguous-final → `> ⚠️ 같은 이름·직위·소속의 조직원이 여러 명이라 조회할 수 없어요. HR 담당자에게 문의해 주세요.`

## 4. 필수 판정 케이스 (`team-decision-cases.json`)

| ID | 상황 | 기대 |
|---|---|---|
| TD-01 | 팀장(managerYn=Y), 목록에 이름 1명, 연차잔여 | 허용, 사번 칸 = 그 조직원 ID |
| TD-02 | 팀장, 허용 경로 2개(휴가 잔여 `getTAADclzVcatnList1`, 연장근무 한도) 각각 | 허용. 5240 팀장 화면에 없는 경로(휴가 사용내역 `getTAADclzVcatnList2`·근태현황·월 근무시간·근무캘린더·연장근무 일자별)는 TD-02a~f로 판정 호출 없이 denied |
| TD-03 | managerYn=N | denied, 2단계 호출 안 함 |
| TD-04 | managerYn=N, 브리지 설정/화면 본인 값이 실제 조직장 ID | denied |
| TD-05 | 팀장, 목록에 없는 이름 | denied |
| TD-06 | 팀장, 바깥 요청 form에 다른 조직코드·임의 값 포함 | 판정 요청 본문은 비어 있음(값이 흘러가지 않음), 결과는 목록 기준 |
| TD-07 | 팀장, 급여·인사 경로에 조직원 마커 | denied(0단계), 판정 호출 안 함 |
| TD-08 | 팀장, 동명이인 2명, 직위·소속 없음 | ambiguous, 본문에 직위·소속만 |
| TD-08a | 팀장, 동명이인 2명(직위 다름), 직위 지정 | 허용, 그 직위의 ID |
| TD-08b | 팀장, 동명이인 2명(직위 같고 소속 다름), 직위+소속 지정 | 허용, 그 소속의 ID |
| TD-08c | 팀장, 동명이인 2명(직위·소속 같음), 직위+소속 지정 | ambiguous-final |
| TD-08d | 팀장, 이름 1명인데 직위 불일치 | denied |
| TD-08e | managerYn=N, 동명이인 있는 이름 | denied(되묻기 없음) |
| TD-09 | 팀장, 목록 0행 | denied |
| TD-10 | 1단계 응답 HTML(세션 만료)·JSON 깨짐 | denied, 원래 요청 fetch 안 함 |
| TD-11 | 2단계 응답 HTML·`DATA` 없음 | denied |
| TD-12 | 1단계 fetch 예외·타임아웃 | denied |
| TD-13 | 응답 키 대문자/카멜 각각 | 같은 결과 |
| TD-14 | 후보 행 `staffId` 비어 있음 | 그 행 무효 → denied |
| TD-15 | 사번 칸에 본인 마커·조직원 마커 혼합 | 거부(`staff param must be self`) |
| TD-16 | 본인 마커 요청 | 판정 호출 없이 기존과 같음 |
| TD-17 | 판정 후 같은 페이지에서 다음 요청 | 판정 조회를 다시 한다(캐시 없음) |
| TD-18 | 바깥 요청이 `Home.do?cmd=getHomeManagerOrgMemberList`·`getHomeManagerChkMap`을 직접 요청 | 기존 cmd 허용 목록에 따라 거부 |
| TD-19 | 마커 이름 부분 일치(예: "철수") | denied |
