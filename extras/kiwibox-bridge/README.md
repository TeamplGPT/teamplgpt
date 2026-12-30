# TeamplGPT HR Bridge — kiwibox 삽입 가이드

specs/003 R1(클라이언트 실행 위임) 배포 가이드. kiwibox(5240 HR) 페이지에 채팅 위젯 iframe과
브리지 JS를 삽입한다. **kiwibox 서버 코드 무변경 — JSP 스니펫 수준.**

## 동작 원리

```
위젯(iframe) ── postMessage(도구 요청) ──> 이 브리지 (kiwibox 페이지)
브리지 ── same-origin fetch (JSESSIONID 자동 동반) ──> kiwibox 엔드포인트
브리지 ── postMessage(결과) ──> 위젯 ──> TeamplGPT 서버 (LLM 루프 계속)
```

세션 쿠키는 브라우저의 kiwibox origin 밖으로 나가지 않는다.

## 사전 조건 (TeamplGPT 측)

1. embed 설정에서 `allow_tool_calling` + `client_tool_execution` 활성.
2. allowed skills에 hr-attendance, hr-personnel 포함.
3. embed `allowlist_domains`에 kiwibox 고객사 도메인 등록.

## JSP 삽입 스니펫

```jsp
<%-- TeamplGPT AI 어시스턴트 (main.jsp 등 공통 레이아웃) --%>
<iframe
  data-teamplgpt
  src="https://<위젯서버-도메인>/widget?embedId=<EMBED_UUID>"
  style="position:fixed;bottom:20px;right:20px;width:400px;height:600px;border:0;z-index:9999;"
  title="AI Assistant"></iframe>

<script src="<%= request.getContextPath() %>/common/js/teamplgpt-hr-bridge.js"></script>
<script>
  new TeamplGPTHRBridge({
    widgetOrigin: "https://<위젯서버-도메인>",   // postMessage origin 검증용 — 정확히 일치해야 함
    contextPath: "<%= request.getContextPath() %>",  // 루트 배포(ntest.5240.kr)는 "" — /kiwibox 하위 배포면 "/kiwibox"
    staffId: "<%= session.getAttribute("ssnStaffId") %>"  // 본인 STAFF_ID — $SELF_STAFF_ID 치환용
  });
</script>
```

- `contextPath`는 `request.getContextPath()`로 렌더 — 배포 형태에 자동 정합. ntest.5240.kr은
  루트 배포라 `""`, `/kiwibox` 하위 배포면 `"/kiwibox"`가 자동으로 들어간다. **하드코딩 금지.**
- `teamplgpt-hr-bridge.js`는 이 폴더의 파일을 kiwibox 정적 리소스 경로에 배치.
- `staffId`에는 반드시 **세션 `ssnStaffId`(kiwibox 내부 STAFF_ID)**를 렌더할 것 —
  사번(STAFF_NO)과 다를 수 있으며, kiwibox SQL이 바인딩하는 값은 STAFF_ID다.
  세션 attribute 명이 배포본과 다르면 조정 (비밀 아님. self 강제의 실제 방어선은
  kiwibox 서버 게이트 + 서버측 ssnStaffId 강제).
- 고객사(테넌트)별 서브도메인은 신경 쓸 것 없음 — 브리지가 자기 페이지 기준 상대경로로 호출.

## 보안 체크리스트

- [ ] `widgetOrigin` 정확히 설정 (와일드카드 금지)
- [ ] 브리지 allowlist는 기본값 유지 (경로 추가 시 카탈로그 민감도 §7 확인)
- [ ] embed `allowlist_domains`에 해당 고객사 도메인만 등록
- [ ] 위젯 서버·TeamplGPT 모두 HTTPS

## 장애 시 증상 매핑

| 증상 | 원인 |
|---|---|
| "HR 조회 응답이 시간 내에 도착하지 않았습니다" | 브리지 미삽입 / widgetOrigin 불일치 / iframe 셀렉터 불일치 |
| "bridge: staffId not configured" | JSP staffId 미렌더, 또는 공백뿐(공백은 kiwibox SQL에서 빈 값 = 조회 권한 범위 전체라 거부, specs/017) |
| "bridge: path not allowed" | 스킬이 쓰는 경로가 allowlist에 없음 (스킬-브리지 버전 불일치) |
| "bridge: staff param required" | 사번 키가 꼭 있어야 하는 경로(`REQUIRED_STAFF_PARAMS` — 서버가 사번을 보내는 모든 경로. kiwibox SQL 다수가 대상이 비면 조회 권한 범위 전체를 돌려준다)에 키 없이 요청함. 스킬-브리지 버전 불일치면 양쪽 목록을 맞춘다 (specs/017) |
| "bridge: param key not allowed" | 허용 키를 정한 경로(연장근무현황 두 경로, 월 근무시간 `/Home.do`)에 정해진 것 외의 키가 옴 (specs/017·019) |
| "bridge: cmd not allowed" | 경로의 `CMD_ALLOWLIST`에 없는 cmd(저장·삭제 등) 또는 cmd 분기 없는 경로에 cmd 전달 (스킬-브리지 버전 불일치 포함) |
| "HR 세션이 만료되었거나..." | kiwibox 로그아웃 상태 — 재로그인 |
| "bridge: staff param must be self" | 사번 칸에 본인 표시·조직원 표시가 섞였거나, 형식이 깨진 조직원 표시·실제 사번(리터럴)이 옴 |
| "bridge: team member denied" (화면: "다른 직원의 정보는 조회할 수 없어요") | 조직원 조회 거부 — 5240 홈 팀장 목록·부서장 메뉴 범위 어디에도 없는 이름, 표에 없는 (경로·cmd·항목), 판정 조회 실패(세션 만료 포함). 사유는 일부러 구분하지 않는다(specs/025 FR-010) |
| "bridge: team member item denied" (화면: 같은 거절 문구, 또는 그 부분만 생략) | 그 항목의 부서장 메뉴가 없음 — 대상 이름을 보기 전에 메뉴 보유만으로 정해진다. 서버는 연장근무 날짜별·근무현황의 월 근무시간이면 그 부분만 빼고, 그 밖은 거절 문구(specs/026) |
| "bridge: team member ambiguous …" / "… ambiguous final" | 같은 이름의 조직원이 여럿 — 직위·소속으로 다시 물으면 된다 / 직위·소속까지 같아 구분 불가 |

## 조직원 조회 (specs/025 홈 판정 + specs/026 메뉴 판정)

사번 칸이 `$TEAM_MEMBER:이름|직위|소속|항목`이면(항목 = 서버가 정한 hr-attendance query_type) 브리지가 **요청마다** 5240 세션 기준 조회로만 판정한다. 정본: `specs/026-team-leader-menu-items/contracts/bridge-menu-decision.md`.

판정 호출(모두 POST, 본문은 브리지가 만든 값뿐):

| 호출 | 본문 | 용도 |
|---|---|---|
| `/Home.do?cmd=getHomeManagerChkMap` | 빈 본문 | 5240 조직장 여부(`map.managerYn`) |
| `/Home.do?cmd=getHomeManagerOrgMemberList` | 빈 본문 | 5240 홈 팀장 조직원 목록 |
| `/getSubLowMenuList.do` | `menuKind=menu01` / `menuKind=menu02` | 세션 본인 권한그룹 메뉴(`grpCd`·`menuCd`·`progCd`) |
| `/TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList` | `searchYm=YYYY-MM&ActiveMenuCd=<보유 확인된 메뉴코드>` | 그 메뉴로 5240이 보여 주는 직원 목록(5240 권한 함수가 거름) |

순서:
1. (경로, cmd, 항목)이 표에 없으면 거부(판정 호출 0)
2. 홈 항목(연차·보상휴가 잔여, 연장근무 한도·사용·잔여)이면 홈 판정 — 조직장이면 홈 목록에서 이름(+직위·소속) 찾기
3. 내 메뉴 목록에서 **부서장 그룹(`MANAGER_GROUP_CODES = ["89"]`)**의 그 항목 메뉴(`progCd`)를 찾는다. 없으면 홈 항목은 2의 결과로, 그 밖은 `item denied`(대상 확인 전)
4. 메뉴가 있으면 그 메뉴코드로 범위 조회(이번 달 → 없으면 지난달), 그래도 없고 조직장이면 홈 목록으로 보완(근무 기록 없는 직원)
5. 후보를 내부 ID로 합쳐 1명이면 그 내부 ID로 원래 요청 실행, 여러 명이면 직위·소속만 되묻기, 0명이면 거부

- **메뉴 보유 확인이 범위 조회의 문지기다.** 5240 서버는 메뉴 보유를 검사하지 않고, 범위 조회는 메뉴 코드가 비어도 그 사람의 조회권한 조직을 돌려준다(실측 2026-12-30). 범위 조회에는 같은 요청 안에서 보유가 확인된 부서장 그룹 메뉴 코드만 넣는다.
- 판정에는 위 `staffId` 설정값·화면 값·바깥 요청 값을 **쓰지 않는다**(사칭 방지). 판정 결과는 저장하지 않는다. 내부 ID는 페이지 밖으로 나가지 않는다.
- 다른 사이트에 배포할 때는 부서장 권한그룹 코드(`MANAGER_GROUP_CODES`)를 그 사이트 값으로 맞춘다.
- **기능 스위치 `teamLeaderLookup`**(specs/026 T040): 정확히 `true`일 때만 조직원 조회를 판정한다. 없거나 다른 값이면 조직원 요청은 판정 조회 없이 `denied`(본인 조회는 영향 없음). 이 브리지는 생성자 설정 `new TeamplGPTHRBridge({ ..., teamLeaderLookup: true })`, okrservice 위젯 브리지는 `window.erxesSettings.messenger.teamLeaderLookup = true`(`showTicket` 옆). 스위치는 기능을 켜고 끄기만 한다 — 켜도 판정은 5240 세션 기준이라 페이지에서 바꿔도 권한이 늘지 않는다.
- 판정 규칙은 `team-decision-cases.json`(정본)으로 이 브리지와 okrservice `hrBridge.ts`를 함께 검증한다. 규칙을 바꾸면 서버 `_shared/teamMember.js`까지 세 곳을 같이 고치고, okrservice 사본 JSON도 갱신한다.
