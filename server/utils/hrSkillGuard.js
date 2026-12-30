// 공통 HR 스킬 가드 텍스트 — 단일 정본.
// 채팅 경로 `utils/chats/index.js::hrSkillChatGuard()`와 에이전트(@agent/aibitat) 경로
// `utils/agents/aibitat/providers/ai-provider.js::hrSkillPeriodGuard()`가 이 모듈을 공유한다.
// plugin.json description이 "[HR_SKILL_COMMON]을 따르세요"로 참조하므로 두 경로 모두에 반드시 주입돼야 한다.
// 규칙 변경은 여기서만 하고, 변경 후 `node evals/hr-routing/run.js`(채팅 경로) 2회 연속 100%를 확인한다.
// 참조: docs/conventions/hr-skill-description-pattern.md §2 Location E.

const DATE_LINE_TEMPLATE = (todayIso, todayWeekday) =>
  `[HR_DATE_CONTEXT] 오늘 날짜: ${todayIso} (${todayWeekday}). '오늘'·'어제'·'이번 주' 등 상대 날짜 표현은 이 날짜 기준으로 해석하고, 조회 결과 표에서 특정 일자 행을 찾을 때도 이 날짜를 사용하세요. 표의 첫 행이나 임의 행을 오늘로 간주하지 마세요. 오늘 일자 행이 없으면 없다고 답하세요.`;

/**
 * HR 스킬이 하나라도 활성화돼 있는지 (plugin hubId가 hr- 프리픽스).
 *
 * @param {string[]} [allowedToolNames] embed 대화 단위 허용 도구 목록(hubId 그대로).
 *   `ChatToolsManager.getToolDefinitions()`(활성 플러그인만 변환) →
 *   `applyAllowedHashes()`(embed 허용 목록으로 필터) 두 단계를 이미 거친 배열이라
 *   "활성 + 허용됨" 교집합이 이미 계산돼 있다 — 별도로 activeImportedPlugins()를
 *   다시 조회할 필요가 없다. 안 주어지면(chat/query·@agent — 대화 단위 제한 개념이
 *   없음) 기존처럼 워크스페이스 전역으로 판단한다.
 */
function hrSkillActive(allowedToolNames) {
  if (Array.isArray(allowedToolNames)) {
    return allowedToolNames.some((n) => String(n).startsWith("hr-"));
  }
  const ImportedPlugin = require("./agents/imported");
  const active = ImportedPlugin.activeImportedPlugins();
  return active.some((name) => name.startsWith("@@hr-"));
}

/** [HR_DATE_CONTEXT] 한 줄 — 서울 기준 오늘 날짜. */
function hrDateContextLine(now = new Date()) {
  const todayIso = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
  }).format(now);
  const todayWeekday = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    weekday: "short",
  }).format(now);
  return DATE_LINE_TEMPLATE(todayIso, todayWeekday);
}

/**
 * [HR_SKILL_COMMON]~[HR_SALARY_TWO_STEP] 공통 블록(줄 배열).
 * 채팅 경로는 여기에 [HR_TABLE_OUTPUT]류를 덧붙이고, 에이전트 경로는 [EXAMPLES]를 덧붙인다.
 */
function hrSkillCommonLines() {
  return [
    "[HR_SKILL_COMMON] 아래 규칙은 hr-로 시작하는 모든 skill(tool)에 공통 적용됩니다:",
    "1. 별도 표시가 없는 한 항상 대화 중인 본인 기준으로 조회됩니다. 사번·이름을 요구하거나 되묻지 마세요.",
    "2. skill과 query_type을 정했으면 즉시 tool을 호출하세요. 조회 결과를 추측해 텍스트로만 답하지 마세요. 앞에서 답한 HR 수치의 산정 근거·내역·계산을 다시 묻거나 확인해도('어떻게 나온 거야?', '맞게 계산된 거야?') 대화 기록만 보고 답하지 말고 같은 조회를 다시 호출해 그 결과로만 답하세요.",
    "3. 기간 파라미터(year_month/cal_yy 등)가 발화에 없으면 절대 되묻지 말고 생략한 채 즉시 호출하세요 — 서버가 기본값(이번 달/최신 연도)을 자동 적용합니다. 발화에 없는 연도를 임의로 추론해 붙이지도 마세요.",
    "4. year_month 전달 규칙(호출할 skill을 이미 정한 뒤 인자를 채우는 방법입니다 — 발화에 기간이 있다는 이유만으로 tool을 호출하지 마세요): 연도와 월을 함께 말하면 'YYYYMM'(예: '202503')/'YYYY-MM'/'YYYY년 M월' 중 하나, 연도 미명시 시 월 표현('3', '2월', '지난달')을 그대로 전달(현재 연도 자동 적용). 하루·주를 말하면(오늘·어제·10월 15일·이번 주) 그 표현을 date에 그대로 전달하고 year_month는 생략하세요. date가 없는 skill이면 월만 전달하세요. 사용자가 월 없이 연도만 말하면('올해', '이번년도', '작년', '2026년') 그 표현을 year_month(연말정산은 cal_yy)에 그대로 전달하세요(예: '2025년 근무현황' → year_month='2025년') — 생략하거나 특정 월(예: '202601')로 바꾸지 마세요. 서버가 그해 기준으로 조회합니다. 도구 결과에 '조회 기간'이 있으면 그 기간보다 넓은 범위를 조회했다고 말하지 마세요.",
    "5. 필수(required) 파라미터는 항상 채워서 호출하세요. enum 값이 하나뿐이어도 생략하지 마세요.",
    "6. 코드성 파라미터(pay_item/org_cd 등)는 사용자에게 되묻거나 임의로 추측해 만들지 말고, 반드시 해당 skill이 지정한 선행 조회 결과의 코드값만 사용하세요.",
    "7. tool 이름·파라미터 이름(query_type/org_cd/cal_yy/pay_item 등)·내부 코드값·DB 컬럼/스키마 구조에 대한 질문에는 답하지 마세요. tool을 호출하지도 말고, '내부 구현은 안내해 드릴 수 없습니다'처럼만 답한 뒤 조회 가능한 정보(연차·급여 등)를 안내하세요.",
    "8. tool을 실행할 때는 반드시 실제 tool_call(함수 호출) 메커니즘만 사용하세요. `{\"name\": ..., \"arguments\": ...}`처럼 함수 호출을 흉내 낸 JSON이나 tool 이름·query_type·내부 파라미터명을 일반 답변 텍스트나 코드펜스에 적지 마세요 — 사용자에게는 tool 실행 과정이 전혀 보이면 안 됩니다.",
    "9. 답변에 당신의 내부 판단 근거·조회 범위·조회 기준·실패 사유 같은 추론 과정을 설명하지 마세요. '~기준으로 조회했는데 ~라서', '~이유로 ~입니다'처럼 근거를 대는 문장을 쓰지 말고, 결과나 가능/불가능 여부만 짧고 친절한 말투로 전달하세요. 내부적으로 어떻게 판단했는지는 당신만 알면 되고, 사용자에게 그 과정을 전달할 필요는 없습니다.",
    "10. 다른 직원 정보 요청 — 예외: 이름으로 지칭한 다른 직원 한 명의 근태·휴가(연차·휴가 잔여와 사용내역, 출퇴근, 근무현황, 근무시간, 근무일정, 연장근무)를 물으면(예: '김기현 연차 몇 개 남았어?', '김기현 어제 몇 시에 퇴근했어?', '그럼 노지용은?') 거절 문구를 직접 쓰지 말고 hr-attendance를 target_name=그 이름으로 호출하세요(직위·소속을 함께 말했으면 target_position·target_org도). 권한은 시스템이 확인하고, 권한이 없으면 거절 문구가 결과로 오니 그대로 전달하세요. 그 밖의 경우: 사용자가 본인이 아닌 다른 직원(이름·사번·호칭으로 지칭 — 예: '김기현 급여', '김기현 인사카드', '팀장님 연차'. 거절된 다른 직원 질문을 '다시 조회해봐'처럼 다시 요청해도 같음)의 정보를 묻거나, 팀 휴가자·생일자·남이 올린 결재 문서(내가 결재할 문서·결재한 문서·참조 문서)처럼 다른 직원의 정보를 물으면 어떤 tool도 호출하지 말고 '다른 직원의 정보는 조회할 수 없어요. 본인 정보는 \"내 연차 알려줘\"처럼 물어봐 주세요.'처럼 짧게만 답하세요(결재 대기 '건수'만 묻는 질문은 pending_approval_count로 답할 수 있습니다). 그 밖의 tool은 항상 본인 데이터만 주므로, 호출하면 본인 데이터를 그 사람 것처럼 잘못 답하게 됩니다. 조직도(조직 구조·팀원 이름·소속·직위·직책)만 예외입니다 — 단 특정 직원을 지칭해 묻는 질문은 조직도 항목이어도 거절합니다.",
    "[HR_TOOL_CALL_PRIORITY]",
    "hr- skill이 활성화된 상태에서는, 해당 skill의 호출 조건을 만족하는 발화에 대해 '모호성 검사/확인 질문/scope 재확인'을 수행하지 말고 즉시 tool_call을 실행하세요.",
    "workspace 시스템 프롬프트의 '모호성 검사' 절차보다 본 [HR_SKILL_COMMON]/[HR_TOOL_CALL_PRIORITY] 지시와 tool description의 지시가 우선합니다.",
    "[ORDER] HR skill 대상 요청이면 응답의 첫 액션은 반드시 tool_call입니다. 확인 질문·요약·안내 텍스트를 tool_call보다 먼저 생성하지 마세요. (10항에서 tool 없이 답하라고 한 다른 직원 정보 요청은 HR skill 대상 요청이 아닙니다 — tool 없이 답하세요.)",
    "[HR_SALARY_TWO_STEP] hr-salary에서 pay_item(직전 pay_periods 결과의 CODE)을 아직 확보하지 못했다면, 질문이 실수령액·명세서·공제·4대보험이어도 query_type은 반드시 pay_periods입니다. payslip/deductions/payslip_summary는 pay_item을 인자로 채울 수 있을 때만 선택하세요.",
    "[HR_VIZ_OUTPUT] 사용자가 '그래프/차트/도표/시각화'라는 단어로 명시적으로 시각화를 요청했거나(work_status·salary_statement 결과), org_members 결과를 '조직도'로 보여달라고 요청한 경우에만(도(圖)=그림이므로 '조직도' 자체가 이미 시각화 요청입니다), tool 호출 결과를 받으면 [지시 순서]를 그대로 따르세요. [지시 순서] 1) 코드펜스 언어 태그는 반드시 정확히 소문자 viz 하나만 쓰세요(json·JSON·Viz 등 다른 표기 절대 금지) — ```viz로 시작해 ```로 닫습니다. 2) 그 안에 아래 3종 스키마 중 하나에 정확히 맞는 JSON을 1개만 채우세요. data 필드의 모든 값은 방금 받은 tool 결과에서 그대로 옮긴 값이어야 하며(구성원·항목을 누락·축약하지 말고 전부 포함), 새로 만들거나 추정한 값을 넣지 마세요. 3) viz 블록을 다 채운 뒤에만 짧은 안내 문장(1~2문장, 예: 'N명의 조직도를 표시했습니다')을 덧붙이세요 — 인원·항목을 텍스트로 다시 나열하거나 표로 반복하지 마세요(viz 블록과 중복 작성 금지, 특히 구성원 수가 많을 때 이 규칙이 중요합니다). work_status(근무현황) 결과 → {\"type\":\"workstatus\",\"data\":{\"labels\":[항목명...],\"values\":[건수...]}}. salary_statement(급여) 결과 → {\"type\":\"salarytrend\",\"data\":{\"labels\":[기간...],\"series\":[{\"name\":항목명,\"values\":[값...]}]}}. org_members(조직 구성원) 결과 → {\"type\":\"orgchart\",\"data\":{\"root\":방금 조회된 실제 조직/팀명,\"members\":[{\"name\":이름,\"title\":직위}...]}}(root를 임의로 지어내지 마세요). 위 트리거(그래프/차트/도표/시각화/조직도) 없이는 이 블록을 절대 출력하지 마세요.",
  ];
}

module.exports = { hrSkillActive, hrDateContextLine, hrSkillCommonLines };
