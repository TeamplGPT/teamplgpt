/**
 * HR tool 조회 대상 가드 (specs/025 research R4).
 *
 * 조직원 조회는 hr-attendance의 근태·휴가 8종에서만 조회 대상(target_name·target_position·target_org)을 받는다
 * (specs/026 — 항목별 최종 허용은 브리지가 5240 메뉴 권한으로 판정). 다른 HR skill handler는 이 인자를 모르고
 * 무시해 로그인한 **본인** 데이터를 돌려준다 — LLM이 "김철수 급여"에 hr-salary를 대상과 함께 부르면 본인 급여를
 * 김철수 것처럼 답하게 된다. 그래서 tool을 실행하기 전에 막고 기존 거절 문구를 결과로 준다.
 *
 * 이 가드는 skill·query_type·인자 이름만 본다. 이름 형식(금지 문자·길이) 검증은 hr-attendance handler
 * (_shared/teamMember.js resolveTarget)가 한다. 플러그인 폴더는 운영에서 리포 밖(STORAGE_DIR)일 수 있어
 * plugin 코드를 require하지 않는다.
 */
const path = require("path");

// skill handler(_shared/otherEmployee.js)·utils/hrSelfDataNotice.js와 같은 문구 — 테스트로 묶는다
// (hrSelfDataNotice가 이 모듈을 require하므로 순환을 피해 여기 둔다)
const OTHER_EMPLOYEE_REFUSAL =
  '> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.';

const TEAM_SKILL = "hr-attendance";
// 팀원 조회를 허용하는 query_type — _shared/teamMember.js TEAM_QUERY_TYPES와 같다(테스트로 묶음, specs/026)
const TEAM_QUERY_TYPES = Object.freeze(
  new Set([
    "annual_leave_balance",
    "leave_requests",
    "timesheet",
    "work_status",
    "work_hours",
    "work_calendar",
    "overtime",
    "overtime_limit",
  ])
);
// hr-attendance의 정식 조회 대상 인자
const TARGET_KEYS = Object.freeze(new Set(["target_name", "target_position", "target_org"]));
// 사람을 가리키는 듯한 인자 이름 — 정식 인자가 아닌데 이런 키에 값이 오면 다른 직원 지칭으로 보고 거절(보안 리뷰 L-1).
// 기존 HR 파라미터(query_type·year_month·date·org_cd·pay_item·cal_yy)와 겹치지 않는다 — 테스트가 고정한다.
const PERSON_KEY_RE = /target|employee|staff|emp|member|person|name|사번|이름|직원|성명/i;

// 대소문자를 구분하지 않는 파일시스템에선 "HR-SALARY"도 같은 skill을 불러온다 — 소문자로 비교(보안 리뷰 L-1)
function skillIdOf(toolName) {
  if (typeof toolName !== "string") return undefined;
  return path.basename(path.normalize(toolName.trim()).replace(/[\\/]+$/, "")).toLowerCase();
}

/** tool 인자(객체 또는 JSON 문자열) → 객체. 깨진 JSON은 빈 객체 */
function argsObject(args) {
  if (args && typeof args === "object") return args;
  if (typeof args !== "string") return {};
  try {
    const parsed = JSON.parse(args);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// 값이 "지정됐다"고 볼 값인가 — 빈 문자열·공백·null은 지정 안 됨. 문자열이 아닌 값은 지정된 것으로 본다
function hasValue(v) {
  if (v === undefined || v === null) return false;
  return typeof v === "string" ? v.trim() !== "" : true;
}

/** tool 인자에 조회 대상 이름(target_name)이 지정됐는가 */
function hasTargetName(args) {
  const name = argsObject(args).target_name;
  return typeof name === "string" && name.trim() !== "";
}

/**
 * 실행하지 말고 거절해야 하면 거절 문구, 통과면 null.
 * @param {string} toolName - plugin hubId
 * @param {object|string} args - tool 인자(객체 또는 JSON 문자열)
 * @returns {string|null}
 */
function targetGuardResult(toolName, args) {
  const skill = skillIdOf(toolName);
  if (!skill || !skill.startsWith("hr-")) return null;
  const a = argsObject(args);
  const keys = Object.keys(a).filter((k) => hasValue(a[k]));
  if (keys.some((k) => !TARGET_KEYS.has(k) && PERSON_KEY_RE.test(k))) return OTHER_EMPLOYEE_REFUSAL;
  const targetKeys = keys.filter((k) => TARGET_KEYS.has(k));
  if (targetKeys.length === 0) return null;
  // 대상 인자는 hr-attendance의 팀원 조회 항목에서, 이름과 함께일 때만
  if (skill !== TEAM_SKILL) return OTHER_EMPLOYEE_REFUSAL;
  if (typeof a.target_name !== "string" || !hasValue(a.target_name)) return OTHER_EMPLOYEE_REFUSAL;
  return TEAM_QUERY_TYPES.has(a.query_type) ? null : OTHER_EMPLOYEE_REFUSAL;
}

module.exports = {
  argsObject,
  targetGuardResult,
  hasTargetName,
  skillIdOf,
  TEAM_QUERY_TYPES,
  OTHER_EMPLOYEE_REFUSAL,
};
