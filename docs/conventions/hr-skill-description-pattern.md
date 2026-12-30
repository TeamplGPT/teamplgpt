# HR Skill `plugin.json` description 작성 표준

**버전** v1.14 (2026-12-31) · **상태** 영구 convention (archive 대상 아님)

> **v1.4 (2026-09-08): P0-2/P1-1 재설계 반영 — v1.3은 2026-08-10 시점 역추출로 현행과 불일치.**
> 2026-09-03~04에 HR skill 7종의 description이 "키워드 매핑표 + `[CRITICAL]` 반복" 방식에서 "정체성 / 의도 서술 / 경계" 구조로 전면 재작성됐고, 모든 skill에 공통인 지시(본인 기준·즉시 호출·기간 되묻기 금지·year_month 형식·required 필수·코드성 인자 선행 조회)는 description 밖 시스템 프롬프트 가드 `hrSkillChatGuard()`로 이관됐다. v1.4는 그 결과물인 실물 `plugin.json` 7종, `server/utils/chats/index.js`의 가드, `server/evals/hr-routing/` 평가 하네스에서 다시 역추출한 것이다.
> 정본은 언제나 코드다 — 문서와 코드가 어긋나면 코드를 믿고 이 문서를 고친다.

---

## §1 목적과 범위

HR agent-skill의 LLM 행태는 `handler.js`가 아니라 `plugin.json`의 description과 시스템 프롬프트 가드로 제어한다. 이 문서는 그 description을 쓰는 규칙이다.

**대상** — `server/storage/plugins/agent-skills/hr-*/plugin.json` 7종 (`hr-attendance`, `hr-personnel`, `hr-salary`, `hr-year-end-tax`, `hr-approval`, `hr-certificate`, `hr-welfare`)

**핵심 원칙 4가지**

1. **handler.js 무수정** — LLM이 언제·어떤 파라미터로 tool을 부를지는 description과 가드에서 정한다. handler.js는 호출된 뒤의 일만 한다.
2. **Multi-Layer Defense** — L1(description) + L2(시스템 프롬프트 가드) + L3(평가 하네스·E2E) 세 층을 모두 채워야 완료다. 단, L1과 L2는 **역할이 분리**돼 있다. 공통 규칙은 L2에만 쓰고, description에는 그 skill 고유의 정보만 쓴다(§2 중복 금지).
3. **키워드가 아니라 의도** — description은 "이런 단어가 나오면 이 값"이 아니라 "사용자가 무엇을 알고 싶어할 때 이 값"으로 쓴다. 단어 나열은 구어체·우회 표현에서 샌다. 평가 하네스 태그 `colloquial`/`indirect`가 이 원칙의 회귀를 잡는다.
4. **경계는 위임처까지** — 인접 skill과 겹치는 지점은 "아니다"로 끝내지 말고 "어느 skill로 가라"까지 쓴다.

v1.3까지의 키워드 매핑표(`값=설명(키워드1/키워드2/…)`) 방식과 `[CRITICAL]` 3단 + `[재강조]` 골격은 폐기한다.

---

## §2 Location 지도

description 규율은 한 곳에 있지 않다. 바꿀 때는 아래를 함께 본다.

| Location | 위치 | 역할 |
|---|---|---|
| **A** | `plugin.json` 최상위 `description` | skill 선택. "이 질문이 이 skill인가" — 정체성·의도·경계 (§3) |
| **B** | `entrypoint.params.query_type.description` | query_type 선택. 의도 서술 + 폴백 (§4) |
| **C** | `entrypoint.params.query_type.enum` + `entrypoint.required` | 값 계약. A·B에 쓴 이름과 한 글자도 달라선 안 된다. `required`는 항상 `["query_type"]` (§5.1) |
| **D** | `examples[]` | few-shot. 파라미터 전달 형태를 보여준다 (§5.4) |
| **E** | 시스템 프롬프트 가드 — 채팅 경로 `server/utils/chats/index.js::hrSkillChatGuard()`, 에이전트 경로 `server/utils/agents/aibitat/providers/ai-provider.js::hrSkillPeriodGuard()` | L2. 모든 hr- skill에 공통인 지시. `@@hr-` prefix skill이 하나라도 활성일 때만 systemPrompt 뒤에 붙는다 |

### Location E — 공통 지시는 여기 산다

채팅/query 모드(`stream.js`, `apiChatHandler.js`)의 systemPrompt는 `chatPrompt()`가 만들고, HR skill 활성 시 `hrSkillChatGuard()` 결과를 덧붙인다. 평가 하네스(`evals/hr-routing/run.js`)도 같은 `chatPrompt(null, null)`을 쓴다. 가드 본문의 블록:

| 블록 | 내용 |
|---|---|
| `[HR_DATE_CONTEXT]` | 오늘 날짜(Asia/Seoul) 주입. 상대 날짜 해석 기준 |
| `[HR_SKILL_COMMON]` 1~6·10 | ① 본인 기준 조회, 사번·이름 되묻기 금지 ② skill·query_type을 정했으면 즉시 tool 호출, 결과 추측 금지 — 앞 HR 수치의 산정 근거·내역을 다시 물어도 같은 조회를 다시 호출(specs/016 R14) ③ 기간 파라미터(year_month/cal_yy) 없으면 생략하고 즉시 호출, 연도 추론 금지 ④ year_month 전달 형식(호출 여부를 정하는 규칙이 아님을 명시. 월 없이 연도만 말하면 그 표현을 그대로 — 생략·특정 월 변환 금지, 서버가 그해 기준 조회. 연도+월이면 `YYYYMM`/`YYYY-MM`/`YYYY년 M월`, 연도 미명시 시 월 표현 그대로. 하루·주(오늘·어제·10월 15일·이번 주)는 그 표현을 `date`에 그대로, 이때 year_month 생략 — `date`가 없는 skill이면 월만(v1.11, specs/020). 결과의 '조회 기간'보다 넓게 말하지 말 것) ⑤ required 파라미터는 enum이 하나여도 항상 채움 ⑥ 코드성 파라미터(pay_item/org_cd)는 선행 조회 결과의 코드값만 사용 ⑩ 다른 직원 정보 요청(이름·사번·호칭 지칭, 팀 휴가자·생일자·남이 올린 결재 문서)은 tool 없이 거절 — 조직도(조직 구조·팀원 이름·소속·직위·직책)만 예외, 결재 대기 건수는 todo_count 허용. [ORDER]에 예외 단서 |
| `[HR_TOOL_CALL_PRIORITY]` | workspace 프롬프트의 "모호성 검사 → 되묻기" 절차보다 HR 지시와 tool description이 우선 |
| `[ORDER]` | HR 요청의 첫 액션은 tool_call |
| `[HR_SALARY_TWO_STEP]` | hr-salary는 pay_item 미확보 시 무조건 `pay_periods` 선행 |
| `[HR_VIZ_OUTPUT]` | 명시적 시각화 요청(그래프/차트/도표) 시에만 tool 결과를 ```viz JSON 블록(orgchart/workstatus/salarytrend)으로 추가 출력. 신규 조회 없음(specs/014-hr-chatbot-viz) |
| `[HR_TABLE_OUTPUT]` / `[HR_TABLE_OUTPUT_ENRICHMENT]` | tool 결과 표 소비 방식 (footer 계약과 짝) |

**중복 금지 규칙** — `[HR_SKILL_COMMON]`에 있는 문장을 description에 다시 쓰지 않는다. "사번은 필요 없습니다", "되묻지 마세요", "즉시 tool-call하세요", year_month 형식 나열은 전부 L2 소관이다. description에서는 필요할 때 `[HR_SKILL_COMMON]을 따르세요`로 **참조**만 한다(§5.2). 두 곳에 같은 규칙을 쓰면 한쪽만 고쳐지는 드리프트가 생기고, description 길이만 늘어 고유 정보가 희석된다. 유일한 허용 예외는 hr-salary 2단계 규칙이다(§4.3).

**에이전트 경로** — 2026-09-08부터 `hrSkillPeriodGuard()`도 `server/utils/hrSkillGuard.js`의 공통 블록(`[HR_SKILL_COMMON]`~`[HR_SALARY_TWO_STEP]`)을 채팅 가드와 공유한다(채팅 경로만 `[HR_TABLE_OUTPUT]`류를 덧붙임). 공통 규칙은 그 모듈에서만 고친다. 다만 하네스가 검증하는 것은 여전히 채팅 경로다.

여기에 **tool 결과 footer**가 하나 더 붙는다 — `_shared/formatTable.js`의 `ANSWER_GUIDE`. 조회 결과를 어떻게 소비할지 제어한다. 문구 정본은 `specs/012-hr-answer-quality/contracts/footer-contract.md`.

---

## §3 Location A — 최상위 description 구조

세 부분을 이 순서로 쓴다. 7종 전부 이 구조다.

```
① 정체성   본인의 {대상}을 5240 HR 시스템에서 조회하는 skill입니다 — {제공 항목 나열}.
② 의도     '{우회 발화 1}', '{우회 발화 2}', '{우회 발화 3}'처럼 {도메인 용어} 없이 묻는 경우도 포함됩니다.
           (필요 시) {이 skill을 쓰는 상황 서술}. {제공 컬럼 요약}({민감정보 제외 명시}).
③ 경계     경계: {제공하지 않는 것}. {겹치는 의도}는 {위임할 skill}을 사용하세요.
```

### ① 정체성 — 한 문장

"본인의 … 조회하는 skill입니다"로 시작해 무엇을 다루는지 한 문장으로 끝낸다. 제공 항목은 대시(—) 뒤에 나열한다. "사번은 필요 없습니다"류 공통 문장은 넣지 않는다(§2).

### ② 의도 서술 + 우회 표현 예시

핵심은 **열린 예시**다. 도메인 용어가 없는 구어체 발화를 2~3개 따옴표로 들고 "…처럼 {용어} 없이 묻는 경우도 포함됩니다"로 닫는다. 키워드를 슬래시로 나열하지 않는다.

- 예시는 실제 사용자가 할 법한 말투로 쓴다. 정규형("연차 잔여일 조회")은 examples[]가 맡으므로 여기엔 넣지 않는다.
- **평가 데이터셋(`evals/hr-routing/dataset.jsonl`)의 발화를 그대로 복사하지 않는다.** 같은 뜻을 다른 말로 쓴다(패러프레이즈). 데이터셋 발화를 description에 넣으면 하네스가 암기를 측정하게 돼 지표가 무의미해진다.
- 단일 목적 skill(§4.2)은 이 부분에 "…의 현황이 궁금할 때 사용하세요"처럼 사용 상황을 한 문장 더 둔다.

### ③ 경계 — 위임처를 명시

"경계:"로 시작한다. 두 종류를 구분해 쓴다.

| 종류 | 형태 | 예 |
|---|---|---|
| 위임 | `{의도}는 {skill}을 사용하세요` | 휴가 신청서의 결재 진행 상태 → hr-approval |
| 미제공 | `{항목}은 제공하지 않습니다` / `조회할 수 없으므로 tool을 호출하지 말고 지원하지 않는 항목이라고 안내하세요` | 경조금·의료비 지원·학자금 |

위임 대상은 skill 이름을 정확히 적는다. 가능하면 query_type까지(`hr-personnel(todo_count)`). 경계 문장은 2개 이상 skill이 같은 의도를 나눠 가질 때만 넣는다 — 기준표는 `server/evals/hr-routing/README.md`의 "모호어 분기 컨벤션"이다(§6.1).

`hr-welfare` 실물 — 미제공과 위임이 함께 있는 경우:

> 경계: 이 skill은 오직 "대출"만 다룹니다. 경조금(경조사 지원금)·의료비 지원·학자금 등 다른 복리후생 항목은 조회할 수 없으므로 그런 질문에는 이 tool을 호출하지 말고 지원하지 않는 항목이라고 안내하세요. 계좌 등 민감정보는 제공하지 않으며, 연말정산 공제는 hr-year-end-tax를 사용하세요.

### 넣지 않는 것

- 트리거 키워드 슬래시 나열 (`사용자가 A/B/C/…를 물으면`)
- `query_type 종류: …` 목록 — Location B의 일이다
- 기간 파라미터 전달 규칙 문장 — L2의 일이다
- `[CRITICAL]`, `[재강조]`, `[중복 조회 금지]` 태그

---

## §4 Location B — query_type description 구조

세 가지 형태가 있다. skill의 성격이 정한다.

### §4.1 다값형 — 의도 서술 + 폴백

query_type이 2개 이상인 skill(`hr-attendance`, `hr-personnel`, `hr-year-end-tax`, `hr-approval`). 형식은 고정이다.

```
조회 종류 (필수). 키워드가 아니라 사용자의 의도로 판단하세요:
{값1}={한글 설명} — {무엇}이 관심사일 때({보조 힌트}),
{값2}={한글 설명} — {무엇}이 관심사일 때,
…
종류가 불분명하면 {폴백 값}을 사용하세요.
```

규칙:

- 첫 문장 `조회 종류 (필수). 키워드가 아니라 사용자의 의도로 판단하세요:`는 고정이다. `(선택, 기본 …)`으로 쓰지 않는다 — required 승격(§5.1) 때문이다.
- 각 값은 `값=설명 — …가 관심사일 때` 꼴이다. 설명은 시스템 화면 이름이 아니라 사용자가 궁금해하는 것으로 쓴다. 괄호 안에 포함 항목이나 인접 값과의 구분 힌트를 짧게 둘 수 있다.
- 값이 서로 헷갈리는 짝(`annual_leave_balance` ↔ `leave_requests`, `pending` ↔ `drafted`)은 "내가 아니라 팀의", "남이 올려 내가 결재해야 하는"처럼 **차이 축**을 문장에 넣는다.
- 다른 skill로 보내야 하는 값이 있으면 괄호로 위임처를 적는다 — `todo_count=… '건수' — 몇 건인지 숫자가 관심사일 때(문서 목록·내용은 hr-approval)`.
- **폴백 문장은 필수다.** `종류가 불분명하면 X를 사용하세요.` X는 그 skill에서 가장 넓은 값(요약형·본인 기본정보형)으로 고른다. 여러 값을 아우르는 질문에 대한 지시가 필요하면 덧붙인다(`불분명하거나 여러 공제를 아우르면 summary`).
- `[CRITICAL]`, `[중복 조회 금지]`, 키워드 매핑표는 쓰지 않는다.

`hr-attendance` 실물 일부:

> annual_leave_balance=휴가 종류별 발생/사용/잔여 — 며칠 남았는지·쉴 수 있는지가 관심사일 때(연차·보상휴가·포상휴가 포함), timesheet=출퇴근 기록 — 몇 시에 출근/퇴근했는지 시각과 기록이 관심사일 때, … 종류가 불분명하면 annual_leave_balance를 사용하세요.

### §4.2 단일값형 — 항상 그 값을 전달

enum이 하나뿐인 skill(`hr-certificate`, `hr-welfare`).

```
조회 종류 (필수). 항상 '{값}'({한글 설명})을 전달하세요 — 이 skill의 유일한 값이며 절대 생략하지 마세요.
```

값이 하나라도 required에서 빼지 않는다(§5.1). 폴백 문장은 없다 — 값이 하나라 불분명할 수 없다.

### §4.3 선행 조회 의존형 — hr-salary 예외

`hr-salary`는 payslip/deductions/payslip_summary가 `pay_item`을 요구하고, `pay_item`은 `pay_periods` 결과의 CODE에서만 얻는다. 이 2단계 계약은 다음 세 곳에 **의도적으로 중복**돼 있다.

| 위치 | 문장 |
|---|---|
| Location A | `[중요] 급여명세 조회는 2단계입니다: …` |
| Location B | 각 값 뒤 `(pay_item 있을 때만 선택 가능)` + 끝에 `[CRITICAL] … 첫 호출은 예외 없이 pay_periods` |
| Location E | `[HR_SALARY_TWO_STEP]` |

이것이 §2 중복 금지의 유일한 허용 예외다. 선택 오류가 곧 API 실패(pay_item 없는 상세 호출)로 이어지고, 하네스 태그 `ambiguous`(공제·보험·연금 발화)가 이 경계를 가장 많이 시험하기 때문이다. hr-salary의 B에는 폴백 문장 대신 이 2단계 규칙이 서 있다. 새 skill이 같은 구조(코드 인자를 선행 조회에서만 얻음)를 갖게 되면 이 형태를 따르되, 문구는 hr-salary와 맞춘다.

---

## §5 파라미터·required·examples

### §5.1 required 승격 규칙

`entrypoint.required`는 **7종 모두 `["query_type"]`**이다. enum이 하나뿐인 skill도 예외가 아니다. v1.3의 "T-B는 빈 배열" 규칙은 폐기됐다. 근거는 L2 `[HR_SKILL_COMMON]` 5항("required 파라미터는 enum 값이 하나뿐이어도 생략하지 마세요")과 짝을 이루며, query_type이 빠진 호출을 handler 기본값으로 흡수하지 않고 LLM이 명시하게 만든다.

주기 파라미터(`year_month`, `cal_yy`)와 코드성 파라미터(`pay_item`, `org_cd`)는 required에 넣지 않는다 — 조건부 필수는 description으로 표현한다.

### §5.2 주기 파라미터 description

`year_month`는 5종(`hr-attendance`, `hr-personnel`, `hr-salary`, `hr-approval` + `cal_yy`를 쓰는 `hr-year-end-tax`)에 있다. 하루·주 단위 `date`는 2종(`hr-attendance`, `hr-personnel`)에 있다(v1.11). 형식은 다섯 요소로 고정이다.

```
{한글명} (선택). 사용자가 기간을 언급한 경우에만 전달하고, 없으면 생략하세요({서버 기본값} 자동 적용).
형식·되묻기 금지 규칙은 시스템 지시 [HR_SKILL_COMMON]을 따르세요.
{적용 범위 — 어떤 query_type에서 쓰이는지}
```

| 요소 | 내용 | 이유 |
|---|---|---|
| 선택 표시 | `(선택)` | required 아님 |
| 조건 | 언급한 경우에만 전달, 없으면 생략 | L2 3항의 요약 |
| 기본값 | `이번 달 자동 적용` / `최신 지원 연도 자동 적용` | 서버 기본값이 뭔지 밝힌다 |
| 위임 | `[HR_SKILL_COMMON]을 따르세요` | 형식 나열·되묻기 금지 3단은 여기 쓰지 않는다 |
| 적용 범위 | `schedule_day에서만 사용`, `payslip 계열은 pay_item으로 지급 건이 특정되므로 year_month 불요` | 안 쓰는 query_type에 붙는 걸 막는다 |

연 단위 변형(`cal_yy`)은 어휘만 바뀐다. 허용 형식(`'YYYY'` 또는 `'작년'/'재작년'`)과 **유한한 지원 범위**(`지원 연도: 2022~2025`)는 skill 고유 정보이므로 description에 쓴다. 지원 연도는 Location A에도 한 번 나온다.

전달 형식의 정본은 L2 4항이고, 서버 쪽 수용 범위는 `_shared/dateResolver.js`다 — 정확형(`YYYYMM`) 통과, 1~2자리 숫자는 월로 해석해 현재 연도 보정, 그 외 한국어 표현(`3월`, `지난달`)은 sugar-date ko 로케일로 해석, 해석 불가면 `undefined`로 서버 기본값 위임.

### §5.3 코드성 파라미터 description

`pay_item`(hr-salary), `org_cd`(hr-personnel). 세 가지를 반드시 쓴다.

1. 어느 query_type에서 필수/선택인지 — `(payslip/deductions/payslip_summary에서 필수)`, `(org_members에서 필수, org_tree에서 선택)`
2. 값의 출처 — `반드시 query_type=pay_periods 조회 결과의 코드값(CODE …)만 사용하세요`
3. 모를 때의 절차 — `모르면 먼저 … 로 조회한 뒤 그 결과의 …로 호출하세요`

"사용자에게 되묻지 말라·추측하지 말라"는 L2 6항이 담당하므로 반복하지 않는다.

### §5.3a 조회 대상 파라미터 (v1.13, specs/025 · v1.14, specs/026)

`target_name`·`target_position`·`target_org`(hr-attendance만). 주기·코드성 파라미터가 아니므로 T-A/T-B 템플릿·`[CRITICAL]`을 쓰지 않는다. 세 가지를 쓴다.

1. 언제 넣는지 — 사용자가 **이름으로 지칭한 다른 직원 한 명**의 근태·휴가(연차·휴가 잔여와 사용내역, 출퇴근, 근무현황, 근무시간, 근무일정, 연장근무 — hr-attendance 8종)를 물을 때만. 항목별 허용은 5240 부서장 근태 메뉴 권한으로 시스템(브리지)이 정한다(specs/026). 본인 질문·호칭('팀장님')·여러 사람이면 넣지 않는다.
2. 무엇을 넣는지 — 발화의 이름 그대로(호칭·직위 없이). 직위·소속은 사용자가 말했을 때만. 사번·내부 ID 추측 금지.
3. 권한 — 모델이 판단하지 않는다. 시스템(브리지, 5240 세션 기준)이 확인하고 거절 문구를 결과로 준다.

다른 HR skill에는 이 파라미터를 넣지 않는다. 엉뚱한 skill에 `target_name`이 붙어 와도 서버 가드(`server/utils/hrTargetGuard.js`)가 실행 전에 거절한다.

### §5.4 Location D — examples

- 모든 query_type 값에 최소 1건. 정규형 발화로 쓴다(우회 표현은 Location A ②가 맡는다).
- 주기 파라미터가 있는 skill은 전달 형태 4종을 넣는다.

| 형태 | 예 |
|---|---|
| 생략 | `{"query_type": "timesheet"}` |
| 월만 | `{"query_type": "timesheet", "year_month": "2"}` |
| 상대 표현 | `{"query_type": "timesheet", "year_month": "지난달"}` |
| 연월 명시 | `{"query_type": "timesheet", "year_month": "202501"}` |

- 일(day) 입도는 `date`가 있는 skill이면 `date`로 보낸다 — "2월 27일자 출퇴근 내역" → `date: "2월 27일"`(v1.11, 이전에는 `year_month: "2"`로 못 박아 하루 질문에 한 달 표가 붙었다). `date`가 없는 skill은 월만 보낸다.
- `date`가 있는 skill은 하루·주 예시를 query_type별로 1건씩 넣는다(`{"query_type": "timesheet", "date": "오늘"}`, `{"query_type": "work_status", "date": "이번 주"}`).
- 코드성 파라미터가 있으면 선행 조회 결과를 받은 뒤의 후속 발화("그 건 공제내역")와 자리표시 코드(`"20260625NN"`, `"ORG123"`)로 2단계 흐름을 보여준다.
- **eval 발화 복사 금지**는 examples에도 적용된다(§3 ②).

---

## §6 적용 현황 매트릭스

2026-09-08 기준, 2026-10-15(v1.6) hr-attendance·hr-personnel·hr-approval·hr-year-end-tax(summary 절) 갱신, 2026-10-19(v1.7) hr-attendance overtime·overtime_limit 설명 갱신. 실물 `plugin.json` 대조 결과.

| skill | ver | query_type 수 | 주기 파라미터 | 코드성 파라미터 | required | examples | B 형태 | 폴백 값 | 경계 위임처 |
|---|---|---|---|---|---|---|---|---|---|
| `hr-attendance` | 2.1.0 | 8 | `year_month`, `date` | — (조회 대상 `target_name`·`target_position`·`target_org`, §5.3a) | `query_type` | 21 | 다값형 | `annual_leave_balance` | hr-approval, hr-salary, (여러 사람 일괄 미제공 — 이름으로 지칭한 한 명은 `target_name`) |
| `hr-personnel` | 2.4.0 | 11 | `year_month`, `date` | `org_cd` | `query_type` | 17 | 다값형 | `profile` | hr-year-end-tax, hr-approval, hr-attendance(다른 직원 한 명의 근태·휴가), (다른 직원 생일·연락처 미제공) |
| `hr-salary` | 2.2.0 | 6 | `year_month` | `pay_item` | `query_type` | 8 | 선행 조회 의존형 | (2단계 규칙) | hr-year-end-tax |
| `hr-year-end-tax` | 2.1.0 | 9 | `cal_yy` | — | `query_type` | 12 | 다값형 | `summary` | hr-salary |
| `hr-approval` | 1.0.0 | 1 | `year_month` | — | `query_type` | 3 | 단일값형(`drafted`) | — | hr-personnel(pending_approval_count), hr-attendance, (남이 올린 문서 미제공) |
| `hr-certificate` | 1.0.0 | 1 | — | — | `query_type` | 4 | 단일값형 | — | (발급 신청 불가 명시) |
| `hr-welfare` | 1.0.0 | 1 | — | — | `query_type` | 4 | 단일값형 | — | hr-year-end-tax, 미지원 항목 안내 |

읽는 법 — `[CRITICAL]`은 hr-salary Location B에만 1회 있는 것이 정상이다. 다른 곳에 나타나면 회귀다. required가 빈 배열이면 회귀다. 다값형인데 폴백 문장이 없으면 회귀다.

### §6.1 경계 기준표

skill 간 경계의 정답 기준은 `server/evals/hr-routing/README.md`의 **"모호어 분기 컨벤션" 표**가 정본이다. 공제·보험·연금 / 휴가 / 결재·미결 / 교육 / 가족 / 일정 / 대출 / 급여 8개 중의어에 대해 "이런 의도면 → 이 skill.query_type"을 정해 두었고, 데이터셋 태그 `ambiguous`(18건)·`boundary`(9건)가 이를 회귀 검증한다. description의 경계 문장(§3 ③)은 이 표와 일치해야 하며, 표를 바꾸면 양쪽 skill의 description과 데이터셋 케이스를 같은 커밋에서 고친다.

---

## §7 변경 절차

### §7.1 신규 query_type — 3-Location 동시 수정

A·B·C 세 곳을 **같은 커밋에서** 고친다. 한 곳만 고치면 조용히 깨진다.

1. **Location A** — 정체성 문장의 제공 항목 나열에 추가. 인접 skill과 겹치면 경계 문장도 보강.
2. **Location B** — `값=설명 — …가 관심사일 때` 항목 추가. 헷갈리는 기존 값이 있으면 차이 축을 양쪽에 쓴다. 폴백 값이 바뀌어야 하는지 판단.
3. **Location C** — enum에 추가. A·B의 문자열과 정확히 일치.
4. **Location D** — 정규형 예시 1건 이상. 주기 파라미터를 쓰는 값이면 생략형·명시형 2건.
5. **데이터셋** — `dataset.jsonl`에 정규형 1건 + 비정규형(`colloquial`/`indirect`) 2건 이상. 경계에 걸리면 `boundary` 케이스도.
6. §6 매트릭스 갱신.

A·B·C 일치 확인:

```bash
jq -r '.entrypoint.params.query_type.enum[]' plugin.json | while read v; do
  grep -q "$v=" <(jq -r '.entrypoint.params.query_type.description' plugin.json) || echo "B 누락: $v"
done
```

### §7.2 신규 주기·코드성 파라미터 체크리스트

`*_date`, `*_month`, `*_year`, `cal_*`, `from_*`, `to_*` 계열, 또는 선행 조회에서 얻는 코드 인자를 추가할 때 전부 통과시킨다.

- [ ] description이 §5.2(주기) 또는 §5.3(코드성)의 요소를 모두 갖췄다
- [ ] 되묻기 금지·형식 나열을 description에 쓰지 않고 `[HR_SKILL_COMMON]` 참조로 대신했다
- [ ] 서버 기본값과 적용 범위(query_type)를 밝혔다
- [ ] required에 넣지 않았다(조건부 필수는 description으로)
- [ ] Location D에 4종(생략·월만·상대·연월명시) 또는 2단계 흐름을 넣었다
- [ ] L2 `[HR_SKILL_COMMON]` 3·4·6항이 새 파라미터 이름을 포괄하는지 확인했다(포괄 못 하면 가드를 고친다 — description에 보충하지 않는다)
- [ ] 데이터셋 `date` 케이스에 `params_regex`를 넣었다 — **정규식은 서버가 수용하는 형식 전체를 커버**한다(예: `2025[-년]?\s*0?1(월|$)`은 `202501`/`2025-01`/`2025년 1월`을 모두 통과). `YYYYMM` 하나만 허용하는 정규식은 정상 호출을 실패로 채점한다
- [ ] §6 매트릭스를 갱신했다

### §7.3 회귀 검증 절차

description 문구만 바꿔도 이 순서를 지킨다. **빌드 통과는 완료가 아니다.**

1. **케이스 먼저** — `dataset.jsonl`에 이번 수정이 고치려는 발화를 추가한다(운영 로그 출처면 `production` 태그, 마스킹 후).
2. **FAIL 확인** — `node evals/hr-routing/run.js --grep <id>`. 수정 전에 통과하면 케이스가 무의미하다.
3. **description 수정**
4. **경계 발화 재검증** — 수정한 skill만 보지 않는다. `--tags boundary,ambiguous`로 인접 skill 케이스를 먼저 돌린다(아래 §7.4 첫 번째 규칙).
5. **전체 2회 연속 100%** — `node evals/hr-routing/run.js`를 조건 변경 없이 두 번 연속 실행해 두 번 모두 전건 통과여야 완료다. LLM 편차 때문에 1회 통과는 우연일 수 있다.
6. 리포트는 `evals/hr-routing/reports/<timestamp>.json|.md`에 남는다. 혼동 페어가 반복되면 두 description에 경계 문장을 보강한다.

E2E(`npm run e2e:hr-skill`, `server/scripts/e2e-hr-skill/`)는 handler·파라미터 계약이 바뀌어 실제 API 호출 형태를 봐야 할 때 추가로 돌린다. 되묻기 판정(`asked`)은 거기서 한다.

### §7.4 규칙으로 승격된 교훈

2026-09-03~04 재설계 과정에서 반복 확인된 사실이다. 절차가 아니라 규칙으로 둔다.

1. **한 skill의 description 강화는 인접 skill 케이스를 빨아들인다.** 어떤 skill의 의도 서술을 넓히면 경계에 있던 발화가 그쪽으로 끌려간다. 그래서 수정 대상 skill의 케이스만 확인하고 끝내지 않는다 — 경계 발화(`boundary`·`ambiguous`)로 재검증하고, 하네스 전체를 2회 연속 100%로 닫는다.
2. **예시 작성 시 eval 발화를 그대로 복사하지 않는다.** Location A의 우회 표현 예시든 examples[]든, 데이터셋 문장을 넣으면 하네스가 일반화가 아니라 암기를 측정하게 된다. 패러프레이즈한다.
3. **`params_regex`는 서버 허용 형식 전체를 커버한다.** L2가 허용하는 여러 표기(`YYYYMM`/`YYYY-MM`/`YYYY년 M월`, 월만, 상대 표현)를 LLM이 어느 것으로 보내든 서버(`dateResolver.js`)는 받는다. 채점 정규식이 그중 하나만 인정하면 정상 동작을 실패로 기록한다.

---

## §8 알려진 드리프트

v1.4 작성 시점에 확인된 코드-문서 불일치. 고칠 때 이 문서도 함께 갱신한다.

1. ~~**에이전트 경로 가드가 구식이다**~~ — **2026-09-08 해소.** 공통 블록을 `server/utils/hrSkillGuard.js`로 추출해 `hrSkillChatGuard()`/`hrSkillPeriodGuard()`가 공유. 구 `[HR_PERIOD_PARAM_STRICT]`(skill 4종 하드코딩)와 `work_plan_weekly`/`base_date` 예시는 제거, `[EXAMPLES]`는 현행 enum(timesheet/overtime/summary)으로 교체. 에이전트 경로의 실효는 E2E(`@agent` 시나리오)로 별도 확인 필요.
2. **가드·라우터가 존재하지 않는 skill을 참조한다** — `hrSkillChatGuard()`의 `[HR_TOOL_CALL_PRIORITY]`와 `utils/chats/toolCalling/hrRouting.js`가 `hr-personnel-search`(graduates_by_region)를 다루지만 `storage/plugins/agent-skills/`에 그 skill이 없다.
3. **상위 문서들이 v1.3 용어를 쓴다** — `CLAUDE.md`/`AGENTS.md`(§3 T-B/§4 T-A, `[CRITICAL]` 3단 + `[재강조]` 필수), `HR-SKILL-GUIDE.md`(매핑표·`[CRITICAL]`·3-Location을 A=매핑표/B=param/C=examples로 설명), `WORKFLOW-GUIDE.md`, `.specify/memory/constitution.md`(§5 방식 준용)가 폐기된 템플릿을 지시한다. 이 문서의 절 번호도 바뀌었다(§3·§4는 이제 Location A·B 구조, §6이 매트릭스, §7이 변경 절차).
4. **E2E 시나리오와 하네스의 이중 체계** — `server/scripts/e2e-hr-skill/scenarios.json`(46건)과 `evals/hr-routing/dataset.jsonl`(137건)이 별도로 산다. 시나리오가 현행 description 기준으로 재점검됐는지는 이번 작성에서 대조하지 않았다.
5. **하네스 README의 태그 목록 누락** — README "데이터셋" 절의 `tags` 분류에 실제 사용 중인 `ambiguous`·`production`이 빠져 있다(같은 README의 모호어 표와 P1-4 절에는 등장).

---

## 변경 이력

### v1.13 → v1.14 (2026-12-31, specs/026-team-leader-menu-items)

| 항목 | v1.13 | v1.14 |
|---|---|---|
| 조직원 조회 허용 항목(L1 전체) | 연차·휴가 잔여, 연장근무 한도·사용·잔여(5240 홈 팀장 화면) | 근태·휴가 8종 — 항목별 허용은 5240 부서장 근태 메뉴 권한으로 브리지가 판정 |
| L2 10항 거절 예시 | '김기현 급여', '김기현 출퇴근 기록', '팀장님 연차' | '김기현 급여', '김기현 인사카드', '팀장님 연차' — 허용 질문이 된 출퇴근을 거절 예시에서 뺌(교훈 1) |
| 거절 tool "같은 사람이라도" | 출퇴근·근무시간·…·급여·인사카드 | 근태·휴가 밖의 정보(급여·인사카드·연말정산·증명서·소속 등) |
| `target_name` 사용 범위 | `annual_leave_balance`·`overtime`·`overtime_limit` | 근태·휴가 질문 전반(연말정산·급여·인사카드·결재면 호출 금지 유지) |
| 교훈 4 보강 | 원 시스템 팀장 화면 항목으로 맞춘다 | 원 시스템의 "화면"은 홈만이 아니다 — 권한그룹별 메뉴까지 본다. 메뉴 권한을 따를 때는 원 시스템이 메뉴 보유를 서버에서 검사하는지 먼저 확인한다(5240은 검사하지 않음 — 챗봇이 세션 기준으로 확인) |

### v1.12 → v1.13 (2026-12-30, specs/025-team-leader-permission)

| 항목 | v1.12 | v1.13 |
|---|---|---|
| `hr-attendance` A 정체성·경계 | "본인의 근태" / "다른 직원의 근태는 제공하지 않습니다" | "본인, 또는 이름으로 지정한 직원 한 명(target_name — 권한은 시스템이 확인)" / 여러 사람 일괄만 미제공, 이름으로 지칭한 한 명은 target_name으로 호출 |
| `hr-attendance` 파라미터 | — | `target_name`·`target_position`·`target_org` 추가(§5.3a) |
| `hr-personnel` A 경계 | "다른 직원의 생일·연락처·근태 등" 미제공 | "생일·연락처 등" 미제공 + 연차·휴가 잔여·연장근무는 hr-attendance(target_name)로 위임 — "근태"가 남아 있으면 모델이 근태 질문까지 거절함(E2E TL-03·05·07) |
| L2 시스템 지시 | 10항 = 다른 직원 정보 거절(예시 '김기현 연차') | 10항 앞에 예외(이름으로 지칭한 한 명의 연차·휴가 잔여·연장근무 → hr-attendance target_name) + 거절 예시를 '김기현 급여'로. **1항·[ORDER]는 그대로** |
| 거절 tool 설명 | 다른 직원이면 이 tool | + 예외는 연차·휴가 잔여·연장근무(5240 팀장 화면 항목) 하나뿐, 같은 사람의 출퇴근·근무시간·휴가 사용내역·급여·인사카드·연말정산·증명서·소속은 반드시 이 tool, 본인 질문에 처리자·결재자가 언급만 되면 본인 조회 |
| 교훈 1 | — | 거절 예시와 허용 예시가 같은 문장 형태면(예: '김기현 연차') 예시가 규칙을 이긴다 |
| 교훈 2 | — | 시스템 지시(L2)는 최소 변경이 안정적이다. 10·11항으로 나누거나 1항·[ORDER]에도 예외를 넣으면 @agent E2E는 21/21이었지만 무관한 라우팅이 흔들렸다(휴가 사유→결재 att-lr-03 5/5→1/5, 본인 신청서 과거절). 파일별로 HEAD를 끼워 넣어 원인 파일을 찾는다(5회 반복 측정) |
| 교훈 3 | — | 운영 위젯(채팅 경로)의 주된 제어점은 거절 tool 설명이다. 예외만 쓰면 이름이 나온 질문 전반에서 거절 tool을 덜 써 "○○ 급여"에 본인 급여 조회를 부른다 — "같은 사람이라도 그 밖의 정보는 반드시 이 tool"을 같이 쓴다 |
| 교훈 4 | — | 팀장 조회 항목은 원 시스템(5240) 팀장 화면이 보여 주는 항목으로 맞춘다 — 원 시스템이 팀장에게 안 보여 주는 정보(휴가 사유·출퇴근)를 챗봇이 보여 주면 권한 확대다 |

### v1.11 → v1.12 (2026-11-18)

| 항목 | v1.11 | v1.12 |
|---|---|---|
| `hr-attendance` A·B | 근무현황 = 지각/조퇴/결근/승인OT | 근무예외사항(출장·외근·교육) 포함 명시, 결근과 출퇴근 누락이 다른 분류임을 work_status에, timesheet·leave_requests에 위임 괄호 추가 — 운영 위젯이 출장 질문을 "조회 불가"·휴가 사용내역으로, 누락 질문을 timesheet로 보내 결근을 누락이라 답함 |
| `hr-approval` A 경계 | "내가 결재해야 할 문서"는 거절 | 남이 올린 문서의 목록·내용만 거절, 처리할 결재가 남았는지·몇 건인지는 `hr-personnel(todo_count)`로 위임 — "내가 결재할 문서 있어?"를 다른 직원 정보로 거절하던 문제 |
| `hr-personnel` B todo_count | 몇 건인지 숫자 | + 처리할 게 남았는지(내가 결재할 차례인 문서가 있는지 포함) |
| 평가 하네스 | tool 목록만 | 운영 tool 루프와 같게 `withHrRefusalTool`(다른 직원 거절·조회 없음 선택지)을 붙이고, 그 선택지 호출은 tool 미호출로 채점. `att-ts-date-02` params_regex를 서버 허용 형식(YYYYMM·월만)까지 확장(§7.4-3) |

### v1.10 → v1.11 (2026-10-23)

| 항목 | v1.10 | v1.11 |
|---|---|---|
| 신규 주기 파라미터 | — | `date`(하루·주, 선택) — `hr-attendance`(timesheet·work_status·work_calendar·overtime·overtime_limit), `hr-personnel`(schedule_day·schedule_titles). §5.2 형식, 적용 범위 명시, required 아님. 둘 다 오면 `date` 우선(서버). "오늘 출근시각"에 한 달 표가 붙던 문제(specs/020) |
| L2 `[HR_SKILL_COMMON]` 4항 | "일(day) 정보는 무시하고 월만 전달하세요" | "하루·주를 말하면 그 표현을 date에 그대로 전달하고 year_month는 생략하세요. date가 없는 skill이면 월만 전달하세요." — §7.2 "가드가 포괄 못 하면 가드를 고친다". 3항은 "year_month/cal_yy 등"이라 그대로 |
| Location D | "2월 27일자 출퇴근 내역" → `year_month: "2"` | → `date: "2월 27일"`, 하루·주 예시 4건(근태)·1건(인사) 추가 |
| `year_month` 조건 문구 | "사용자가 기간을 언급한 경우에만" | "사용자가 달·연도를 언급한 경우에만"(근태·인사) — 하루·주는 `date`로 |
| 평가 하네스 | — | `params_absent`(그 인자가 없어야 일치) 추가 — 월·연 질문에 `date`가 붙지 않는지 `boundary`로 검증 |

### v1.9 → v1.10 (2026-10-21)

| 항목 | v1.9 | v1.10 |
|---|---|---|
| 신규 query_type | — | `hr-attendance` `work_hours`(월 근무시간 — 누적 근로·월간 소정·최대 가능, specs/019). §7.1 3-Location: A 정체성 문장에 "월 근무시간", B 의도 서술 + 차이 축 두 방향("야근·연장근무 시간만 물으면 overtime" / overtime 쪽 "일한 시간 전체는 work_hours"), D examples 4형태(생략·월만·상대 표현·연월 명시 — §5.4, 연월 명시를 빼면 "2025년 9월"을 "2025년"으로 보내는 사례 2/3). `year_month` 사용 목록에 추가하고 "work_hours는 한 달 단위라 연도와 달을 함께 전달" 한 문장을 덧붙임(T-A 본문 불변) |
| 결과가 다른 조회를 포함하는 값 | — | `work_status` 설명에 "그 달 근무시간이 함께 나오므로 work_hours를 따로 부르지 마세요" — handler가 두 조회를 합쳐 주는 값은 모델이 중복 호출하지 않게 설명에 밝힌다. ⚠️ 처음 "근무시간 **표**가 함께"로 썼다가 "내 근무표 좀"(att-wc-03, work_calendar)이 work_status로 끌려갔다(2/5) — 설명에 넣는 명사가 다른 값의 우회 표현과 겹치지 않는지 본다(§7.4 규칙 1) |

### v1.8 → v1.9 (2026-10-20)

| 항목 | v1.8 | v1.9 |
|---|---|---|
| 한 질문에 두 query_type | 다값형 B는 값마다 하나의 의도만 서술 | `hr-attendance`: 연차·휴가 '현황' → `annual_leave_balance` + `leave_requests` 둘 다(5240 휴가현황 화면과 같은 구성, 사용자 결정 2026-10-20). 이런 "둘 다" 문장을 넣을 때는 양쪽 단독 의도의 경계 문장을 함께 둔다 — "며칠·몇 개 남았는지 → 잔여 하나만", "사용·신청 내역('전체 내역'처럼 넓혀도) → 사용내역 하나만". 경계 문장 없이 넣었을 때 "전체 휴가내역"(prod-att-06)·"연차몇개남음?"(att-alb-07)이 둘 다 호출로 끌려갔다(§7.4 규칙 1의 사례). @agent 경로는 업스트림 aibitat가 `parallel_tool_calls: false`라 첫 조회 뒤 답해 버려 둘 다 호출이 되지 않는다(위젯·채팅 tool 루프만 해당) |

### v1.7 → v1.8 (2026-10-19)

| 항목 | v1.7 | v1.8 |
|---|---|---|
| 표 출력 | 모델이 tool 결과 표를 다시 써서 답변 — handler의 `[응답 형식] 표 그대로` 지시에 의존 | 위젯·채팅 경로는 시스템이 표 블록을 그대로 붙인다(specs/018). description은 무변경. handler 출력 관례가 **계약**이 됐다: 모델용 지시는 `> [`로 시작하는 줄 또는 끝의 공통 `[응답 지침]` 블록으로만, 사용자에게 보일 정보 줄은 `> `(대괄호 없음). 이 관례를 어기면 지시 문구가 사용자 화면에 나간다 |

### v1.6 → v1.7 (2026-10-19)

| 항목 | v1.6 | v1.7 |
|---|---|---|
| hr-attendance `overtime`·`overtime_limit` (Location B) | `overtime`=연장근무 신청 내역, `overtime_limit`=연장근무 한도/잔여시간 — 데이터는 PC 주차별 신청 표라 한도가 없었다 | 둘 다 "연장근무 현황(한도·사용·잔여 + 날짜별 연장근무 내역)". 차이 축은 관심사(얼마나 했는지 / 더 할 수 있는지)만 남기고 "둘 다 이번 주·이번 달(또는 지정한 달·연도) 한도·사용·잔여를 돌려줍니다"를 붙였다. enum(Location C)·`year_month` 문구(T-A)·examples 무변경. 라우팅 평가 연장근무 10건 2회 모두 통과(specs/017) |
| 응답 형식 줄과 공통 응답 지침의 충돌 | — | tool 결과의 `[응답 형식]` 줄(표 그대로)과 공통 footer `[응답 지침]`(관련 행만 추려서)이 부딪히면 모델이 footer 쪽을 따라 표를 목록으로 바꾸거나 줄을 뺀다. 형식 줄에 "아래 [응답 지침]보다 우선"을 명시해도 질문이 기간을 좁히면("이번 달 연장근무") 그 기간만 답한다 — 질문 의도에 맞는 동작이라 시나리오 기대를 질문별로 나눴다(specs/017 E2E K6·K83) |

### v1.5 → v1.6 (2026-10-15)

| 항목 | v1.5 | v1.6 |
|---|---|---|
| 다른 직원 정보 | 지칭 질문 거절 규칙 없음 — "김기현 연차"에 본인 tool 호출 후 본인 값을 그 사람 것으로 답함(실사용) | `[HR_SKILL_COMMON]` 10항 + [ORDER] 단서. 조회 제거: hr-attendance `vacation_calendar`, hr-personnel `birthday`, hr-approval `pending`·`completed`·`rejected`·`referenced`(hr-approval은 단일값형 `drafted`). org_members는 이름·소속·직위·직책만. 제거 query_type은 handler가 고정 거절(L2). HR tool 결과 끝 `[본인 데이터]` 안내는 description이 아니라 실행 계층(`server/utils/hrSelfDataNotice.js`)에서 붙인다(specs/016) |
| 주의 | — | 전체 허용 위젯은 첫 응답 tool 호출이 강제된다(embed `shouldForceToolChoice`). "tool 없이 거절" 지시만으로는 그 경로를 막을 수 없다 — L2 안내가 실질 방어선 |
| 경계 회귀 | — | `birthday` 항목의 대조 문구("schedule_day 아님")가 사라지며 날짜형 일정 질문이 schedule_titles로 기운다(prod-per-04 14/20 → 2/20). 데이터셋 기대값을 둘 다 인정으로 확장(specs/016 contracts/test-expectations.md §1-1) |
| 거절 경계 + 본인 예외 짝 | — | 거절 경계를 넣을 때는 본인 정보 예외를 같은 자리에 함께 쓴다. 거절 경계만 넣으면 다른 직원이 "언급만" 된 본인 질문까지 거절한다. hr-approval: "남이 올린 문서는 호출하지 말 것" 문장만 넣었을 때 "김팀장님이 반려한 내 신청서"가 2/10이었고, "내가 올린 문서는 결재자가 언급돼도 조회" 예외를 붙여 10/10이 됐다. hr-personnel: 10항 추가 후 "우리 회사 부서가 어떻게 나뉘어 있어?"·"우리 팀장님이 누구야?"가 가끔 tool 없이 거절됐다(specs/015 최종 가드 20/20 → 37/40). "조직도·부서 구성(…팀장·부서장이 누구인지)은 이 제한의 예외" 문장으로 20/20이 됐다. 예외를 넓히면 반대쪽(생일자 명단)이 새어 나가므로, 예외가 아닌 것도 같은 자리에 적는다("생일자 명단처럼 다른 직원의 개인 정보를 모은 목록은 예외가 아닙니다" — 15/20 → 20/20). 예외 예시는 평가 발화와 다른 표현으로 쓴다(과적합 방지). 측정: specs/016 contracts/blocked-query-types.md |
| 가드 회귀를 skill 설명으로 보정 | — | 공통 가드 문장(10항)이 무관한 skill의 query_type 선택을 흔들 수 있다(hr-year-end-tax "소득공제신청 내역" summary 6/6 → 4/6). 가드를 다시 고치면 다른 회귀(EC-FILTER-03)가 나서, 해당 skill의 query_type 절을 보강했다(summary에 "공제 항목을 하나로 정하지 않은 공제(신청) 내역 전체" 추가 → 6/6) |

### v1.4 → v1.5 (2026-10-15)

| 항목 | v1.4 | v1.5 |
|---|---|---|
| `[HR_SKILL_COMMON]` 4항 | 연도 명시 시 `YYYYMM` 등 월 형식만 안내 — "올해"·"2026년"이 한 달로 수렴(생략 또는 `202601`/이번 달) | 범위 단서(인자 채우는 방법일 뿐 — 기간이 있다는 이유로 tool 호출 금지) + 연도만 말하면 그 표현 그대로 전달(반례 `'202601'` 명시) + '조회 기간'보다 넓게 말하지 말 것. 단서 없이 연도 문장만 넣으면 허용 tool 일부인 embed에서 무관한 tool 호출이 늘었다(EC-FILTER-03, specs/015 contracts/guard-rule.md). 서버 해석은 `_shared/periodResolver.js`(specs/015). description은 무수정 |

### v1.3 → v1.4 (2026-09-08)

| 항목 | v1.3 (2026-08-10) | v1.4 |
|---|---|---|
| Location A 구조 | 트리거 키워드 슬래시 나열 + `query_type 종류:` 목록 + "사번 불요"·"year_month 하나로만 전달" 문장 | 정체성 한 문장 / 의도 서술 + 우회 표현 열린 예시 / 경계(위임처 명시) |
| Location B 구조 | `[CRITICAL]` 1회 + 키워드 매핑표 `값=설명(키워드/…)` + `[중복 조회 금지]` | "키워드가 아니라 의도로 판단" + `값=설명 — …가 관심사일 때` + 폴백 문장. 단일값형은 "항상 X 전달". hr-salary만 2단계 `[CRITICAL]` 유지 |
| 템플릿 구분 | T-A(주기 파라미터 있음) / T-B(없음) | 폐기. B 형태(다값형/단일값형/선행 조회 의존형)로 대체 |
| 주기 파라미터 description | `[CRITICAL]` 3단 + 형식 3종 나열 + `[재강조]` | 선택·조건·기본값·`[HR_SKILL_COMMON]` 위임·적용 범위 5요소 |
| required | T-B는 빈 배열 | 7종 모두 `["query_type"]` |
| Location E | `ai-provider.js::hrSkillPeriodGuard()` 단독 | 채팅 경로 `utils/chats/index.js::hrSkillChatGuard()`가 정본. 공통 지시 6항 목록화. description 중복 금지 규칙 신설 |
| 경계 기준 | 문서 내 "경계 키워드" 표 5행 | `evals/hr-routing/README.md` 모호어 분기 컨벤션 8개 중의어를 정본으로 참조 |
| 회귀 검증 | E2E 시나리오(`e2e:hr-skill`) 격리→전건 | 평가 하네스 `node evals/hr-routing/run.js` 경계 태그 재검증 → 전체 2회 연속 100%. E2E는 계약 변경 시 보조 |
| 신설 규칙 | — | 인접 skill 흡수 재검증 / eval 발화 복사 금지 / `params_regex` 전체 형식 커버 |
| 드리프트 | E 예시 구식, E skill 목록 4종, `[중복 조회 금지]` 편차 | 에이전트 가드 미이관, 부재 skill 참조, 상위 문서 v1.3 용어, E2E·하네스 이중 체계, README 태그 누락 |

### v1.3 (2026-08-10)

v1.2까지 gitignore 안에서 유실된 문서를 실물 `plugin.json` 7종과 `ai-provider.js` 가드에서 역추출해 재작성. `.gitignore`에 `!docs/conventions/` 예외 추가로 추적 시작.

---

## 관련 문서

| 문서 | 내용 |
|---|---|
| `server/evals/hr-routing/README.md` | 평가 하네스 사용법, 데이터셋 형식, 모호어 분기 컨벤션(경계 정본), 운영 로그 수확 |
| `server/utils/chats/index.js` | `hrSkillChatGuard()` — L2 공통 지시 정본 |
| `server/storage/plugins/agent-skills/_shared/dateResolver.js` | 주기 파라미터 서버 수용 형식 |
| `CLAUDE.md` / `AGENTS.md` | 작업 라우팅. 트랙 2가 이 문서의 변경 절차를 게이트로 쓴다(절 번호는 §8-3 참고) |
| `.specify/memory/constitution.md` | 헌장. Multi-Layer Defense 원칙 |
| `specs/012-hr-answer-quality/contracts/footer-contract.md` | tool 결과 footer 문구 정본 |
| `HR-SKILL-GUIDE.md` | HR skill 개발·검증 인수인계 |
| `server/scripts/e2e-hr-skill/` | E2E runner·시나리오(계약 변경 시 보조 검증) |
