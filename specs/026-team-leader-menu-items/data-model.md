# Data Model: 챗봇 팀장 조회 항목 확장 (026)

저장하는 것은 감사 기록뿐이다. 판정 데이터는 요청 처리 중 브라우저 메모리에만 있고 버린다.

## 경로 항목 (PathItem) — 코드 상수, 세 곳 동일

| 필드 | 타입 | 설명 |
|---|---|---|
| path | string | kiwibox 경로 |
| cmd | string \| null | cmd 쿼리(없는 경로는 null) |
| item | string | 항목(query_type). 마커의 항목 칸과 일치해야 함 |
| home | boolean | 홈 판정(025)으로도 대상 확인 가능한가 |
| menus | string[] | 허용 PROG_CD(하나라도 보유) |

위치: 브리지 A·B `TEAM_ROUTES`(경로·cmd·항목·home·menus), 서버 `_shared/teamMember.js` `TEAM_MEMBER_ROUTES`(경로·cmd·항목 — 서버 관문도 항목이 경로와 맞는지 본다). 세 곳 동기화는 테스트로 묶는다. 값: [contracts/bridge-menu-decision.md](contracts/bridge-menu-decision.md) §1.

## 메뉴 목록 행 (MenuRow) — kiwibox 응답, 저장 안 함

`GRP_CD`, `MENU_CD`, `PROG_CD`(그 밖의 칸 무시). 보유 판정: `GRP_CD ∈ MANAGER_GROUP_CODES ∧ PROG_CD ∈ item.menus`.

## 후보 (Candidate) — 판정 중간값

`staffId`(브리지 안에서만), `staffNm`, `posNm`, `orgNm`, `source`(`home`|`menu`). STAFF_ID로 중복 제거. 되묻기 회신에는 `posNm`·`orgNm`만.

## 감사 기록 (event_logs 행)

[contracts/team-audit-log.md](contracts/team-audit-log.md). `event = "hr_team_member_lookup"`, `metadata` JSON, `userId`, `occurredAt`(기존 칼럼).

## 서버 상수 변경

- `TEAM_QUERY_TYPES`(teamMember·hrTargetGuard): 3종 → 8종.
- 마커: `$TEAM_MEMBER:이름|직위|소속|항목` — 항목 칸 추가(서버 handler가 query_type으로 채움). 025 3칸 마커는 거절(호환 없음 — 두 브리지·서버 동시 배포).
- 브리지 회신 신규 본문 `bridge: team member item denied` → `hrFetch`가 `{itemDenied: true}` 신호를 돌려주고, overtimeStatus 일자별과 work_status의 월 근무시간 동반 호출은 그 부분만 건너뜀, 그 밖은 `blocked = OTHER_EMPLOYEE_REFUSAL`.
