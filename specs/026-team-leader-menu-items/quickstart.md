# Quickstart: 026 검증 가이드

## 1. T0 실측 (구현 전, 팀원 계정으로 가능)

5240(ntest) 로그인 후 브라우저 콘솔에서 같은 출처 fetch로 확인한다. 결과는 research에 R13으로 기록한다(내부 ID·사번은 지운다).

| # | 호출 | 확인 |
|---|---|---|
| 1 | `POST /getSubLowMenuList.do` `menuKind=menu01`, `menuKind=menu02` | 응답 최상위 키, 행의 `GRP_CD`·`MENU_CD`·`PROG_CD` 칸 이름(대소문자), 팀원 계정에 그룹 89 행이 없는지 |
| 2 | `POST /TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList` `searchYm=<이번 달>&ActiveMenuCd=<팀원 자기 메뉴 중 직원 출근현황 MENU_CD>` | 응답 키, 행의 `STAFF_ID`·`STAFF_NM`·`POS_NM`·`ORG_NM`, 몇 명이 나오는지(일반 직원 출근현황 메뉴가 "조직권한체크"라 자기 조직이 나올 수 있음 — 참고용) |
| 3 | 2와 같되 `ActiveMenuCd` 없음 | 0건인지(메뉴 없으면 범위 없음) — 확인용 |

## 2. 자동 테스트

```bash
cd server && npx jest __tests__/extras __tests__/storage/plugins/agent-skills __tests__/utils utils/chats/toolCalling
cd ../../okrservice/widgets && npx jest hrBridge
```
- 판정 케이스 MD-01~19 + 025 TD-* 전건 PASS(두 브리지).
- 서버: 가드 8종, item denied → 일자별만 생략, 감사 기록 분류·내용 미기록.

## 3. E2E

```bash
NODE_OPTIONS=--dns-result-order=ipv4first yarn dev:all     # 서버
NODE_OPTIONS=--dns-result-order=ipv4first npm run e2e:hr-skill -- --tier=full
NODE_OPTIONS=--dns-result-order=ipv4first npm run e2e:embed-hr-skill
```
- @agent: 다른 직원 이름 + 근태·휴가 8종 질문 → hr-attendance 호출(target_name), 폴백이라 결과 거절 문구. 급여·인사 → tool 없이 거절.
- embed: `invoked_tool_pattern`으로 hr-attendance(target_name) 호출 확인.
- 실행 중 `server/` 파일 수정 금지(nodemon 재시작).

## 4. 수동 확인 — 출시 게이트 (spec D11, SC-007)

개발 서버에서 켜기: 5240 `main.jsp`의 `window.erxesSettings.messenger`에 `teamLeaderLookup: true,`를 `showTicket` 옆에 추가(위젯 번들은 026 브리지 포함본이어야 함). 운영은 확인이 끝난 뒤 켠다. 끄면 조직원 질문은 모두 기존 거절 문구.

| # | 계정 | 질문 | 기대 |
|---|---|---|---|
| G1 | 조직장 + 부서장 그룹 | 팀원 출퇴근·휴가 사용내역·근무현황·근무시간·근무일정·연장근무 | 각 5240 메뉴 화면 값과 같음 |
| G2 | 같은 계정 | 5240 각 근태 메뉴 화면 직원 목록 vs 챗봇 허용 직원 | 같음(넓은 경우 0) |
| G3 | 조직장 아닌 부서장 그룹원 | 메뉴 범위 직원 | 5240 메뉴 화면과 같음 |
| G4 | 부서장 그룹 + 특정 메뉴 미보유(있다면) | 그 항목 | 거절, 홈 항목은 허용 |
| G5 | 일반 팀원 | 어떤 직원이든 | 거절 |
| G6 | G1·G5를 모바일에서 | 같은 질문 | PC와 같음 |
| G7 | 관리자 화면 이벤트 로그 | G1~G6 후 | 조회마다 `hr_team_member_lookup` 1건, 데이터 내용·사번 없음 |
| G8 | 응답 시간 | 본인 vs 조직원 같은 질문 | +3초 이내 |
