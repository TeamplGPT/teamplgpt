/**
 * hr-attendance 조직원 조회(specs/025·026) — target_name이 있으면 모든 kiwibox 요청의 사번 칸이
 * 같은 조직원 표시(이름|직위|소속|항목)가 되고, 결과 첫 줄에 조회 대상을 밝힌다. 없으면 기존 본인 조회 그대로.
 * 항목별 최종 허용은 브리지의 5240 메뉴 판정(026). 메뉴가 없으면 브리지가 item denied를 돌려주고,
 * 연장근무 날짜별·근무현황의 월 근무시간은 그 부분만 빠진다.
 */
const { freezeClock, runHandler } = require("./helpers/hrHandlerHarness");

const SELF = "$SELF_STAFF_ID";
const STAFF_KEYS = ["staffId", "cmmSearchStaffId", "searchStaffId", "searchId", "staffIdNm"];
const REFUSAL = '> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.';

const LEAVE_ROWS = { DATA: [{ workNm: "연차", creDd: "15", useDd: "3", remDd: "12" }] };
const OT_ROWS = { DATA: [{ lmtOt: 12, useOt: 4, remOt: 8, lmtOt2: 52, useOt2: 10, remOt2: 42 }] };
const ITEM_DENIED = { __raw: { ok: false, status: 0, body: "bridge: team member item denied" } };
const PERSON = "/getMBLDclzWorkOtSchdulPerson.do";
const mk = (qt, pos = "", org = "") => `$TEAM_MEMBER:김철수|${pos}|${org}|${qt}`;

function staffValues(calls) {
  return calls.flatMap((c) => STAFF_KEYS.filter((k) => k in c.form).map((k) => c.form[k]));
}

beforeEach(() => freezeClock());
afterEach(() => jest.useRealTimers());

describe("hr-attendance 조직원 조회 (specs/025·026)", () => {
  it("연차잔여 — 사번 칸 전부가 조직원 표시, 첫 줄에 조회 대상", async () => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: "김철수" },
      () => LEAVE_ROWS
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].form).toMatchObject({ staffId: mk("annual_leave_balance"), cmmSearchStaffId: mk("annual_leave_balance") });
    const lines = output.split("\n").filter(Boolean);
    expect(lines[0]).toMatch(/^## /);
    expect(lines[1]).toBe("> 조회 대상: 김철수");
  });

  // 근태·휴가 8종(specs/026) — 서버는 모두 브리지로 보내고, 항목별 허용은 브리지 메뉴 판정
  it.each([
    ["annual_leave_balance", {}],
    ["leave_requests", {}],
    ["timesheet", {}],
    ["timesheet", { date: "어제" }],
    ["work_status", {}],
    ["work_hours", {}],
    ["work_calendar", { date: "이번 주" }],
    ["overtime", {}],
    ["overtime", { year_month: "2026-03" }],
    ["overtime_limit", {}],
    ["overtime_limit", { date: "이번 주" }],
  ])("%s %p — 모든 사번 칸이 같은 조직원 표시(항목 = query_type), 본인 표시 없음", async (qt, extra) => {
    const { calls } = await runHandler("hr-attendance", { query_type: qt, target_name: "김철수", ...extra }, () => OT_ROWS);
    expect(calls.length).toBeGreaterThan(0);
    expect(staffValues(calls).every((v) => v === mk(qt))).toBe(true);
  });

  it("연장근무(overtime)는 날짜별 내역도 요청한다 — 메뉴 판정은 브리지", async () => {
    const { calls } = await runHandler("hr-attendance", { query_type: "overtime", target_name: "김철수" }, () => OT_ROWS);
    expect(calls.some((c) => c.path === PERSON)).toBe(true);
  });

  it("연장근무 한도(overtime_limit)는 날짜별 내역을 부르지 않는다(한도 질문)", async () => {
    const { calls } = await runHandler("hr-attendance", { query_type: "overtime_limit", target_name: "김철수" }, () => OT_ROWS);
    expect(calls.some((c) => c.path === PERSON)).toBe(false);
  });

  it.each([[{}], [{ date: "어제" }], [{ year_month: "2026-03" }]])(
    "날짜별 내역 메뉴가 없으면(item denied) 한도·사용·잔여 표 + 생략 안내 한 줄, 거절 아님 %p",
    async (extra) => {
      const { output } = await runHandler("hr-attendance", { query_type: "overtime", target_name: "김철수", ...extra }, (req) =>
        req.path === PERSON ? ITEM_DENIED : OT_ROWS
      );
      expect(output).toContain("> 조회 대상: 김철수");
      expect(output).toContain("| 구분 | 한도 | 사용 | 잔여 |");
      expect(output).toContain("> 날짜별 연장근무 내역은 조회 권한이 없어 한도·사용·잔여만 보여 드려요.");
      expect(output).not.toMatch(/기록이 없습니다|다른 직원의 정보/);
    }
  );

  it("근무현황의 월 근무시간 메뉴가 없으면(item denied) 근무시간 부분만 빠지고 근무현황은 그대로", async () => {
    const WS = { DATA: [{ workYmd: "20261019", week: "MON", workComment: "출근", mark: "NORMAL", baseStaTime: "0900", baseEndTime: "1800", inTime: "0855", outTime: "1810" }] };
    const { output } = await runHandler("hr-attendance", { query_type: "work_status", target_name: "김철수" }, (req) =>
      req.path === "/Home.do" ? ITEM_DENIED : WS
    );
    expect(output).toMatch(/^## HR 근태 - 근무현황/);
    expect(output).toContain("> 조회 대상: 김철수");
    expect(output).not.toMatch(/누적 근로|근무시간을 조회하지 못했습니다|다른 직원의 정보/);
  });

  it.each([
    ["timesheet", "/TAAWrkTimeStatusMgr.do"],
    ["work_hours", "/Home.do"],
    ["leave_requests", "/TAADclzVcatnList.do"],
    ["work_calendar", "/TAADclzWorkSearchCldr.do"],
  ])("%s 메뉴가 없으면(item denied) 거절 문구만", async (qt) => {
    const { output } = await runHandler("hr-attendance", { query_type: qt, target_name: "김철수" }, () => ITEM_DENIED);
    expect(output).toBe(REFUSAL);
  });

  it("직위·소속을 함께 주면 마커 2·3번째 칸과 첫 줄에 들어간다", async () => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: "김철수", target_position: "과장", target_org: "개발팀" },
      () => LEAVE_ROWS
    );
    expect(calls[0].form.staffId).toBe(mk("annual_leave_balance", "과장", "개발팀"));
    expect(output).toContain("> 조회 대상: 김철수 과장 (개발팀)");
  });

  it("직위만 줘도 동작한다", async () => {
    const { calls } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: "김철수", target_position: "대리" },
      () => LEAVE_ROWS
    );
    expect(calls[0].form.staffId).toBe(mk("annual_leave_balance", "대리"));
  });

  it("이름 없이 직위·소속만 오면 본인 조회로 바꾸지 않고 거절(코드 리뷰 L-6)", async () => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_position: "과장" },
      () => LEAVE_ROWS
    );
    expect(calls).toHaveLength(0);
    expect(output).toBe(REFUSAL);
  });

  it("target_name이 없으면 기존 본인 조회 그대로, 조회 대상 줄 없음", async () => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance" },
      () => LEAVE_ROWS
    );
    expect(staffValues(calls).every((v) => v === SELF)).toBe(true);
    expect(output).not.toContain("조회 대상:");
  });

  it.each(["김$철수", "김|철수", "a".repeat(31), 42])("형식 위반 target_name(%p)은 HR 호출 없이 거절", async (bad) => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: bad },
      () => LEAVE_ROWS
    );
    expect(calls).toHaveLength(0);
    expect(output).toBe(REFUSAL);
  });

  it("브리지가 거절하면 거절 문구만 — 조회 대상 줄을 붙이지 않는다", async () => {
    const { output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: "김철수" },
      () => ({ __raw: { ok: false, status: 0, body: "bridge: team member denied" } })
    );
    expect(output).toBe(REFUSAL);
  });

  // 위젯 E2E EC-ALLOW-35 — 연장근무 모듈은 조회 실패를 "—" 표로 그릴 수 있다. 팀원 판정 거절이면 표·조회 대상 줄 없이 거절 문구만
  it.each([
    ["annual_leave_balance", {}],
    ["overtime", {}],
    ["overtime_limit", {}],
    ["overtime", { year_month: "올해" }],
    ["overtime", { year_month: "2026-03" }],
  ])("%s %p — 브리지 거절이면 거절 문구만 돌려준다", async (qt, extra) => {
    const { output } = await runHandler(
      "hr-attendance",
      { query_type: qt, target_name: "김철수", ...extra },
      () => ({ __raw: { ok: false, status: 0, body: "bridge: team member denied" } })
    );
    expect(output).toBe(REFUSAL);
  });

  it("서버 폴백(조직원 조회 미지원)에서도 연장근무는 거절 문구만", async () => {
    const handler = require("../../../../storage/plugins/agent-skills/hr-attendance/handler.js").runtime.handler;
    const ctx = {
      runtimeArgs: { HR_SESSION_COOKIE: "JSESSIONID=x", HR_STAFF_ID: "S1", HR_WKAREA_CD: "1000" },
      introspect: () => {},
      logger: () => {},
    };
    const spy = jest.spyOn(global, "fetch").mockImplementation(() => {
      throw new Error("호출되면 안 됨");
    });
    try {
      expect(await handler.call(ctx, { query_type: "overtime", target_name: "김철수" })).toBe(REFUSAL);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("동명이인 되묻기도 그대로 전달한다", async () => {
    const { output } = await runHandler(
      "hr-attendance",
      { query_type: "annual_leave_balance", target_name: "김철수" },
      () => ({
        __raw: {
          ok: false,
          status: 0,
          body: 'bridge: team member ambiguous [{"posNm":"대리","orgNm":"개발팀"},{"posNm":"과장","orgNm":"영업팀"}]',
        },
      })
    );
    expect(output).toBe(
      "> ⚠️ 같은 이름의 조직원이 2명 있어요: 김철수 대리(개발팀), 김철수 과장(영업팀). 어느 분인지 직위나 소속을 함께 말씀해 주세요."
    );
  });

  it("조직 휴가캘린더(vacation_calendar)는 target_name이 있어도 거절 유지", async () => {
    const { calls, output } = await runHandler(
      "hr-attendance",
      { query_type: "vacation_calendar", target_name: "김철수" },
      () => LEAVE_ROWS
    );
    expect(calls).toHaveLength(0);
    expect(output).toBe(REFUSAL);
  });
});
