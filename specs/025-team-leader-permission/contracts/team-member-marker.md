# Contract: 팀원 표시(마커) — 서버 ↔ 브리지

정본. 서버 관문(`AS/_shared/staffParams.js`·`teamMember.js`), 브리지 A(`extras/kiwibox-bridge/teamplgpt-hr-bridge.js`), 브리지 B(okrservice `widgets/client/messenger/widget/hrBridge.ts`)는 이 문서와 같아야 한다.

## 1. 형식

```
$TEAM_MEMBER:<name>|<position>|<org>
```

- 세 칸은 항상 `|`로 구분하고, 지정하지 않은 칸은 빈 문자열이다(예: `$TEAM_MEMBER:김철수||`, `$TEAM_MEMBER:김철수|과장|`, `$TEAM_MEMBER:김철수|대리|개발팀`).
- `<name>`(필수): 앞뒤 공백 제거, 연속 공백은 1칸. 길이 1~30자. `$`, `:`, `|`, 제어문자, 줄바꿈 금지.
- `<position>`·`<org>`(선택, 동명이인 구분용): 같은 정규화·금지 문자, 길이 각 0~30자.
- 서버가 만들고(handler `target_name`·`target_position`·`target_org` → `staffMarkerFor`), 브리지만 해석한다. LLM·사용자 화면에는 나타나지 않는다.

## 2. 한 요청 안의 규칙

| 규칙 | 위반 시 |
|---|---|
| 사번 키(`staffId`, `cmmSearchStaffId`, `searchStaffId`, `searchId`, `staffIdNm`)에 들어간 값은 모두 **같은 하나의 마커**다 | 서버 관문 거절 / 브리지 `bridge: staff param must be self` |
| 경로가 요구하는 사번 키(`REQUIRED_STAFF_PARAMS`)는 모두 채워져 있다(기존 규칙) | 기존과 같음 |
| 팀원 마커는 아래 §3 경로·cmd에서만 | 서버 관문 거절 / 브리지 `bridge: team member denied` |
| 실제 내부 ID(리터럴) 값은 어떤 경우에도 불가(기존 규칙) | 기존과 같음 |

## 3. 팀원 마커 허용 경로·cmd

| 경로 | cmd | 사번 키 |
|---|---|---|
| `/TAADclzVcatnList.do` | `getTAADclzVcatnList1`, `getTAADclzVcatnList2` | staffId, cmmSearchStaffId |
| `/TAAWrkTimeStatusMgr.do` | `getTAAWrkTimeStatusMgrList` | cmmSearchStaffId |
| `/Home.do` | `getHomeWorkStatusBarWidgetMap` | cmmSearchStaffId |
| `/TAADclzWorkSearchCldr.do` | `getTAADclzWorkSearchCldr` | searchId, cmmSearchStaffId |
| `/getMBLDclzWorkOtSchdul.do` | (cmd 없음) | cmmSearchStaffId |
| `/getMBLDclzWorkOtSchdulPerson.do` | (cmd 없음) | cmmSearchStaffId |

목록 밖(급여·인사·연말정산·결재·증명서·복리후생·조직도·할일, 구 `/TAADclzWorkOtSchdul.do` 등)은 팀원 마커 불가.

## 4. 서버 처리

| 상황 | 결과 |
|---|---|
| `target_name` 없음 | 기존과 동일(`$SELF_STAFF_ID`) |
| `target_name`·`target_position`·`target_org` 형식 위반 | HR 호출 없이 `OTHER_EMPLOYEE_REFUSAL` |
| `target_position`·`target_org`만 있고 `target_name` 없음 | 둘 다 무시(본인 조회) |
| 위임(브리지) 경로 | form 그대로 브리지로 |
| 서버 폴백 경로(`HR_SESSION_COOKIE`) | kiwibox 호출 없이 `OTHER_EMPLOYEE_REFUSAL` |

`OTHER_EMPLOYEE_REFUSAL` = `> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.` (변경 없음)
