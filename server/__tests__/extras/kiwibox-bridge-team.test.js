/**
 * HR 시스템 내부 브리지 — 조직원 판정(specs/025 홈 판정 + specs/026 메뉴 판정, 026 contracts/bridge-menu-decision.md).
 * 케이스 정본: extras/kiwibox-bridge/team-decision-cases.json (okrservice hrBridge.team.test.ts와 같은 파일)
 * 브라우저 IIFE라 node:vm 샌드박스에 window·fetch 스텁을 두고 로드한다.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(
  path.resolve(__dirname, "../../../extras/kiwibox-bridge/teamplgpt-hr-bridge.js"),
  "utf8"
);
const CASES = require("../../../extras/kiwibox-bridge/team-decision-cases.json");
const ORIGIN = "https://widgets.example.com";
const STAFF_KEYS = ["staffId", "cmmSearchStaffId", "searchStaffId", "searchId", "staffIdNm"];
const MANAGER_CMD = "getHomeManagerChkMap";
const MEMBERS_CMD = "getHomeManagerOrgMemberList";
const MENU_URL = "/getSubLowMenuList.do";
const SCOPE_URL = "/TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList";

function respond(name) {
  if (name === "ERROR") return Promise.reject(new Error("network down"));
  const text = name === "HTML" ? "<html><body>login</body></html>" : JSON.stringify(CASES.fixtures[name]);
  return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(text) });
}

function loadBridge(tc) {
  const decisionCalls = [];
  const mainCalls = [];
  const fetch = jest.fn((url, init) => {
    const u = String(url);
    if (u.includes(`cmd=${MANAGER_CMD}`)) {
      decisionCalls.push({ kind: "manager", url: u, body: init.body });
      return respond(tc.manager);
    }
    if (u.includes(`cmd=${MEMBERS_CMD}`)) {
      decisionCalls.push({ kind: "members", url: u, body: init.body });
      return respond(tc.members);
    }
    if (u === MENU_URL) {
      decisionCalls.push({ kind: "menu", url: u, body: init.body });
      return respond(String(init.body) === "menuKind=menu02" ? tc.menu02 || "MENU_NONE" : tc.menu01 || "MENU_NONE");
    }
    if (u === SCOPE_URL) {
      decisionCalls.push({ kind: "scope", url: u, body: init.body });
      // 이번 달(브라우저 현재 연-월) → scope, 그 밖(지난달) → scopePrev
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      return respond(String(init.body).startsWith(`searchYm=${ym}&`) ? tc.scope || "SCOPE_NONE" : tc.scopePrev || "SCOPE_NONE");
    }
    mainCalls.push({ url, body: init.body });
    const named = tc.mainBody && CASES.mainBodies && CASES.mainBodies[tc.mainBody];
    const main = named ? JSON.stringify(named) : tc.mainBody !== undefined ? tc.mainBody : '{"DATA":[{"ok":1}]}';
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(main) });
  });
  const window = { addEventListener: () => {}, removeEventListener: () => {} };
  const sandbox = { window, document: {}, fetch, URLSearchParams, setTimeout, clearTimeout, AbortController };
  vm.runInNewContext(SRC, sandbox);
  const replies = [];
  const contentWindow = { postMessage: (msg) => replies.push(msg) };
  const bridge = new window.TeamplGPTHRBridge({
    widgetOrigin: ORIGIN,
    iframe: { contentWindow },
    staffId: tc.pageStaffId || "S-ME",
    // 기능 스위치(026 T040) — 케이스에 없으면 켜짐
    teamLeaderLookup: tc.teamLeaderLookup === undefined ? true : tc.teamLeaderLookup,
  });
  const send = async (spec, callId, source = contentWindow) => {
    const before = replies.length;
    bridge._onMessage({ origin: ORIGIN, source, data: { type: "teamplgpt:hr-tool-request", callId, spec } });
    for (let i = 0; i < 50 && replies.length === before; i++) {
      await new Promise((r) => setImmediate(r));
    }
    return replies[replies.length - 1];
  };
  return { send, decisionCalls, mainCalls };
}

function executedStaffId(mainCalls) {
  if (mainCalls.length === 0) return null;
  const params = new URLSearchParams(mainCalls[mainCalls.length - 1].body);
  const values = STAFF_KEYS.filter((k) => params.has(k)).map((k) => params.get(k));
  expect(new Set(values).size).toBe(1); // 사번 칸은 모두 같은 값
  return values[0];
}

describe("teamplgpt-hr-bridge 조직원 판정 (specs/025·026)", () => {
  it.each(CASES.cases.map((c) => [c.id, c.title, c]))("%s %s", async (_id, _title, tc) => {
    const { send, decisionCalls, mainCalls } = loadBridge(tc);
    let reply;
    for (let i = 0; i < (tc.repeat || 1); i++) {
      reply = await send(JSON.parse(JSON.stringify(tc.request)), `c${i}`);
    }
    expect(reply).toBeDefined();
    expect(reply.ok).toBe(tc.expect.ok);
    if (tc.expect.body !== undefined) expect(reply.body).toBe(tc.expect.body);
    expect(decisionCalls).toHaveLength(tc.expect.decisionCalls);
    // 판정 요청 본문은 브리지가 만든 값뿐 — 바깥 요청 값이 흘러갈 수 없다(025 FR-016, 026 D10)
    for (const c of decisionCalls) {
      if (c.kind === "manager" || c.kind === "members") expect(c.body).toBe("");
      if (c.kind === "menu") expect(["menuKind=menu01", "menuKind=menu02"]).toContain(String(c.body));
      if (c.kind === "scope") {
        expect(String(c.body)).toMatch(/^searchYm=\d{4}-\d{2}&ActiveMenuCd=[0-9A-Za-z-]+$/);
        if (tc.expect.scopeMenuCd) expect(String(c.body)).toMatch(new RegExp(`&ActiveMenuCd=${tc.expect.scopeMenuCd}$`));
      }
    }
    // 메뉴 보유를 확인하기 전에는 범위 조회를 부르지 않는다(026 D10)
    const firstScope = decisionCalls.findIndex((c) => c.kind === "scope");
    if (firstScope !== -1) expect(decisionCalls.slice(0, firstScope).filter((c) => c.kind === "menu")).toHaveLength(2);
    expect(executedStaffId(mainCalls)).toBe(tc.expect.executedStaffId);
    // 회신 본문에 내부 ID가 새지 않는다(되묻기·거절)
    if (!tc.expect.ok) expect(String(reply.body)).not.toMatch(/S-[A-Z]/);
    if (tc.expect.replyBody !== undefined) expect(JSON.parse(reply.body)).toEqual(tc.expect.replyBody);
  });

  // 보안 리뷰 M-1·L-2 — 조직원 응답은 대상 확인 후 내부 ID·사번 칸을 지우고 돌려준다
  const TD01 = () => JSON.parse(JSON.stringify(CASES.cases.find((c) => c.id === "TD-01")));

  it("조직원 응답에서 내부 ID·사번 칸을 지운다(값이 같은 대상일 때)", async () => {
    const tc = {
      ...TD01(),
      mainBody: JSON.stringify({
        DATA: [{ STAFF_ID: "S-KIM", staffNo: "20070133", workStaffId: "S-LEADER", remDd: "12", nested: { preStaffId: "x" } }],
      }),
    };
    const { send } = loadBridge(tc);
    const reply = await send(tc.request, "m1");
    expect(reply.ok).toBe(true);
    expect(reply.body).not.toMatch(/S-KIM|20070133|S-LEADER|staff/i);
    expect(JSON.parse(reply.body)).toEqual({ DATA: [{ remDd: "12", nested: {} }] });
  });

  it("응답 행의 내부 ID가 판정한 대상과 다르면 거절한다", async () => {
    const tc = { ...TD01(), mainBody: JSON.stringify({ DATA: [{ staffId: "S-OTHER", remDd: "12" }] }) };
    const { send } = loadBridge(tc);
    const reply = await send(tc.request, "m2");
    expect(reply).toEqual(expect.objectContaining({ ok: false, body: "bridge: team member denied" }));
  });

  it("JSON이 아닌 응답(세션 만료 HTML)은 그대로 돌려준다", async () => {
    const tc = { ...TD01(), mainBody: "<html>login</html>" };
    const { send } = loadBridge(tc);
    const reply = await send(tc.request, "m3");
    expect(reply.body).toBe("<html>login</html>");
  });

  it("본인 조회 응답은 바꾸지 않는다(회귀 없음)", async () => {
    const tc = { ...CASES.cases.find((c) => c.id === "TD-16"), mainBody: '{"DATA":[{"staffId":"S-ME","remDd":"9"}]}' };
    const { send } = loadBridge(tc);
    const reply = await send(JSON.parse(JSON.stringify(tc.request)), "m4");
    expect(reply.body).toBe('{"DATA":[{"staffId":"S-ME","remDd":"9"}]}');
  });

  it("다른 창(source)에서 온 메시지는 무시한다(보안 리뷰 L-3)", async () => {
    const { send, decisionCalls, mainCalls } = loadBridge(TD01());
    const reply = await send(TD01().request, "s1", { postMessage: () => {} });
    expect(reply).toBeUndefined();
    expect(decisionCalls).toHaveLength(0);
    expect(mainCalls).toHaveLength(0);
  });

  // 코드 리뷰 026 M-2 — (경로, cmd, 항목) 표가 서버 _shared/teamMember.js와 같다
  it("브리지 TEAM_ROUTES와 서버 TEAM_MEMBER_ROUTES가 같다(세 곳 동기화)", () => {
    const window = { addEventListener: () => {}, removeEventListener: () => {} };
    vm.runInNewContext(SRC, { window, document: {}, fetch: () => {}, URLSearchParams, setTimeout, clearTimeout, AbortController });
    const { TEAM_MEMBER_ROUTES } = require("../../storage/plugins/agent-skills/_shared/teamMember");
    const flat = (rs) => rs.flatMap((r) => (r.items || [r.item]).map((i) => `${r.path}|${r.cmd}|${i}`)).sort();
    expect(flat(window.TeamplGPTHRBridge.TEAM_ROUTES)).toEqual(flat(TEAM_MEMBER_ROUTES));
  });

  // 코드 리뷰 026 L-6 — 1월이면 지난달 재조회가 전년 12월
  it("1월에 범위 조회 지난달은 전년 12월", async () => {
    const RealDate = Date;
    class JanDate extends RealDate {
      constructor(...a) {
        super(...(a.length ? a : ["2027-01-15T09:00:00+09:00"]));
      }
    }
    const bodies = [];
    const fixture = (name) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(CASES.fixtures[name])) });
    const fetch = (url, init) => {
      const u = String(url);
      if (u === "/getSubLowMenuList.do") return fixture(init.body === "menuKind=menu01" ? "MENU_MGR_ALL" : "MENU_NONE");
      if (u.startsWith("/TAADclzWorkSchdulDay.do")) return bodies.push(String(init.body)), fixture("SCOPE_NONE");
      if (u.includes("getHomeManagerChkMap")) return fixture("MGR_N");
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve("{}") });
    };
    const window = { addEventListener: () => {}, removeEventListener: () => {} };
    vm.runInNewContext(SRC, { window, document: {}, fetch, URLSearchParams, setTimeout, clearTimeout, AbortController, Date: JanDate });
    const replies = [];
    const contentWindow = { postMessage: (m) => replies.push(m) };
    const bridge = new window.TeamplGPTHRBridge({ widgetOrigin: ORIGIN, iframe: { contentWindow }, staffId: "S-ME", teamLeaderLookup: true });
    bridge._onMessage({
      origin: ORIGIN,
      source: contentWindow,
      data: { type: "teamplgpt:hr-tool-request", callId: "j1", spec: { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||timesheet" } } },
    });
    for (let i = 0; i < 50 && replies.length === 0; i++) await new Promise((r) => setImmediate(r));
    expect(bodies.map((b) => b.slice(0, 17))).toEqual(["searchYm=2027-01&", "searchYm=2026-12&"]);
  });

  it("판정은 페이지 설정 staffId를 쓰지 않는다 — 설정이 비어 있어도 팀장이면 조회된다", async () => {
    const tc = { ...CASES.cases.find((c) => c.id === "TD-01"), pageStaffId: undefined };
    const { send, mainCalls } = loadBridge({ ...tc, pageStaffId: "" });
    const reply = await send(JSON.parse(JSON.stringify(tc.request)), "x1");
    expect(reply.ok).toBe(true);
    expect(executedStaffId(mainCalls)).toBe("S-KIM");
  });
});
