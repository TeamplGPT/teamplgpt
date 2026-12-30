/**
 * specs/025·026 통합 — hr-attendance handler → hrFetch(위임) → 실제 브리지(teamplgpt-hr-bridge.js) 판정 →
 * 가짜 kiwibox. LLM 없이 "5240에서 보이는 사람·항목이면 나오고, 아니면 거절"을 끝까지 확인한다.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { freezeClock } = require("../storage/plugins/agent-skills/helpers/hrHandlerHarness");

const SRC = fs.readFileSync(path.resolve(__dirname, "../../../extras/kiwibox-bridge/teamplgpt-hr-bridge.js"), "utf8");
const CASES = require("../../../extras/kiwibox-bridge/team-decision-cases.json");
const handler = require("../../storage/plugins/agent-skills/hr-attendance/handler.js").runtime.handler;
const ORIGIN = "https://widgets.example.com";
const REFUSAL = '> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.';
const LEAVE = { DATA: [{ workNm: "연차", creDd: "15", useDd: "4", remDd: "11" }] };
const OT = { DATA: [{ lmtOt: 12, useOt: 4, remOt: 8, lmtOt2: 52, useOt2: 10, remOt2: 42 }] };
const mainBodyFor = (u) =>
  u.includes("TAADclzVcatnList") ? LEAVE : u.includes("getMBLDclzWorkOtSchdul.do") ? OT : { DATA: [] };

function world({ manager, members, pageStaffId = "S-ME", menu01 = "MENU_NONE", scope = "SCOPE_NONE", scopePrev = "SCOPE_NONE" }) {
  const mainCalls = [];
  const decisionCalls = [];
  const fetch = jest.fn((url, init) => {
    const u = String(url);
    const fixture = (name) =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(CASES.fixtures[name])) });
    if (u.includes("cmd=getHomeManagerChkMap")) return decisionCalls.push(u), fixture(manager);
    if (u.includes("cmd=getHomeManagerOrgMemberList")) return decisionCalls.push(u), fixture(members);
    if (u === "/getSubLowMenuList.do") return decisionCalls.push(u), fixture(String(init.body) === "menuKind=menu01" ? menu01 : "MENU_NONE");
    if (u.startsWith("/TAADclzWorkSchdulDay.do")) {
      decisionCalls.push(u);
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      return fixture(String(init.body).startsWith(`searchYm=${ym}&`) ? scope : scopePrev);
    }
    mainCalls.push(Object.assign(new URLSearchParams(init.body), { path: u }));
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(mainBodyFor(u))) });
  });
  const window = { addEventListener: () => {}, removeEventListener: () => {} };
  // 브리지도 테스트의 고정 시계(freezeClock)를 쓰게 Date를 넘긴다 — 범위 조회 연-월이 어긋나지 않게
  vm.runInNewContext(SRC, { window, document: {}, fetch, URLSearchParams, setTimeout, clearTimeout, AbortController, Date });
  const pending = new Map();
  const contentWindow = { postMessage: (msg) => pending.get(msg.callId)?.(msg) };
  const bridge = new window.TeamplGPTHRBridge({
    widgetOrigin: ORIGIN,
    iframe: { contentWindow },
    staffId: pageStaffId,
    teamLeaderLookup: true,
  });
  let seq = 0;
  // 위젯↔브리지 postMessage를 흉내 낸 clientToolTransport
  const clientToolTransport = (spec) =>
    new Promise((resolve) => {
      const callId = `call-${++seq}`;
      pending.set(callId, (msg) => resolve({ ok: msg.ok, status: msg.status, body: msg.body }));
      bridge._onMessage({ origin: ORIGIN, source: contentWindow, data: { type: "teamplgpt:hr-tool-request", callId, spec } });
    });
  const ctx = {
    runtimeArgs: { HR_WKAREA_CD: "1000" },
    introspect: () => {},
    logger: () => {},
    clientToolTransport,
  };
  return { ctx, mainCalls, decisionCalls };
}

beforeEach(() => freezeClock());
afterEach(() => jest.useRealTimers());

describe("handler → 브리지 → kiwibox (specs/025·026)", () => {
  it("팀장이면 목록의 조직원 연차가 나오고, kiwibox에는 그 조직원 내부 ID로 조회한다", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance", target_name: "김철수" });
    expect(out).toContain("> 조회 대상: 김철수");
    expect(out).toMatch(/11/);
    expect(mainCalls).toHaveLength(1);
    expect(mainCalls[0].get("staffId")).toBe("S-KIM");
    expect(mainCalls[0].get("cmmSearchStaffId")).toBe("S-KIM");
    expect(out).not.toMatch(/S-KIM/); // 내부 ID는 결과에 없다
  });

  it("팀장이 아니면 kiwibox 근태 조회 없이 거절 문구", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance", target_name: "김철수" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
  });

  it("팀장 아님 + 페이지 본인 값을 팀장 ID로 바꾼 사칭도 거절", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS", pageStaffId: "S-LEADER" });
    const out = await handler.call(ctx, { query_type: "timesheet", target_name: "김철수" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
  });

  it("팀장이어도 목록에 없는 사람은 거절", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance", target_name: "최지원" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
  });

  it("동명이인이면 직위·소속만 보여 주며 되묻는다", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS_DUP_POS" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance", target_name: "김철수" });
    expect(out).toBe(
      "> ⚠️ 같은 이름의 조직원이 2명 있어요: 김철수 대리(개발팀), 김철수 과장(영업팀). 어느 분인지 직위나 소속을 함께 말씀해 주세요."
    );
    expect(mainCalls).toHaveLength(0);
  });

  it("직위를 주면 그 사람으로 조회한다", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS_DUP_POS" });
    const out = await handler.call(ctx, {
      query_type: "annual_leave_balance",
      target_name: "김철수",
      target_position: "과장",
    });
    expect(out).toContain("> 조회 대상: 김철수 과장");
    expect(mainCalls[0].get("staffId")).toBe("S-KIM2");
  });

  it("본인 조회는 판정 없이 페이지 본인 ID로(회귀 없음)", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", pageStaffId: "S-ME" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance" });
    expect(out).not.toContain("조회 대상");
    expect(mainCalls[0].get("staffId")).toBe("S-ME");
  });

  // ─── specs/026 메뉴 판정 ────────────────────────────────────────────────
  const STAFF = ["staffId", "cmmSearchStaffId", "searchId"];
  const staffOf = (call) => STAFF.filter((k) => call.has(k)).map((k) => call.get(k));

  it.each([
    ["leave_requests", {}],
    ["timesheet", {}],
    ["work_status", {}],
    ["work_hours", {}],
    ["work_calendar", {}],
    ["overtime", {}],
  ])("부서장 메뉴 보유 + 메뉴 범위 안 → %s 조회가 그 직원 내부 ID로 실행된다", async (qt, extra) => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", menu01: "MENU_MGR_ALL", scope: "SCOPE_KIM" });
    const out = await handler.call(ctx, { query_type: qt, target_name: "김철수", ...extra });
    expect(out).not.toBe(REFUSAL);
    // 가짜 kiwibox가 빈 데이터면 "조회 결과 없음" 안내(조회 대상 줄 없음, 025 규칙) — 실행 여부로 확인
    if (!out.startsWith("> ⚠️")) expect(out).toContain("> 조회 대상: 김철수");
    expect(mainCalls.length).toBeGreaterThan(0);
    for (const c of mainCalls) expect(staffOf(c).every((v) => v === "S-KIM")).toBe(true);
    expect(out).not.toMatch(/S-KIM/);
  });

  it("메뉴가 없으면 메뉴 항목은 kiwibox 조회 없이 거절, 범위 조회도 부르지 않는다", async () => {
    const { ctx, mainCalls, decisionCalls } = world({ manager: "MGR_Y", members: "MEMBERS", menu01: "MENU_NONE" });
    const out = await handler.call(ctx, { query_type: "timesheet", target_name: "김철수" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
    expect(decisionCalls.some((u) => u.startsWith("/TAADclzWorkSchdulDay.do"))).toBe(false);
  });

  it("인사 그룹 메뉴만 있으면 거절(부서장 그룹만 인정)", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", menu01: "MENU_HR_ONLY", scope: "SCOPE_KIM" });
    const out = await handler.call(ctx, { query_type: "leave_requests", target_name: "김철수" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
  });

  it("메뉴 범위에 없는 사람은 거절", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", menu01: "MENU_MGR_ALL", scope: "SCOPE_KIM" });
    const out = await handler.call(ctx, { query_type: "timesheet", target_name: "최지원" });
    expect(out).toBe(REFUSAL);
    expect(mainCalls).toHaveLength(0);
  });

  it("조직장이 아닌 부서장 그룹원도 휴가현황 메뉴 범위의 연차 잔여를 본다", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", menu01: "MENU_MGR_LEAVE", scope: "SCOPE_KIM" });
    const out = await handler.call(ctx, { query_type: "annual_leave_balance", target_name: "김철수" });
    expect(out).toContain("> 조회 대상: 김철수");
    expect(mainCalls[0].get("staffId")).toBe("S-KIM");
  });

  it("근무 기록이 없는 직원(장기 휴직) — 메뉴를 가진 조직장이면 홈 팀장 목록으로 보완", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS", menu01: "MENU_MGR_ALL" });
    const out = await handler.call(ctx, { query_type: "leave_requests", target_name: "이영희" });
    expect(out).toContain("> 조회 대상: 이영희");
    expect(mainCalls[0].get("staffId")).toBe("S-LEE");
  });

  it("월간연장근무현황 메뉴가 없으면 연장근무는 한도·사용·잔여만(홈 판정으로 대상 확인)", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_Y", members: "MEMBERS", menu01: "MENU_MGR_ATT_ONLY" });
    const out = await handler.call(ctx, { query_type: "overtime", target_name: "김철수" });
    expect(out).toContain("> 조회 대상: 김철수");
    expect(out).toContain("| 구분 | 한도 | 사용 | 잔여 |");
    expect(mainCalls.some((c) => c.path === "/getMBLDclzWorkOtSchdulPerson.do")).toBe(false);
  });

  it("근태현황 메뉴만 있고 월별근무시간현황이 없으면 근무현황은 나오되 근무시간은 빠진다", async () => {
    const { ctx, mainCalls } = world({ manager: "MGR_N", members: "MEMBERS_NONE", menu01: "MENU_MGR_STATUS_NO_HOURS", scope: "SCOPE_KIM" });
    const out = await handler.call(ctx, { query_type: "work_status", target_name: "김철수" });
    expect(out).not.toBe(REFUSAL);
    expect(out).not.toMatch(/누적 근로|다른 직원의 정보/);
    expect(mainCalls.some((c) => c.path === "/TAAWrkTimeStatusMgr.do" && c.get("cmmSearchStaffId") === "S-KIM")).toBe(true);
    expect(mainCalls.some((c) => c.path === "/Home.do")).toBe(false);
  });
});
