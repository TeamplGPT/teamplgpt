# Contract: 조직원 조회 감사 기록 (spec FR-018)

## 이벤트

`EventLogs.logEvent("hr_team_member_lookup", metadata, userId)` — 기존 `server/models/eventLogs.js`, 신규 테이블 없음.

| metadata 키 | 값 | 비고 |
|---|---|---|
| `targetName` | 문자열(≤30) | tool 인자 `target_name` 정리값 |
| `targetPosition` | 문자열 또는 없음 | |
| `targetOrg` | 문자열 또는 없음 | |
| `skill` | skill id(소문자) | 가드 거절된 다른 skill도 기록 |
| `queryType` | query_type | |
| `outcome` | `allowed` \| `denied` \| `ambiguous` \| `ambiguous_final` \| `error` | 아래 분류 |
| `mode` | `embed` \| `chat` \| `agent` | |
| `requester` | embed: 위젯 세션 ID(`ClientToolBroker.sessionId`) · chat: 사용자 ID(`llmOptions.user.id`) · agent: null | 5240 사번·내부 ID 금지 |
| `workspace` | (현재 미기록 — 향후) | |

`userId`: 로그인 사용자 ID(있으면), embed는 null.

## outcome 분류 (tool 결과 문자열 기준)

| 결과 | outcome |
|---|---|
| `OTHER_EMPLOYEE_REFUSAL`과 같음(가드·브리지 거절) | `denied` |
| `> ⚠️ 같은 이름의 조직원이 N명` 으로 시작 | `ambiguous` |
| `> ⚠️ 같은 이름·직위·소속의` 로 시작 | `ambiguous_final` |
| 그 밖의 `> ⚠️`(세션 만료·오류) | `error` |
| 그 밖(표·`> 조회 대상:` 첫 줄) | `allowed` |

## 금지

- 결과 본문, 날짜·시간·사유 등 데이터 내용
- 내부 ID·사번(브리지만 안다 — 서버에는 원래 없음)
- 기록 실패로 조회를 막거나 지연시키지 않는다(try/catch, 로그만)

## 기록 위치

- 채팅·위젯: `server/utils/chats/toolCalling/loop.js` `runToolCalls`(가드 거절·실행 결과 모두)
- @agent: `server/utils/hrSelfDataNotice.js` `wrapHrRuntime`
- 저장: `server/utils/hrTeamAudit.js` `recordTeamLookup`(기다리지 않음, 실패 삼킴)

## 기록 조건

tool 인자에 `target_name`이 있는 HR tool 호출(`hasTargetName`). 가드가 실행 전에 거절한 경우도 기록한다.
