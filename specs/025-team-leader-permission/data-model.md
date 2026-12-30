# Data Model: 챗봇 팀장 권한 추가 (025)

저장소(DB) 변경 없음. 아래는 요청 한 번 안에서만 존재하는 값이다. 어떤 값도 저장·캐시하지 않는다.

## Target (서버, LLM 인자)

| 필드 | 규칙 |
|---|---|
| `target_name` | hr-attendance 전용 선택 인자. 정규화(앞뒤 공백 제거·연속 공백 1칸) 후 1~30자, `$`·`:`·`|`·제어문자·줄바꿈 금지 |
| `target_position` | 선택. `target_name`과 함께일 때만 의미. 같은 정규화·금지 문자, 0~30자 |
| `target_org` | 선택. `target_name`과 함께일 때만 의미. 같은 정규화·금지 문자, 0~30자 |

- 다른 skill이나 D3 3종(`annual_leave_balance`·`overtime`·`overtime_limit`) 밖 query_type에 `target_name`이 오면 거절(research R4).

## StaffMarker (서버 → 브리지, form 값)

| 값 | 뜻 |
|---|---|
| `$SELF_STAFF_ID` | 본인(기존) |
| `$TEAM_MEMBER:<name>|<position>|<org>` | 이름(+직위·소속)으로 지정한 조직원(신규). 빈 칸 허용 |

- 한 요청의 사번 칸은 모두 같은 마커. 조직원 마커는 [contracts/team-member-marker.md §3](contracts/team-member-marker.md) 경로에서만.

## ManagerCheck (브리지, 5240 `Home.do?cmd=getHomeManagerChkMap`)

| 필드 | 쓰임 |
|---|---|
| managerYn | `Y`일 때만 다음 단계. 세션 본인이 원소속·겸직 조직장인지(5240 계산) |

## ManagerOrgMemberRow (브리지, 5240 `Home.do?cmd=getHomeManagerOrgMemberList` 행)

| 필드 | 쓰임 |
|---|---|
| staffId | 치환할 내부 ID(브라우저 밖으로 안 나감) |
| staffNm | 이름 일치 판정 |
| posNm | 직위 일치(동명이인 구분)·되묻기 표시 |
| orgNm | 소속 일치(동명이인 구분)·되묻기 표시 |

- 범위: 세션 본인이 조직장인 조직(원소속·겸직)과 그 하위 조직의 원소속 재직자, 본인 제외(5240 계산). 이 목록이 조회 범위의 유일한 근거.

## TeamDecision (브리지 판정 결과)

```
요청 수신
  └─ 조직원 마커? ── 아니오 → 기존 흐름
        └─ 예 → [허용 경로?] ─ 아니오 → DENIED
                 → 팀장 여부 조회 ─ 실패 또는 managerYn≠Y → DENIED
                 → 팀장 조직원 목록 조회 ─ 실패 → DENIED
                 → 이름(+직위·소속) 일치 수: 0 → DENIED
                                            ≥2 → 직위·소속 미지정: AMBIGUOUS / 지정: AMBIGUOUS_FINAL
                                            1 → ALLOWED(대상 ID로 치환 후 실행)
```

| 결과 | 브리지 회신 body | 서버 변환 |
|---|---|---|
| ALLOWED | kiwibox 응답 원문 | 기존 렌더 + 첫 줄 `> 조회 대상: …` + TEAM_DATA_NOTICE |
| DENIED | `bridge: team member denied` | `OTHER_EMPLOYEE_REFUSAL` |
| AMBIGUOUS | `bridge: team member ambiguous [{"posNm":…,"orgNm":…}, …]` | 직위·소속 목록을 보여 주며 다시 물어 달라는 안내 |
| AMBIGUOUS_FINAL | `bridge: team member ambiguous final` | 같은 이름·직위·소속이 여러 명이라 조회 불가 안내 |
