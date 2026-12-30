/**
 * 서버 쪽 본인 사번 관문 — hrFetch가 사번 키 없는 HR 요청을 보내지 않는다.
 * kiwibox SQL 다수(근무현황·연장근무 등)는 대상 직원이 비면 조회 권한 범위 직원 전체를 돌려준다.
 * 브리지(위젯·HR 시스템 내부)와 같은 규칙을 서버에도 둔다(다층 방어, specs/017 보안 리뷰 후속).
 */
const path = require("path");

const SHARED = path.resolve(__dirname, "../../../../storage/plugins/agent-skills/_shared");
const { hrFetch, SELF_STAFF_ID_MARKER: SELF } = require(path.join(SHARED, "hrSession.js"));
const { REQUIRED_STAFF_PARAMS, requiredStaffKeys } = require(path.join(SHARED, "staffParams.js"));

function ctxWithTransport() {
  const calls = [];
  return {
    calls,
    ctx: {
      runtimeArgs: {},
      logger: () => {},
      clientToolTransport: async (req) => {
        calls.push(req);
        return { ok: true, status: 200, body: JSON.stringify({ DATA: [{ a: 1 }] }) };
      },
    },
  };
}

describe("hrFetch 본인 사번 관문", () => {
  it("근무현황을 사번 키 없이 요청하면 보내지 않고 안내만 돌려준다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList" } });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toMatch(/본인 정보를 확인할 수 없어/);
  });

  it.each([["OTHER_STAFF_999"], [""], ["  "]])("사번 키 값이 본인 마커가 아니면(%p) 보내지 않는다", async (v) => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: v } });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toBeTruthy();
  });

  it("필수 키가 여러 개인 경로는 하나라도 빠지면 보내지 않는다", async () => {
    const { ctx, calls } = ctxWithTransport();
    await hrFetch(ctx, { path: "/TAADclzVcatnList.do", form: { cmd: "getTAADclzVcatnList1", cmmSearchStaffId: SELF } });
    expect(calls).toHaveLength(0);
  });

  it("월 근무시간(/Home.do)을 사번 키 없이 요청하면 보내지 않는다 (specs/019)", async () => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/Home.do", form: { cmd: "getHomeWorkStatusBarWidgetMap", searchYmd: "2026-10-21" } });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toMatch(/본인 정보를 확인할 수 없어/);
    expect(requiredStaffKeys("/Home.do")).toEqual(["cmmSearchStaffId"]);
  });

  it("본인 마커가 있으면 그대로 보낸다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: SELF } });
    expect(calls).toHaveLength(1);
    expect(res.errorMessage).toBeFalsy();
  });

  it("사번 키가 필요 없는 경로(조직도·결재 건수)는 그대로 보낸다", async () => {
    const { ctx, calls } = ctxWithTransport();
    await hrFetch(ctx, { path: "/getTodoIconCnt.do", form: {} });
    await hrFetch(ctx, { path: "/getMBLHrBassiemOrgList.do", form: {} });
    expect(calls).toHaveLength(2);
  });

  it("서버 직접 호출(폴백)에서도 같은 관문을 지난다", async () => {
    const ctx = { runtimeArgs: { HR_SESSION_COOKIE: "JSESSIONID=x", HR_STAFF_ID: "S1" }, logger: () => {} };
    const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(() => {
      throw new Error("호출되면 안 됨");
    });
    try {
      const res = await hrFetch(ctx, { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList" } });
      expect(res.errorMessage).toMatch(/본인 정보를 확인할 수 없어/);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("연말정산 경로는 컨트롤러별 키(InDctMgr만 searchStaffId)", () => {
    expect(requiredStaffKeys("/YTASummaryMgr2025.do")).toEqual(["cmmSearchStaffId"]);
    expect(requiredStaffKeys("/YTAInDctMgr2024.do")).toEqual(["searchStaffId"]);
    expect(requiredStaffKeys("/getTodoIconCnt.do")).toEqual([]);
    expect(REQUIRED_STAFF_PARAMS["/CTIMcrtfIssuMgr.do"]).toEqual(["staffIdNm"]);
  });
});

// specs/025·026 — 조직원 표시(이름|직위|소속|항목). 계약: 026 contracts/bridge-menu-decision.md
describe("hrFetch 조직원 표시 관문 (specs/025·026)", () => {
  const TEAM = "$TEAM_MEMBER:김철수|||annual_leave_balance";
  const REFUSAL = /다른 직원의 정보는 조회할 수 없어요/;
  const LEAVE = { cmd: "getTAADclzVcatnList1" };

  it("허용 경로에서 사번 칸이 모두 같은 조직원 표시면 브리지로 그대로 보낸다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/TAADclzVcatnList.do", form: { ...LEAVE, staffId: TEAM, cmmSearchStaffId: TEAM } });
    expect(res.errorMessage).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0].form.staffId).toBe(TEAM);
  });

  it("사번 칸에 본인 표시와 조직원 표시가 섞이면 보내지 않는다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: "/TAADclzVcatnList.do", form: { ...LEAVE, staffId: TEAM, cmmSearchStaffId: SELF } });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toBeTruthy();
  });

  it("서로 다른 조직원 표시가 섞여도 보내지 않는다", async () => {
    const { ctx, calls } = ctxWithTransport();
    await hrFetch(ctx, {
      path: "/TAADclzVcatnList.do",
      form: { ...LEAVE, staffId: TEAM, cmmSearchStaffId: "$TEAM_MEMBER:이영희|||annual_leave_balance" },
    });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["/SALSalaryDtstmnMgr.do", { cmd: "getSALSalaryDtstmnMgrList", cmmSearchStaffId: TEAM }],
    ["/PRCHrBassiemMgrTab220.do", { cmd: "getPRCHrBassiemMgrTab220List", staffId: TEAM, cmmSearchStaffId: TEAM, searchStaffId: TEAM }],
    ["/getMBLPrtEmpCard.do", { searchStaffId: TEAM }],
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList3", staffId: TEAM, cmmSearchStaffId: TEAM }],
  ])("근태·휴가 밖 경로(%s)에는 조직원 표시를 보내지 않고 거절한다", async (p, form) => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: p, form });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toMatch(REFUSAL);
  });

  it.each([
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||timesheet" }],
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||work_status" }],
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList2", staffId: "$TEAM_MEMBER:김철수|||leave_requests", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||leave_requests" }],
    ["/getMBLDclzWorkOtSchdulPerson.do", { cmmSearchStaffId: "$TEAM_MEMBER:김철수|||overtime" }],
  ])("026 근태·휴가 경로(%s)는 항목이 맞으면 브리지로 보낸다(최종 허용은 브리지 메뉴 판정)", async (p, form) => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: p, form });
    expect(res.errorMessage).toBeFalsy();
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList2", staffId: "$TEAM_MEMBER:김철수|||annual_leave_balance", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||annual_leave_balance" }],
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||work_hours" }],
    ["/getMBLDclzWorkOtSchdulPerson.do", { cmmSearchStaffId: "$TEAM_MEMBER:김철수|||overtime_limit" }],
  ])("경로와 맞지 않는 항목(%s %p)이면 보내지 않고 거절한다", async (p, form) => {
    const { ctx, calls } = ctxWithTransport();
    const res = await hrFetch(ctx, { path: p, form });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toMatch(REFUSAL);
  });

  it.each(["$TEAM_MEMBER:김철수", "$TEAM_MEMBER:|과장||timesheet", "$TEAM_MEMBER:김$철수|||timesheet", "$TEAM_MEMBER:김철수||", "$TEAM_MEMBER:김철수|||payslip"])(
    "형식이 깨진 조직원 표시(%p)는 보내지 않는다",
    async (bad) => {
      const { ctx, calls } = ctxWithTransport();
      await hrFetch(ctx, { path: "/TAAWrkTimeStatusMgr.do", form: { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: bad } });
      expect(calls).toHaveLength(0);
    }
  );

  it("요청 맥락의 조직원 표시(staffMarker)가 있으면 form의 본인 표시를 그 표시로 바꿔 보낸다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const scoped = Object.assign(Object.create(ctx), { staffMarker: TEAM });
    await hrFetch(scoped, { path: "/TAADclzVcatnList.do", form: { ...LEAVE, staffId: SELF, cmmSearchStaffId: SELF } });
    expect(calls).toHaveLength(1);
    expect(calls[0].form).toMatchObject({ staffId: TEAM, cmmSearchStaffId: TEAM });
    // 원래 맥락은 바뀌지 않는다(동시 요청 섞임 방지)
    expect(ctx.staffMarker).toBeUndefined();
  });

  it("요청 맥락의 조직원 표시가 있는데 근태·휴가 밖 경로면 거절한다", async () => {
    const { ctx, calls } = ctxWithTransport();
    const scoped = Object.assign(Object.create(ctx), { staffMarker: TEAM });
    const res = await hrFetch(scoped, { path: "/SALSalaryDtstmnMgr.do", form: { cmd: "getSALSalaryDtstmnMgrList", cmmSearchStaffId: SELF } });
    expect(calls).toHaveLength(0);
    expect(res.errorMessage).toMatch(REFUSAL);
  });

  it("서버 직접 호출(폴백)에서는 조직원 표시를 kiwibox로 보내지 않고 거절한다", async () => {
    const ctx = { runtimeArgs: { HR_SESSION_COOKIE: "JSESSIONID=x", HR_STAFF_ID: "S1" }, logger: () => {} };
    const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(() => {
      throw new Error("호출되면 안 됨");
    });
    try {
      const res = await hrFetch(ctx, { path: "/TAADclzVcatnList.do", form: { ...LEAVE, staffId: TEAM, cmmSearchStaffId: TEAM } });
      expect(res.errorMessage).toMatch(REFUSAL);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("hrFetch 브리지 판정 회신 변환 (specs/025·026)", () => {
  const TEAM = "$TEAM_MEMBER:김철수|||annual_leave_balance";
  const req = { path: "/TAADclzVcatnList.do", form: { cmd: "getTAADclzVcatnList1", staffId: TEAM, cmmSearchStaffId: TEAM } };
  const ctxReplying = (body) => ({
    runtimeArgs: {},
    logger: () => {},
    clientToolTransport: async () => ({ ok: false, status: 0, body }),
  });

  it("denied → 기존 다른 직원 거절 문구(팀장 여부 비노출)", async () => {
    const res = await hrFetch(ctxReplying("bridge: team member denied"), req);
    expect(res.errorMessage).toBe('> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.');
  });

  it("ambiguous → 직위·소속만 보여 주며 되묻는다", async () => {
    const body = 'bridge: team member ambiguous [{"posNm":"대리","orgNm":"개발팀"},{"posNm":"과장","orgNm":"영업팀"}]';
    const res = await hrFetch(ctxReplying(body), req);
    expect(res.errorMessage).toBe(
      "> ⚠️ 같은 이름의 조직원이 2명 있어요: 김철수 대리(개발팀), 김철수 과장(영업팀). 어느 분인지 직위나 소속을 함께 말씀해 주세요."
    );
  });

  it("ambiguous 목록이 깨졌거나 ID 같은 다른 칸이 있어도 직위·소속 외에는 쓰지 않는다", async () => {
    const leak = 'bridge: team member ambiguous [{"posNm":"대리","orgNm":"개발팀","staffId":"100:2007:SECRET"},{"posNm":"과장"}]';
    const res = await hrFetch(ctxReplying(leak), req);
    expect(res.errorMessage).not.toMatch(/SECRET/);
    expect(res.errorMessage).toMatch(/김철수 대리\(개발팀\), 김철수 과장/);
    const broken = await hrFetch(ctxReplying("bridge: team member ambiguous {not json"), req);
    expect(broken.errorMessage).toMatch(/다른 직원의 정보는 조회할 수 없어요/);
  });

  it("조직원 응답에 내부 ID·사번 칸이 남아 있어도 서버가 지운다(보안 리뷰 M-1 이중 방어)", async () => {
    const body = JSON.stringify({ DATA: [{ STAFF_ID: "100:2007:SECRET", staffNo: "20070133", remDd: "12", inner: [{ workStaffId: "S-L" }] }] });
    const ctx = { runtimeArgs: {}, logger: () => {}, clientToolTransport: async () => ({ ok: true, status: 200, body }) };
    const res = await hrFetch(ctx, req);
    expect(JSON.stringify(res.records)).not.toMatch(/SECRET|20070133|S-L|staff/i);
    expect(res.records).toEqual([{ remDd: "12", inner: [{}] }]);
  });

  it("본인 조회 응답은 서버가 건드리지 않는다", async () => {
    const body = JSON.stringify({ DATA: [{ staffId: "S-ME", remDd: "9" }] });
    const ctx = { runtimeArgs: {}, logger: () => {}, clientToolTransport: async () => ({ ok: true, status: 200, body }) };
    const res = await hrFetch(ctx, {
      path: "/TAADclzVcatnList.do",
      form: { cmd: "getTAADclzVcatnList1", staffId: "$SELF_STAFF_ID", cmmSearchStaffId: "$SELF_STAFF_ID" },
    });
    expect(res.records).toEqual([{ staffId: "S-ME", remDd: "9" }]);
  });

  it("ambiguous final → 조회 불가 안내", async () => {
    const res = await hrFetch(ctxReplying("bridge: team member ambiguous final"), req);
    expect(res.errorMessage).toBe(
      "> ⚠️ 같은 이름·직위·소속의 조직원이 여러 명이라 조회할 수 없어요. HR 담당자에게 문의해 주세요."
    );
  });
});

// specs/026 — 브리지가 "이 항목의 메뉴가 없음"(item denied)으로 회신하면, 연장근무 일자별·근무현황의 월 근무시간처럼
// 일부만 빠져도 되는 호출은 그 부분만 건너뛰고, 그 밖은 기존 거절(contracts/bridge-menu-decision.md §4)
describe("hrFetch item denied 처리 (specs/026)", () => {
  const ITEM_DENIED = "bridge: team member item denied";
  const scopedCtx = (body) => {
    const teamState = { blocked: null };
    const calls = [];
    const base = {
      runtimeArgs: {},
      logger: () => {},
      clientToolTransport: async (req) => {
        calls.push(req);
        return { ok: false, status: 0, body };
      },
    };
    return { ctx: Object.assign(Object.create(base), { teamState }), teamState, calls };
  };

  it("연장근무 일자별 경로 → 건너뜀 신호, 거절로 막지 않음", async () => {
    const { ctx, teamState } = scopedCtx(ITEM_DENIED);
    const res = await hrFetch(ctx, { path: "/getMBLDclzWorkOtSchdulPerson.do", form: { cmmSearchStaffId: "$TEAM_MEMBER:김철수|||overtime" } });
    expect(res).toMatchObject({ itemDenied: true, errorMessage: null, records: null });
    expect(teamState.blocked).toBeNull();
  });

  it("근무현황의 월 근무시간 동반 호출(/Home.do, work_status) → 건너뜀", async () => {
    const { ctx, teamState } = scopedCtx(ITEM_DENIED);
    const res = await hrFetch(ctx, {
      path: "/Home.do",
      form: { cmd: "getHomeWorkStatusBarWidgetMap", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||work_status" },
    });
    expect(res.itemDenied).toBe(true);
    expect(teamState.blocked).toBeNull();
  });

  it.each([
    ["/Home.do", { cmd: "getHomeWorkStatusBarWidgetMap", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||work_hours" }],
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList2", staffId: "$TEAM_MEMBER:김철수|||leave_requests", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||leave_requests" }],
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList", cmmSearchStaffId: "$TEAM_MEMBER:김철수|||timesheet" }],
  ])("그 밖의 경로(%s %p) → 기존 거절 문구, 조회 전체 차단", async (p, form) => {
    const { ctx, teamState } = scopedCtx(ITEM_DENIED);
    const res = await hrFetch(ctx, { path: p, form });
    expect(res.errorMessage).toMatch(/다른 직원의 정보는 조회할 수 없어요/);
    expect(res.itemDenied).toBeFalsy();
    expect(teamState.blocked).toMatch(/다른 직원의 정보는 조회할 수 없어요/);
  });

  it("본인 조회에 item denied 본문이 와도 조직원 처리로 바꾸지 않는다", async () => {
    const { ctx } = scopedCtx(ITEM_DENIED);
    const res = await hrFetch(ctx, { path: "/getMBLDclzWorkOtSchdulPerson.do", form: { cmmSearchStaffId: "$SELF_STAFF_ID" } });
    expect(res.itemDenied).toBeFalsy();
  });
});
