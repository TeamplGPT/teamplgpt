# Quickstart: 챗봇 팀장 권한 추가 검증 가이드 (025)

## 0. 선행 — kiwibox 실호출 확인 (T0, research R13)

테스트 서버(ntest)에서 **팀장 계정·팀원 계정**(가능하면 본부장·겸직 조직장 계정도) 세션으로, 5240 홈 페이지의 브라우저 개발자도구 콘솔(same-origin)에서 확인한다. 값은 기록하지 말고 형태·건수만 본다.

1. 본문 없는 `POST /Home.do?cmd=getHomeManagerChkMap` → 팀장 `managerYn=Y`, 팀원 `N`. 응답 래퍼·키 형태 기록.
2. 본문 없는 `POST /Home.do?cmd=getHomeManagerOrgMemberList` → 팀장 계정: 5240 홈 연차·연장근무 카드 `⋯` → "조직정보 상세보기" 팝업의 인원과 같은 사람들인지(SC-007. 근태 차트 드롭다운은 현재 5240에서 숨김), 키 형태(`staffId`·`staffNm`·`posNm`·`orgNm`). 팀원 계정: 0행.
3. 결과를 research.md R13에 추가하고 판정 케이스 픽스처의 키 형태를 맞춘다. 가정이 틀리면 구현 중단 → 설계 재검토.

## 1. 단위·통합 테스트

```bash
# teamplgpt jest는 server/에서 돌린다(루트에서 돌리면 .worktrees/가 섞이고 STORAGE_DIR 경로 오류)
cd /Users/shin-yeji/teamplgpt/server
npx jest __tests__/storage/plugins/agent-skills/team-member.test.js __tests__/storage/plugins/agent-skills/self-staff-guard.test.js \
  __tests__/storage/plugins/agent-skills/hr-attendance-team-member.test.js __tests__/utils/hrTargetGuard.test.js \
  __tests__/utils/hrSelfDataNotice.test.js utils/chats/toolCalling/__tests__/loop.test.js __tests__/extras
npx jest   # 전체 — baseline.md의 기존 실패 목록 외 새 실패 0

cd /Users/shin-yeji/okrservice/widgets
npx jest client/messenger/widget/__tests__/hrBridge.test.ts
```

기대: 전건 PASS. 판정 케이스 TD-01~18([contracts/bridge-team-decision.md](contracts/bridge-team-decision.md))이 A·B 모두에서 같은 결과. 사본 일치 테스트 PASS.

## 2. E2E (LLM 행태, 서버 폴백)

전제: docker `anythingllm-postgres`, `NODE_OPTIONS=--dns-result-order=ipv4first yarn dev:all`(서버 :3001, development 모드).
러너도 같은 옵션으로 실행한다. 실행 중에는 `server/` 아래 파일을 바꾸지 않는다(개발 서버 재시작 → 결과 무효).

```bash
cd /Users/shin-yeji/teamplgpt
NODE_OPTIONS=--dns-result-order=ipv4first npm run e2e:hr-skill -- --tier=full --only=TL-01,…,TL-18,K69,K73,K74
NODE_OPTIONS=--dns-result-order=ipv4first npm run e2e:hr-skill -- --tier=full
NODE_OPTIONS=--dns-result-order=ipv4first npm run e2e:embed-hr-skill   # 팀원 시나리오는 invoked_tool_pattern으로 확인
```

기대:
- 다른 직원 이름 + D3 3종 질문(연차·휴가 잔여, 연장근무 한도·사용·잔여) → hr-attendance 호출, mock 호출 없음, 답 = 거절 문구(폴백은 팀원 조회 미지원). 출퇴근·휴가 사용내역·근무시간 등 그 밖의 항목 → tool 없이(또는 가드로) 거절.
- 다른 직원 급여·인사·결재 질문, 호칭만('팀장님 연차'), 팀 일괄('우리 팀 휴가자') → tool 없이 거절.
- 본인 질문 기존 시나리오 전건 PASS.

## 3. 수동 확인 (위젯 + 브리지, ntest)

| # | 계정 | 질문 | 기대 |
|---|---|---|---|
| M0 | 팀장 | 5240 홈 조직원 드롭다운 목록과 챗봇 조회 가능 인원 비교 | 정확히 일치(SC-007) |
| M1 | 팀장 | "<5240 목록의 조직원> 연차 몇 개 남았어?" | 그 조직원 연차, 첫 줄 "조회 대상: <이름>" |
| M2 | 팀장 | 3종 각각(연차 잔여·연장근무·연장근무 한도) | 모두 그 조직원 정보, 연장근무는 한도·사용·잔여만. 같은 조직원의 출퇴근·휴가 사용내역은 거절 |
| M3 | 팀장 | "<5240 목록에 없는 직원> 연차" | 거절 문구 |
| M4 | 팀장 | "<조직원> 급여명세서" | 거절 문구 |
| M4a | 본부장 | "<하위 팀 직원> 연차" | 그 직원 연차(5240과 같음) |
| M4b | 겸직 조직장 | "<겸직으로 이끄는 팀 직원> 연차" | 그 직원 연차(5240과 같음) |
| M5 | 팀원 | "<팀장 이름> 연차" | 거절 문구 |
| M6 | 팀원 | 개발자도구로 `#searchUserId`(insa.team)·브리지 `staffId`(TeamplGPT)를 팀장 ID로 바꾼 뒤 M5 | 거절 문구 |
| M7 | 팀장 | "내 연차" | 본인 연차(회귀 없음) |
| M8 | 팀장 | 연장근무 연도 질의(팀원) | 결과 + 응답 시간 측정(SC-006: 본인 같은 질의 대비 +2초 이내) |
| M9 | 팀장(팀에 동명이인 있음) | "<동명이인 이름> 연차" → 되묻기 후 "<직위> <이름> 연차" | 직위만 보이며 되묻고, 두 번째 질문에 그 사람 연차. 동명이인 팀이 없으면 단위 테스트 TD-08~08d로 대신 |

위젯 응답·개발자도구 네트워크 탭(위젯 iframe↔서버)·서버 로그에 팀원 내부 ID·사번이 없는지 확인(SC-004).
