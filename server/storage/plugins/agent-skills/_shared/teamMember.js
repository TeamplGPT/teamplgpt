// _shared/teamMember.js
// 조직원 표시(마커) — 팀장·부서장이 5240에서 볼 수 있는 조직원의 근태·휴가를 물을 때(specs/025·026).
// 계약 정본: specs/026-team-leader-menu-items/contracts/bridge-menu-decision.md (025 team-member-marker.md 확장)
//
// LLM은 이름(+직위·소속)만 넘긴다. 서버는 사번 칸에 "$TEAM_MEMBER:이름|직위|소속|항목" 표시를 넣어
// 브리지로 위임하고, 브리지가 5240 세션 기준 조회(홈 팀장 판정·내 메뉴 목록·메뉴 범위)로 판정해 내부 ID로 바꾼다.
// 항목(query_type)은 서버가 정한다 — 같은 경로를 여러 항목이 쓰므로 브리지가 항목별 메뉴 권한을 본다(026 P1).
// 서버는 이 표시를 실제 ID로 바꾸지 않는다 — 서버 폴백은 조직원 조회를 거절한다(_shared/hrSession).
//
// 허용 경로 목록은 브리지 두 곳(extras/kiwibox-bridge/teamplgpt-hr-bridge.js, okrservice hrBridge.ts)에도
// 같은 값이 있다. 바꾸면 세 곳을 같이 고친다.

const TEAM_MEMBER_PREFIX = "$TEAM_MEMBER:";

const NAME_MAX = 30;
const EXTRA_MAX = 30;
// 금지: 마커 구분자($ : |)와 제어문자(줄바꿈 포함)
const FORBIDDEN_RE = /[$:|\u0000-\u001f\u007f]/;

// 조직원 조회를 허용하는 hr-attendance query_type(근태·휴가 8종, specs/026). 최종 허용은 브리지의 메뉴 판정.
const TEAM_QUERY_TYPES = Object.freeze([
  "annual_leave_balance",
  "leave_requests",
  "timesheet",
  "work_status",
  "work_hours",
  "work_calendar",
  "overtime",
  "overtime_limit",
]);

// 조직원 표시를 허용하는 (경로, cmd, 항목). cmd null = cmd 없이 부르는 경로. 두 브리지의 표와 같다
// (브리지는 항목별 필요 메뉴까지 가진다 — contracts/bridge-menu-decision.md §1).
const TEAM_MEMBER_ROUTES = Object.freeze(
  [
    ["/TAADclzVcatnList.do", "getTAADclzVcatnList1", ["annual_leave_balance"]],
    ["/TAADclzVcatnList.do", "getTAADclzVcatnList2", ["leave_requests"]],
    ["/TAAWrkTimeStatusMgr.do", "getTAAWrkTimeStatusMgrList", ["timesheet", "work_status"]],
    ["/Home.do", "getHomeWorkStatusBarWidgetMap", ["work_hours", "work_status"]],
    ["/TAADclzWorkSearchCldr.do", "getTAADclzWorkSearchCldr", ["work_calendar"]],
    ["/getMBLDclzWorkOtSchdul.do", null, ["overtime", "overtime_limit"]],
    ["/getMBLDclzWorkOtSchdulPerson.do", null, ["overtime"]],
  ].map(([path, cmd, items]) => Object.freeze({ path, cmd, items: Object.freeze(items) }))
);

// 사번 칸(_shared/staffParams STAFF_PARAM_KEYS와 같은 목록) — 순환 require를 피하려고 여기 둔다
const STAFF_KEYS = Object.freeze(["staffId", "cmmSearchStaffId", "searchStaffId", "searchId", "staffIdNm"]);

/**
 * @param {unknown} raw
 * @param {number} max
 * @returns {string|null} 정규화 값("" = 비어 있음), 위반이면 null
 */
function normalizeField(raw, max) {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") return null;
  if (FORBIDDEN_RE.test(raw)) return null;
  // 자모 분리(NFD) 입력도 5240 이름(완성형)과 맞도록 NFC로 맞춘다(헌장 VII)
  const v = raw.normalize("NFC").trim().replace(/\s+/g, " ");
  return v.length > max ? null : v;
}

/**
 * LLM 인자에서 조회 대상을 만든다.
 * @param {{target_name?: unknown, target_position?: unknown, target_org?: unknown}} args
 * @returns {{ok: true, target: null|{name: string, position: string, org: string}} | {ok: false}}
 */
function resolveTarget(args = {}) {
  const name = normalizeField(args.target_name, NAME_MAX);
  const position = normalizeField(args.target_position, EXTRA_MAX);
  const org = normalizeField(args.target_org, EXTRA_MAX);
  if (name === null || position === null || org === null) return { ok: false };
  // 이름 없이 직위·소속만 오면 본인 조회로 바꾸지 않는다 — 다른 직원을 지칭한 것(코드 리뷰 L-6)
  if (name === "") return position === "" && org === "" ? { ok: true, target: null } : { ok: false };
  return { ok: true, target: { name, position, org } };
}

/**
 * @param {{name: string, position: string, org: string}} target
 * @param {string} item - 조회 항목(query_type, TEAM_QUERY_TYPES 중 하나)
 */
function teamMemberMarker(target, item) {
  if (!TEAM_QUERY_TYPES.includes(item)) throw new Error("teamMemberMarker: 조직원 조회 항목이 아님");
  return `${TEAM_MEMBER_PREFIX}${target.name}|${target.position}|${target.org}|${item}`;
}

/** @returns {boolean} */
function isTeamMarker(value) {
  return typeof value === "string" && value.startsWith(TEAM_MEMBER_PREFIX);
}

/**
 * @param {unknown} value
 * @returns {{name: string, position: string, org: string, item: string}|null}
 */
function parseTeamMarker(value) {
  if (!isTeamMarker(value)) return null;
  const parts = value.slice(TEAM_MEMBER_PREFIX.length).split("|");
  if (parts.length !== 4) return null; // 025 3칸 마커는 받지 않는다(항목 없음)
  const [name, position, org, item] = parts;
  if (!TEAM_QUERY_TYPES.includes(item)) return null;
  const ok = resolveTarget({ target_name: name, target_position: position, target_org: org });
  if (!ok.ok || !ok.target) return null;
  // 정규화 결과가 원문과 다르면 조작된 값으로 본다
  if (ok.target.name !== name || ok.target.position !== position || ok.target.org !== org) return null;
  return { ...ok.target, item };
}

/**
 * 조직원 표시를 보낼 수 있는 (경로, cmd, 항목)인가.
 * @param {string} path
 * @param {Object<string,string>} form
 * @param {string} item - 마커의 항목
 */
function isTeamMemberRequestAllowed(path, form, item) {
  const cmd = form && Object.prototype.hasOwnProperty.call(form, "cmd") ? form.cmd : undefined;
  return TEAM_MEMBER_ROUTES.some(
    (r) =>
      r.path === path &&
      (r.cmd === null ? cmd === undefined : cmd === r.cmd) &&
      r.items.includes(item)
  );
}

/**
 * 사번 칸의 본인 표시를 조직원 표시로 바꾼 새 form을 돌려준다(원본 불변).
 * @param {Object<string,string>} form
 * @param {string} marker - 조직원 표시
 * @param {string} selfMarker - 본인 표시($SELF_STAFF_ID)
 */
function retargetForm(form, marker, selfMarker) {
  const out = { ...form };
  for (const k of STAFF_KEYS) {
    if (Object.prototype.hasOwnProperty.call(out, k) && out[k] === selfMarker) out[k] = marker;
  }
  return out;
}

/** 결과 첫 줄용 표기 — "김철수 과장 (개발팀)" */
function describeTarget(target) {
  const head = target.position ? `${target.name} ${target.position}` : target.name;
  return target.org ? `${head} (${target.org})` : head;
}

module.exports = {
  TEAM_MEMBER_PREFIX,
  TEAM_MEMBER_ROUTES,
  TEAM_QUERY_TYPES,
  resolveTarget,
  teamMemberMarker,
  isTeamMarker,
  parseTeamMarker,
  isTeamMemberRequestAllowed,
  retargetForm,
  describeTarget,
};
