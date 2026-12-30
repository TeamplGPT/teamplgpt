# Implementation Plan: 챗봇 팀장 조회 항목 확장 — 5240 근태 메뉴 권한 기준

**Branch**: `feature/skill-modify-hrchat-merge` (teamplgpt) · okrservice 같은 기능 브랜치 | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/026-team-leader-menu-items/spec.md` · 선행: `specs/025-team-leader-permission`

## Summary

025(홈 팀장 목록 + 홈 항목)에 **메뉴 판정**을 더한다. 브리지는 요청마다 ① 세션 기준 "내 메뉴 목록"에서 부서장 그룹 메뉴 보유를 확인하고 ② 그 메뉴 코드로 5240 "볼 수 있는 직원 목록"(월별근무시간현황 조회 — 메뉴 코드를 요청 값으로 받아 5240 권한 함수로 거름, 세션 미변경)을 받아 ③ 그 안에서만 이름을 내부 ID로 바꾼다. 홈 항목은 025 홈 판정과 메뉴 판정의 합집합, 메뉴 항목은 메뉴 판정만([research R6](research.md)). 서버는 허용 query_type을 8종으로 되돌리고(최종 허용은 브리지), 연장근무 일자별은 브리지가 경로 단위로 막으면 한도만 낸다. 조직원 조회마다 감사 기록을 남긴다.

## Technical Context

**Language/Version**: JavaScript(Node — server·agent-skills), 브라우저 ES5 IIFE(브리지 A), TypeScript→ES5(okrservice 브리지 B)

**Primary Dependencies**: 025 모듈(`_shared/teamMember`, `staffParams`, `hrSession`, `overtimeStatus`, `utils/hrTargetGuard`, `hrSelfDataNotice`, `hrSkillGuard`, `toolCalling/loop.js`, `agents/imported.js`), 기존 `models/eventLogs.js`. 신규 외부 의존성 없음

**Storage**: 감사 기록만 기존 `event_logs` 테이블(신규 테이블·마이그레이션 없음). 판정 결과 저장·캐시 금지

**Testing**: jest(브리지 A vm, `hrHandlerHarness`, 가드·안내문·loop), okrservice jest(브리지 B), 공유 판정 케이스 JSON(026 케이스 추가), E2E @agent·embed, 라우팅 평가

**Target Platform**: 위젯 챗봇(embed + 브리지). 나머지 모드는 거절 경로 + 감사 기록

**Project Type**: HR agent-skill + 서버 utils + 웹 위젯 브리지 2종

**Performance Goals**: 메뉴 항목 응답이 본인 같은 질문 대비 +3초 이내(SC-006). 판정 조회: 메뉴 목록 2(병렬) + 범위 1~2 (+홈 항목이면 홈 2)

**Constraints**: kiwibox 무수정 · 판정 요청마다(캐시 금지) · 범위 조회에는 보유 확인된 부서장 그룹 메뉴 코드만 · 내부 ID 브라우저 밖 비노출 · 브리지 A ES5 · 거절 문구 불변 · 업스트림 최소 diff

**Scale/Scope**: TeamplGPT — 브리지 A·케이스 JSON·README, `_shared/teamMember.js`(경로표), `hrSession.js`(item denied 처리), `overtimeStatus.js`·hr-attendance handler(limitOnly 조건화), `hrTargetGuard.js`, L1 3곳, 감사 기록(신규 `utils/hrTeamAudit.js` + loop.js·imported.js 연결), 테스트·E2E. okrservice — hrBridge.ts·테스트·케이스 사본

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 판정 | 비고 |
|---|---|---|
| I. 최소 범위·업스트림 발산 최소화 | 통과 | 025가 만든 fork 파일 확장. 감사 기록은 기존 EventLogs 재사용, 신규 로직은 신규 파일 `utils/hrTeamAudit.js`. upstream 파일 `loop.js`·`imported.js`는 025 훅 지점에 한 줄 추가 |
| II. 스펙 비례 | 통과 | 트랙 6 — spec·clarify 승인(2026-12-30), plan 후 tasks·analyze |
| III. E2E-First | 준수 | 025에서 "범위 밖"으로 바꾼 TL 시나리오(출퇴근·사용내역 등)를 다시 "hr-attendance 호출"로 기대값 변경 → FAIL 확인 → L1 수정 → 전건 PASS |
| IV. Description-Driven·Multi-Layer | 준수(025 예외 유지) | L1 문구 확대, L2 서버 가드 8종 + 브리지 메뉴 판정, L3 E2E·판정 케이스. handler 수정은 limitOnly 조건화 1곳(025 Complexity Tracking 연장) |
| V. 3-Mode 일관성 | 준수 | research R10 — embed만 허용, 나머지 거절 + 감사 기록. @agent·embed E2E 모두 |
| VI. Conventional Commits | 준수 예정 | scope `team-leader-menu-items`, 요청 시에만 |
| VII. i18n | 해당 없음 | UI 문자열 없음 |
| Convention(HR description) | 준수 | 새 파라미터·query_type 없음. §5.3a 허용 항목 문구 갱신, §6.2 회귀 절차 |
| 보안(사용자 규칙) | 준수 | 세션 기준 판정만, fail-closed, 메뉴 보유 확인 후에만 범위 조회, 내부 ID 비노출, 감사 기록, 완료 전 보안 리뷰 |

Phase 1 후 재확인: 범위 조회에 `ActiveMenuCd`(브리지가 만든 값)를 넣는 것은 "판정 요청에 사용자 영향 값 금지"(025 FR-016)와 충돌하지 않는다 — 값의 출처가 세션 기준 메뉴 목록이다. 통과.

## Project Structure

### Documentation (this feature)

```text
specs/026-team-leader-menu-items/
├── spec.md
├── plan.md                          # 이 파일
├── research.md                      # R1~R12
├── data-model.md
├── quickstart.md                    # T0 실측·테스트·E2E·수동 확인
├── contracts/
│   ├── bridge-menu-decision.md      # 경로표·판정 흐름·회신 본문·케이스 MD-*
│   └── team-audit-log.md            # 감사 기록 이벤트 계약
├── checklists/requirements.md
└── tasks.md                         # /speckit-tasks
```

### Source Code

```text
teamplgpt/
├── extras/kiwibox-bridge/
│   ├── teamplgpt-hr-bridge.js               # 메뉴 판정·범위 조회·후보 합집합, item denied
│   ├── team-decision-cases.json             # MD-* 케이스 추가(025 TD-* 기대값 일부 변경)
│   └── README.md
├── server/storage/plugins/agent-skills/
│   ├── _shared/teamMember.js                # 경로표, TEAM_QUERY_TYPES 8종, 마커 항목 칸
│   ├── _shared/hrSession.js                 # item denied → 경로 거절 신호
│   ├── _shared/overtimeStatus.js            # 일자별 거절 시 한도만
│   ├── _shared/workHours.js                 # work_status 동반 월 근무시간 item denied 시 생략
│   ├── hr-attendance/handler.js             # 팀원 limitOnly 고정 해제(조건화)
│   ├── hr-attendance/plugin.json            # L1
│   └── hr-personnel/plugin.json             # L1 경계 문장
├── server/utils/
│   ├── hrTargetGuard.js                     # 8종
│   ├── hrTeamAudit.js                       # 신규 — 감사 기록
│   ├── hrSkillGuard.js                      # 10항 문구
│   ├── hrSelfDataNotice.js                  # 거절 tool 설명
│   └── chats/toolCalling/loop.js            # 감사 기록 연결(1줄)
├── server/utils/agents/imported.js          # 감사 기록 연결(1줄)
├── server/__tests__/...                     # 브리지·가드·감사·handler 테스트
└── server/scripts/e2e-*/scenarios.json      # TL·EC 기대값 갱신 + 신규
okrservice/widgets/client/messenger/widget/
├── hrBridge.ts                              # 브리지 A와 같은 판정
└── __tests__/team-decision-cases.json, hrBridge.team.test.ts
```

**Structure Decision**: 025 파일 구조 그대로 확장. 신규 파일은 `utils/hrTeamAudit.js` 하나.

## 구현 순서 (tasks의 뼈대)

1. **T0 실측(팀원 계정으로 가능한 것)**: `getSubLowMenuList` menu01·menu02 응답 형태·GRP_CD, 범위 조회 응답 형태(팀원 계정은 부서장 메뉴가 없으므로 0건 확인 + 본인 직원 메뉴 코드로 형태 확인). 결과를 research R13에 기록.
2. **판정 케이스 먼저(RED)**: `team-decision-cases.json`에 MD-* 추가 — 메뉴 보유/미보유, 그룹 불일치(인사 그룹만 보유), 범위 밖, 홈∪메뉴 합집합, 조직장 아닌 부서장, 지난달 재조회, 메뉴 목록·범위 조회 실패·HTML, item denied(일자별), ActiveMenuCd에 사용자 값 유입 시도. 두 브리지 테스트 FAIL 확인.
3. **브리지 A·B 구현(GREEN)** → 판정 케이스 전건 PASS, 025 케이스 회귀 확인(TD-02a~f 기대값을 메뉴 판정으로 변경).
4. **서버**: 경로표·가드 8종, item denied 처리, overtime 조건화(하네스 테스트 먼저).
5. **감사 기록**: `hrTeamAudit` 단위 테스트 먼저 → loop.js·imported.js 연결 → 결과 분류·내용 미기록 테스트.
6. **L3 먼저 → L1**: E2E TL·EC 기대값 갱신(출퇴근·사용내역 등 → hr-attendance 호출) + 라우팅 평가 → FAIL 확인 → L1 문구 → 전건 PASS(025 측정 절차·교훈 적용).
7. **회귀·리뷰**: jest 양 저장소, E2E 전체, 라우팅 전체, 보안 리뷰(FR-015), 코드 리뷰, 문서(Convention·README·kiwibox 이슈).
8. **출시 게이트**: quickstart §3 수동 확인(D11 — 팀장·메뉴 미보유 팀장·조직장 아닌 부서장 그룹원, PC·모바일).

## 사용자 확인이 필요한 plan 결정 (spec과 다른 점)

| # | 내용 | 이유 |
|---|---|---|
| P1 (승인 2026-12-30) | 항목별 권한 확인 — 서버가 조직원 표시에 항목(query_type)을 넣고, 브리지는 (경로, cmd, 항목)마다 메뉴를 확인. 출퇴근 = 출근현황·근태현황·근태내역조회, 근무현황 = 근태현황·근태내역조회, 근무현황의 월 근무시간 동반 = 월별근무시간현황(없으면 그 부분만 생략) | 사용자 "옵션별로 권한 체크". 마커 문법 변경(항목 칸 추가) |
| P2 (승인 2026-12-30, A) | 메뉴 범위에 없으면(그 달·지난달 근무 기록 없음) 그 메뉴를 가진 조직장에 한해 홈 팀장 목록에서 보완 | 5240은 직원 검색 팝업으로 기록 없는 직원도 보여 준다. 조직장 아닌 부서장 그룹원은 보완 불가(좁은 쪽, spec D9) |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| handler.js 수정(헌장 IV 무수정 원칙) — 025 예외 연장 | 팀원 연장근무를 일자별까지 요청하고 브리지 판정에 따라 한도만으로 떨어지게 하는 것은 파라미터 계약·결과 구성(L2)이지 LLM 행태 제어가 아니다 | description만으로는 브리지 판정 결과를 반영할 수 없다 |
| upstream `loop.js`·`imported.js` 1줄씩 | 감사 기록은 tool 실행 지점에서만 결과를 안다 | 브리지 기록은 서버 밖이라 관리자가 볼 수 없고, handler 기록은 거절 가드(실행 전 거절)를 놓친다 |
