/**
 * 조직원 조회 감사 기록 (specs/026 FR-018).
 * 계약: specs/026-team-leader-menu-items/contracts/team-audit-log.md
 *
 * HR tool 인자에 조회 대상(target_name)이 있으면 — 허용·거절·되묻기 모두 — 누가 누구의 어떤 항목을 물었고
 * 결과가 무엇이었는지를 기존 event_logs에 남긴다. 조회 데이터 내용·내부 ID·사번은 남기지 않는다
 * (서버는 내부 ID를 모른다 — 브리지만 안다). 기록 실패는 조회를 막지 않는다.
 */
const { argsObject, hasTargetName, skillIdOf, OTHER_EMPLOYEE_REFUSAL } = require("./hrTargetGuard");

const EVENT = "hr_team_member_lookup";
const FIELD_MAX = 30;

// 사람 칸 — 문자열만, 제어문자 제거, 30자까지(조작된 인자가 로그를 오염시키지 않게)
function cleanField(v) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, FIELD_MAX);
}

/** tool 결과 문자열 → 허용·거절·되묻기·오류 */
function outcomeOf(result) {
  if (typeof result !== "string" || result === "") return "error";
  if (result === OTHER_EMPLOYEE_REFUSAL) return "denied";
  if (result.startsWith("> ⚠️ 같은 이름·직위·소속")) return "ambiguous_final";
  if (result.startsWith("> ⚠️ 같은 이름의 조직원")) return "ambiguous";
  if (result.startsWith("> ⚠️")) return "error";
  return "allowed";
}

/**
 * 기록할 metadata — 대상 아님이면 null
 * 대상 이름이 있는 HR 호출, 또는 다른 직원 지칭 인자로 가드가 막은 HR 호출(코드 리뷰 026 L-5)을 기록한다.
 * @param {{toolName: string, args: object|string, result: string, mode: string, requester?: string|null, workspace?: string|null, guarded?: boolean}} p
 */
function teamLookupEvent({ toolName, args, result, mode, requester = null, workspace = null, guarded = false }) {
  const skill = skillIdOf(toolName);
  if (!skill || !skill.startsWith("hr-") || !(hasTargetName(args) || guarded)) return null;
  const a = argsObject(args);
  const position = cleanField(a.target_position);
  const org = cleanField(a.target_org);
  return {
    skill,
    queryType: cleanField(a.query_type) || null,
    targetName: cleanField(a.target_name),
    ...(position ? { targetPosition: position } : {}),
    ...(org ? { targetOrg: org } : {}),
    outcome: outcomeOf(result),
    mode,
    requester: requester == null ? null : String(requester).slice(0, 64),
    workspace: workspace == null ? null : String(workspace).slice(0, 64),
  };
}

function defaultLogEvent(...args) {
  // prisma를 테스트·순환 없이 쓰기 위해 늦게 불러온다
  const { EventLogs } = require("../models/eventLogs");
  return EventLogs.logEvent(...args);
}

/**
 * 감사 기록 저장. 실패는 삼킨다(조회 흐름에 영향 없음).
 * @param {{toolName: string, args: object|string, result: string, mode: string, requester?: string|null, workspace?: string|null, userId?: number|null}} p
 * @param {Function} [logEvent] - 테스트용 주입
 */
async function recordTeamLookup(p, logEvent = defaultLogEvent) {
  try {
    const event = teamLookupEvent(p);
    if (!event) return;
    await logEvent(EVENT, event, p.userId ?? null);
  } catch (e) {
    console.error("[hr-team-audit] 기록 실패:", e.message);
  }
}

module.exports = { EVENT, outcomeOf, teamLookupEvent, recordTeamLookup };
