/**
 * hrSession — HR 스킬 공통 kiwibox 호출 계층 (specs/003 R1).
 *
 * 전송 방식 자동 선택:
 *   1) client 위임 (R1 정본): handler `this.clientToolTransport`가 주입된 경우
 *      (embed.client_tool_execution=true) — kiwibox 호출 명세(spec)를 브라우저의
 *      부모 브리지로 위임. JSESSIONID는 브라우저 밖으로 나오지 않는다.
 *      대상 식별자는 "$SELF_STAFF_ID" 마커로 보내고 브리지가 페이지 세션의
 *      ssnStaffId(kiwibox 내부 STAFF_ID — 사번과 다를 수 있음)로 치환한다.
 *   2) 서버 직접 호출 (폴백/단일 사용자 테스트): setup_args의
 *      HR_BASE_URL/HR_CONTEXT_PATH/HR_SESSION_COOKIE/HR_STAFF_ID 사용.
 *
 * 반환 계약: { errorMessage } (실패/만료/빈 결과 안내) 또는 { records } (성공).
 */

const SELF_STAFF_ID_MARKER = "$SELF_STAFF_ID";
const { seoulWallClock } = require("./seoulClock");
const { selfStaffProblem, STAFF_PARAM_KEYS } = require("./staffParams");
const {
  isTeamMarker,
  parseTeamMarker,
  isTeamMemberRequestAllowed,
  retargetForm,
} = require("./teamMember");
const { OTHER_EMPLOYEE_REFUSAL } = require("./otherEmployee");

// 브리지 팀장 판정 회신(specs/025 contracts/bridge-team-decision.md §3)
const TEAM_DENIED_BODY = "bridge: team member denied";
// specs/026 — 이 항목의 5240 메뉴가 없음(대상 확인 전, 메뉴 보유만으로 정해짐 — contracts/bridge-menu-decision.md §4)
const TEAM_ITEM_DENIED_BODY = "bridge: team member item denied";
// item denied여도 그 부분만 빼고 답할 수 있는 호출: 연장근무 일자별, 근무현황에 붙는 월 근무시간
function isSkippableItemDenial(path, item) {
  if (path === "/getMBLDclzWorkOtSchdulPerson.do") return item === "overtime";
  if (path === "/Home.do") return item === "work_status";
  return false;
}
// 빈 결과와 구분되는 "이 부분만 건너뜀" 신호 — 호출한 모듈(overtimeStatus·handler 근무시간)이 그 부분만 뺀다
const ITEM_DENIED_RESULT = Object.freeze({ errorMessage: null, records: null, isEmpty: true, itemDenied: true });
const TEAM_AMBIGUOUS_FINAL_BODY = "bridge: team member ambiguous final";
const TEAM_AMBIGUOUS_PREFIX = "bridge: team member ambiguous ";
const TEAM_AMBIGUOUS_FINAL_MESSAGE =
  "> ⚠️ 같은 이름·직위·소속의 조직원이 여러 명이라 조회할 수 없어요. HR 담당자에게 문의해 주세요.";

// 동명이인 되묻기 — 직위·소속 칸만 쓴다(내부 ID·사번 등 다른 칸은 읽지 않음). 목록이 깨졌으면 null
function ambiguousMessage(body, form) {
  let list;
  try {
    list = JSON.parse(body.slice(TEAM_AMBIGUOUS_PREFIX.length));
  } catch {
    return null;
  }
  if (!Array.isArray(list) || list.length < 2) return null;
  const teamValue = STAFF_PARAM_KEYS.map((k) => form[k]).find(isTeamMarker);
  const target = parseTeamMarker(teamValue);
  if (!target) return null;
  const clean = (v) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 30) : "");
  const people = list.map((p) => {
    const pos = clean(p && p.posNm);
    const org = clean(p && p.orgNm);
    return `${target.name}${pos ? ` ${pos}` : ""}${org ? `(${org})` : ""}`;
  });
  return `> ⚠️ 같은 이름의 조직원이 ${list.length}명 있어요: ${people.join(", ")}. 어느 분인지 직위나 소속을 함께 말씀해 주세요.`;
}

// 내부 ID·사번 칸(staffId·STAFF_NO·workStaffId …)을 재귀적으로 지운 새 값(원본 불변)
function isIdKey(key) {
  const k = String(key).replace(/_/g, "").toLowerCase();
  return k.endsWith("staffid") || k.endsWith("staffno");
}
function scrubIdKeys(value) {
  if (Array.isArray(value)) return value.map(scrubIdKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => !isIdKey(k))
      .map(([k, v]) => [k, scrubIdKeys(v)])
  );
}

// 조직원 조회가 거절·되묻기로 끝났음을 handler가 넘긴 수집 객체(ctx.teamState)에 남긴다. 연장근무처럼 조회 실패를
// "—" 표로 그리는 모듈이 있어서, handler가 이 값을 보고 표 대신 거절 문구만 돌려준다(위젯 E2E EC-ALLOW-35).
// teamState는 handler가 요청마다 새로 만드는 객체라 공유 this를 바꾸지 않는다(코드 리뷰 M-5 — 명시적 계약).
function recordTeamBlock(ctx, message) {
  const state = ctx && ctx.teamState;
  if (state && typeof state === "object" && !state.blocked) state.blocked = message;
  return { errorMessage: message };
}

// 브리지가 돌려준 팀장 판정 거부를 사용자 안내로 — 해당 없으면 null
function teamDecisionMessage(body, form) {
  if (typeof body !== "string") return null;
  if (body === TEAM_DENIED_BODY || body === TEAM_ITEM_DENIED_BODY) return OTHER_EMPLOYEE_REFUSAL;
  if (body === TEAM_AMBIGUOUS_FINAL_BODY) return TEAM_AMBIGUOUS_FINAL_MESSAGE;
  if (body.startsWith(TEAM_AMBIGUOUS_PREFIX)) return ambiguousMessage(body, form) || OTHER_EMPLOYEE_REFUSAL;
  return null;
}

function normalizeCookie(raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  return v.includes("=") ? v : `JSESSIONID=${v}`;
}

function looksLikeHtml(bodyText) {
  return typeof bodyText === "string" && /^\s*</.test(bodyText);
}

function parseKiwiboxBody(bodyText) {
  // 세션 만료 시 kiwibox는 로그인 HTML/redirect를 반환한다.
  if (looksLikeHtml(bodyText)) {
    return {
      errorMessage:
        "> ⚠️ HR 세션이 만료되었거나 로그인 페이지로 이동되었습니다. 5240 HR에 다시 로그인한 후 시도하세요.",
    };
  }
  let data;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return {
      errorMessage:
        "> ⚠️ HR 시스템 응답을 해석할 수 없습니다 (JSON 아님). 세션 상태를 확인하세요.",
    };
  }
  // kiwibox 응답 래퍼 키는 endpoint별로 다르다: { result: [...] } / 대문자
  // { Message, DATA: [...] } / { Map: {...} }(SALPayslipNewMgrMap 등 단건 객체) /
  // { codeList: [...] }(CommonCode 콤보) / { todoCnt: [...] }(할일 건수) / { data: [...] }.
  // 우선순위대로 언랩 — 없으면 통째(passthrough). (카탈로그 §0 응답 규약)
  let records;
  if (data && "result" in data) records = data.result;
  else if (data && "DATA" in data) records = data.DATA;
  else if (data && "Map" in data) records = data.Map;
  else if (data && "codeList" in data) records = data.codeList;
  // 할일·미결 건수(/getTodoIconCnt.do)는 { todoCnt: [{ cnt1, cnt2, cnt3 }] } — 실측 5240corp 2026-11-18.
  // 못 풀면 건수가 하나도 안 보여 "남은 일 없음"으로 답했다.
  else if (data && "todoCnt" in data) records = data.todoCnt;
  else if (data && "data" in data && typeof data.data !== "string")
    records = data.data;
  else records = data;
  const isEmpty =
    records === null ||
    records === undefined ||
    (Array.isArray(records) && records.length === 0) ||
    (typeof records === "object" &&
      !Array.isArray(records) &&
      Object.keys(records).length === 0);
  if (isEmpty) return { errorMessage: null, records: null, isEmpty: true };
  return { records };
}

/**
 * @param {object} ctx - skill handler의 `this` (runtimeArgs, clientToolTransport, logger)
 * @param {object} req
 * @param {string} req.path - kiwibox 경로 (컨텍스트 경로 제외, e.g. "/TAADclzVcatnList.do")
 * @param {URLSearchParams|Object<string,string>} req.form - form 파라미터.
 *   대상 사번 자리에는 SELF_STAFF_ID_MARKER를 넣는다.
 * @param {boolean} [req.gate=false] - b범위 게이트 endpoint 여부 (서버 폴백 시 메뉴 선세팅)
 * @returns {Promise<{errorMessage?: string, records?: any, isEmpty?: boolean}>}
 */
async function hrFetch(ctx, { path, form, gate = false }) {
  let formEntries =
    form instanceof URLSearchParams
      ? Object.fromEntries(form)
      : { ...(form || {}) };

  // 조직원 조회(specs/025·026) — handler가 요청 전용 맥락에 조직원 표시(staffMarker)를 달았으면
  // 근태·휴가 경로(항목이 맞는 것)에서만 사번 칸의 본인 표시를 그 표시로 바꾼다. 그 밖의 경로는 보내지 않는다.
  if (isTeamMarker(ctx.staffMarker)) {
    const marked = parseTeamMarker(ctx.staffMarker);
    if (!marked || !isTeamMemberRequestAllowed(path, formEntries, marked.item)) {
      return recordTeamBlock(ctx, OTHER_EMPLOYEE_REFUSAL);
    }
    formEntries = retargetForm(formEntries, ctx.staffMarker, SELF_STAFF_ID_MARKER);
  }

  // 본인 사번 관문 — 사번 칸이 빠졌거나 본인 마커가 아니면 보내지 않는다. 빈 사번은 kiwibox에서
  // 조회 권한 범위 직원 전체가 된다(_shared/staffParams). 위임·직접 호출 모두 이 관문을 지난다.
  const selfProblem = selfStaffProblem(path, formEntries, SELF_STAFF_ID_MARKER);
  if (selfProblem) return selfProblem === OTHER_EMPLOYEE_REFUSAL ? recordTeamBlock(ctx, selfProblem) : { errorMessage: selfProblem };
  const teamRequest = STAFF_PARAM_KEYS.some((k) => isTeamMarker(formEntries[k]));

  // --- 1) 클라이언트 위임 (R1) ---
  if (typeof ctx.clientToolTransport === "function") {
    let result;
    try {
      result = await ctx.clientToolTransport({
        transport: "kiwibox-bridge",
        path,
        method: "POST",
        form: formEntries,
      });
    } catch (e) {
      if (/timed out/i.test(e.message)) {
        return {
          errorMessage:
            "> ⚠️ HR 조회 응답이 시간 내에 도착하지 않았습니다. 5240 HR 화면이 열려 있고 로그인 상태인지 확인하세요.",
        };
      }
      return {
        errorMessage: `> ⚠️ HR 조회 위임 중 오류가 발생했습니다: ${e.message}`,
      };
    }
    if (!result.ok) {
      if (teamRequest && result.body === TEAM_ITEM_DENIED_BODY) {
        const teamValue = STAFF_PARAM_KEYS.map((k) => formEntries[k]).find(isTeamMarker);
        const marked = parseTeamMarker(teamValue);
        if (marked && isSkippableItemDenial(path, marked.item)) return ITEM_DENIED_RESULT;
      }
      const teamMessage = teamRequest ? teamDecisionMessage(result.body, formEntries) : null;
      if (teamMessage) return recordTeamBlock(ctx, teamMessage);
      if (looksLikeHtml(result.body)) return parseKiwiboxBody(result.body);
      return {
        errorMessage: `> ⚠️ HR 시스템 호출 실패 (HTTP ${result.status || "?"}).`,
      };
    }
    const parsed = parseKiwiboxBody(result.body);
    // 조직원 응답의 내부 ID·사번 칸은 브리지가 지우지만 서버에서 한 번 더 지운다(specs/025 보안 리뷰 M-1)
    return teamRequest && parsed.records ? { ...parsed, records: scrubIdKeys(parsed.records) } : parsed;
  }

  // --- 2) 서버 직접 호출 (폴백 — 단일 사용자/테스트) ---
  // 조직원 조회는 브리지(5240 세션 기준 팀장 판정)에서만 한다. 폴백에는 판정 수단이 없으므로 거절(specs/025 FR-014).
  if (teamRequest) return recordTeamBlock(ctx, OTHER_EMPLOYEE_REFUSAL);
  const baseUrl = String(
    ctx.runtimeArgs["HR_BASE_URL"] || "https://ntest.5240.kr"
  ).replace(/\/+$/, "");
  // ntest.5240.kr은 루트 배포(getContextPath()="" → /Main.do). 기본 빈 값.
  // /kiwibox 등 컨텍스트 경로 배포면 setup_arg HR_CONTEXT_PATH로 지정.
  const contextPath = String(
    ctx.runtimeArgs["HR_CONTEXT_PATH"] ?? ""
  ).replace(/\/+$/, "");
  const cookie = normalizeCookie(ctx.runtimeArgs["HR_SESSION_COOKIE"]);
  if (!cookie) {
    return {
      errorMessage:
        "> ⚠️ HR 연동이 구성되지 않았습니다. embed 위젯(클라이언트 위임) 또는 HR_SESSION_COOKIE(서버 폴백) 중 하나가 필요합니다.",
    };
  }

  // 서버 폴백의 self 식별자 = HR_STAFF_ID.
  // 주의: kiwibox 내부 STAFF_ID(세션 ssnStaffId와 동일 값)이며 사번(STAFF_NO)과 다를 수 있다.
  const selfStaffId = String(ctx.runtimeArgs["HR_STAFF_ID"] || "").trim();
  for (const [k, v] of Object.entries(formEntries)) {
    if (v === SELF_STAFF_ID_MARKER) {
      if (!selfStaffId) {
        return {
          errorMessage:
            "> ⚠️ 서버 폴백 모드에서는 HR_STAFF_ID(kiwibox 내부 STAFF_ID) 설정이 필요합니다.",
        };
      }
      formEntries[k] = selfStaffId;
    }
  }

  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    Cookie: cookie,
    // kiwibox 인터셉터는 Referer 없는 업무 .do 직접 호출을 302→/Main.do로 바운스한다
    // (specs/kiwibox-endpoint-test-guide.md §1 필수 헤더 — activeMenuCd 인가와는 무관).
    Referer: `${baseUrl}${contextPath}/Main.do`,
    "X-Requested-With": "XMLHttpRequest",
  };

  const activeMenuCd = String(ctx.runtimeArgs["HR_ACTIVE_MENU_CD"] || "").trim();
  if (gate && activeMenuCd) {
    await fetch(
      `${baseUrl}${contextPath}/setSessionActiveTabMenuCd.do?tabMenuCd=${encodeURIComponent(activeMenuCd)}`,
      { method: "GET", headers, signal: AbortSignal.timeout(5000) }
    ).catch(() => {});
  }

  let response, bodyText;
  try {
    response = await fetch(`${baseUrl}${contextPath}${path}`, {
      method: "POST",
      headers,
      body: new URLSearchParams(formEntries).toString(),
      signal: AbortSignal.timeout(10000),
    });
    bodyText = await response.text();
  } catch (e) {
    if (e.name === "TimeoutError") {
      return { errorMessage: "> ⚠️ HR 시스템 응답 시간이 초과되었습니다." };
    }
    return {
      errorMessage: `> ⚠️ HR 시스템 호출 중 오류가 발생했습니다: ${e.message}`,
    };
  }

  if (looksLikeHtml(bodyText)) return parseKiwiboxBody(bodyText);
  if (!response.ok) {
    return {
      errorMessage: `> ⚠️ HR 시스템 호출 실패 (HTTP ${response.status}).`,
    };
  }
  return parseKiwiboxBody(bodyText);
}

function monthRange(ym) {
  // ym: "YYYYMM" -> [YYYYMM01, YYYYMM<말일>]
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(4, 6));
  const lastDay = new Date(y, m, 0).getDate();
  return [`${ym}01`, `${ym}${String(lastDay).padStart(2, "0")}`];
}

// 오늘·N개월 전은 서울 날짜(_shared/seoulClock) — 서버 시간대가 UTC여도 하루가 밀리지 않게
function todayYmd() {
  const d = seoulWallClock();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

// "YYYY-MM-DD" — 카탈로그 searchBaseYmd 형식 (하이픈)
function todayDashed() {
  const ymd = todayYmd();
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

// n개월 전 달의 1일 "YYYYMM01" — 증명서·대출 등 장기 조회 기본 시작일
function monthsAgoFirstYmd(n) {
  const d = seoulWallClock();
  d.setDate(1);
  d.setMonth(d.getMonth() - n);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}01`;
}

module.exports = {
  hrFetch,
  monthRange,
  todayYmd,
  todayDashed,
  monthsAgoFirstYmd,
  SELF_STAFF_ID_MARKER,
  // 단위 테스트 전용 (specs/011 T005)
  parseKiwiboxBody,
};
