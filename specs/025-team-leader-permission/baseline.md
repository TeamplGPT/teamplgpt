# Baseline (T002) — 구현 전 테스트 상태 (2026-12-30)

이후 "새 실패 0" 비교 기준. 실행 위치에 주의 — teamplgpt jest는 `server/`에서 돌린다(`server/jest.config.js`, 루트에서 돌리면 `.worktrees/`까지 섞이고 STORAGE_DIR 경로 오류가 난다).

## teamplgpt jest (`cd server && npx jest`)

- Suites 실패 14 / Tests 실패 113 / 통과 2107
- 실패 스위트(모두 이번 기능과 무관한 기존 실패):

| 실패 수 | 스위트 | 원인 |
|---|---|---|
| 23 | `__tests__/e2e/hybrid-search.e2e.test.js` | Postgres :5432 미기동 |
| 19 | `__tests__/storage/plugins/agent-skills/hr-personnel-search-handler.test.js` | `hr-personnel-search` skill 없음 |
| 0(실행 실패) | `__tests__/storage/plugins/agent-skills/plugin-json-schema.test.js` | 같은 이유(plugin.json 없음) |
| 2 | `__tests__/storage/plugins/agent-skills/work-hours.test.js` | 기대값 불일치(기존) |
| 1 | `__tests__/models/workspaceLlmMessageLogs.test.js` | 기존 |
| 4 | `__tests__/storage/plugins/agent-skills/period-golden.test.js` | 스냅샷(기존) |
| 9 | `__tests__/storage/plugins/agent-skills/period-golden-extra.test.js` | 스냅샷(기존) |
| 6 | `__tests__/storage/plugins/agent-skills/hr-api-mock.integration.test.js` | 옛 REST mock 기준 테스트 |
| 14 | `__tests__/storage/plugins/agent-skills/hr-salary-handler.test.js` | 옛 REST(fetch emp_no) 기준 테스트 |
| 16 | `__tests__/storage/plugins/agent-skills/hr-attendance-handler.test.js` | 옛 REST(fetch emp_no) 기준 테스트 |
| 19 | `__tests__/storage/plugins/agent-skills/hr-year-end-tax-handler.test.js` | 옛 REST 기준 테스트 |
| 0(실행 실패) | `storage/plugins/agent-skills/_shared/__tests__/hrSession.test.js`, `dateResolver.test.js`, `agent-skills-backup/.../dateResolver.test.js` | `node:test` 형식이라 jest에서 "테스트 없음" — `node --test`로 따로 돌린다 |

## `_shared` node:test (`cd server/storage/plugins/agent-skills && node --test _shared/__tests__/`)

- 30건 중 29 통과, 1 실패: `dateResolver.test.js` "'25년 1월'(2자리 연도) → undefined" (기존)

## okrservice jest (`cd okrservice/widgets && npx jest`)

- Suites 47/47, Tests 507/507 통과

## E2E

- 서버(:3001) 미기동 상태라 미측정. E2E 시나리오 추가(T015 등) 전에 서버를 띄우고 `--tier=full`을 한 번 돌려 여기에 추가한다.

## 최종 회귀 (T050, 2026-12-30 — spec D3 3종 범위 반영 후)

| 항목 | 결과 | 판정 |
|---|---|---|
| teamplgpt jest 전체 | 2,304 통과 / 113 실패 (기준선 113) | 새 실패 0 |
| okrservice 브리지 테스트 | 96 통과 | — |
| 라우팅 평가 전체 | 192/199 (96.5%) | 실패는 모두 기존(oth-06 9/10, ctl-apr-02 7/10, oth-04 5/5, att-lr-03 4/5) |
| @agent E2E 핵심(TL-01~18·K69·K73·K74·K89) | 22/22, 2회 연속 | PASS |
| @agent E2E `--tier=full` | 147/156 (run `2026-12-30T12-34-02-992`) | TL-01~18 전건 PASS. 실패 9건 아래 |
| 위젯 E2E 전체 | 105/105 | PASS |

`--tier=full` 실패 9건 격리 재실행(2회 + A/B 5회):
- K15·Q7·K66·K75·K76 — 재실행 전건 PASS(단발 흔들림)
- K92(3건) — HEAD에서도 실패하는 기존 실패(다음 달 근무시간 미래 월 처리)
- KB48("내 사원카드") — profile vs profile_detail 라우팅 흔들림. 현재 3/5, **HEAD hr-personnel 설명으로 바꿔도 3/5** → 이번 변경과 무관
- K78 — tool·인자는 맞고 답 문구만 기대 패턴 밖("야근이 없었습니다"). 4/5·5/5, 본인 경로라 변경 영향 없음

