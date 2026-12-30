/* eslint-env jest */
// specs/025·026 — 조직원 표시(마커) 모듈. 계약: 025 contracts/team-member-marker.md, 026 contracts/bridge-menu-decision.md
const {
  TEAM_MEMBER_PREFIX,
  TEAM_QUERY_TYPES,
  resolveTarget,
  teamMemberMarker,
  parseTeamMarker,
  isTeamMarker,
  isTeamMemberRequestAllowed,
  retargetForm,
  describeTarget,
} = require("../../../../storage/plugins/agent-skills/_shared/teamMember");

const SELF = "$SELF_STAFF_ID";

describe("resolveTarget — LLM 인자 검증·정규화", () => {
  it("이름이 없으면 대상 없음(본인 조회)", () => {
    expect(resolveTarget({})).toEqual({ ok: true, target: null });
    expect(resolveTarget({ target_name: "" })).toEqual({ ok: true, target: null });
    expect(resolveTarget({ target_name: "   " })).toEqual({ ok: true, target: null });
  });

  it("직위·소속만 있고 이름이 없으면 위반(본인 조회로 바꾸지 않음, 코드 리뷰 L-6)", () => {
    expect(resolveTarget({ target_position: "과장", target_org: "개발팀" })).toEqual({ ok: false });
    expect(resolveTarget({ target_org: "개발팀" })).toEqual({ ok: false });
    expect(resolveTarget({ target_position: "  " })).toEqual({ ok: true, target: null });
  });

  it("앞뒤 공백 제거·연속 공백 1칸", () => {
    const r = resolveTarget({ target_name: "  김  철수 ", target_position: " 과장 ", target_org: "개발   1팀" });
    expect(r).toEqual({ ok: true, target: { name: "김 철수", position: "과장", org: "개발 1팀" } });
  });

  it("직위·소속 생략 시 빈 문자열", () => {
    expect(resolveTarget({ target_name: "김철수" })).toEqual({
      ok: true,
      target: { name: "김철수", position: "", org: "" },
    });
  });

  it.each(["김$철수", "김:철수", "김|철수", "김\n철수", "김\u0000철수", "a".repeat(31)])(
    "이름 금지 문자·길이 초과는 거절: %p",
    (name) => {
      expect(resolveTarget({ target_name: name })).toEqual({ ok: false });
    }
  );

  it.each([{ target_position: "과|장" }, { target_org: "개발$팀" }, { target_org: "x".repeat(31) }])(
    "직위·소속 위반도 거절: %p",
    (extra) => {
      expect(resolveTarget({ target_name: "김철수", ...extra })).toEqual({ ok: false });
    }
  );

  it("문자열이 아닌 값은 거절", () => {
    expect(resolveTarget({ target_name: 123 })).toEqual({ ok: false });
    expect(resolveTarget({ target_name: "김철수", target_position: ["과장"] })).toEqual({ ok: false });
  });

  it("영문·한글 이름 허용", () => {
    expect(resolveTarget({ target_name: "John Kim" }).ok).toBe(true);
  });
});

describe("teamMemberMarker / parseTeamMarker — 이름|직위|소속|항목 (specs/026)", () => {
  it("네 칸을 | 로 잇는다(항목 = query_type)", () => {
    expect(teamMemberMarker({ name: "김철수", position: "", org: "" }, "timesheet")).toBe(
      "$TEAM_MEMBER:김철수|||timesheet"
    );
    expect(teamMemberMarker({ name: "김철수", position: "과장", org: "개발팀" }, "leave_requests")).toBe(
      "$TEAM_MEMBER:김철수|과장|개발팀|leave_requests"
    );
    expect(TEAM_MEMBER_PREFIX).toBe("$TEAM_MEMBER:");
  });

  it("항목이 조직원 조회 항목이 아니면 만들지 않는다", () => {
    expect(() => teamMemberMarker({ name: "김철수", position: "", org: "" }, "payslip")).toThrow();
    expect(() => teamMemberMarker({ name: "김철수", position: "", org: "" })).toThrow();
  });

  it("왕복 변환", () => {
    const t = { name: "김철수", position: "대리", org: "" };
    expect(parseTeamMarker(teamMemberMarker(t, "work_status"))).toEqual({ ...t, item: "work_status" });
  });

  it("형식이 틀리면 null", () => {
    expect(parseTeamMarker(SELF)).toBeNull();
    expect(parseTeamMarker("$TEAM_MEMBER:김철수")).toBeNull(); // 칸 수 부족
    expect(parseTeamMarker("$TEAM_MEMBER:김철수||")).toBeNull(); // 025 3칸 마커 — 항목 없음
    expect(parseTeamMarker("$TEAM_MEMBER:|과장||timesheet")).toBeNull(); // 이름 없음
    expect(parseTeamMarker("$TEAM_MEMBER:김철수|||")).toBeNull(); // 항목 빈 값
    expect(parseTeamMarker("$TEAM_MEMBER:김철수|||payslip")).toBeNull(); // 모르는 항목
    expect(parseTeamMarker("$TEAM_MEMBER:김철수|||constructor")).toBeNull();
    expect(parseTeamMarker("$TEAM_MEMBER:a|b|c|timesheet|e")).toBeNull();
    expect(parseTeamMarker(null)).toBeNull();
  });

  it("isTeamMarker", () => {
    expect(isTeamMarker("$TEAM_MEMBER:김철수|||timesheet")).toBe(true);
    expect(isTeamMarker(SELF)).toBe(false);
    expect(isTeamMarker(undefined)).toBe(false);
  });

  it("TEAM_QUERY_TYPES — hr-attendance 근태·휴가 8종(specs/026)", () => {
    expect([...TEAM_QUERY_TYPES].sort()).toEqual(
      ["annual_leave_balance", "leave_requests", "overtime", "overtime_limit", "timesheet", "work_calendar", "work_hours", "work_status"]
    );
  });
});

// 헌장 VII — 문자열 유틸은 한글 경계 테스트 필수
describe("한글 경계 (헌장 VII)", () => {
  it("자모 분리(NFD) 입력은 완성형(NFC)으로 정규화", () => {
    const nfd = "김철수".normalize("NFD");
    expect(nfd).not.toBe("김철수");
    expect(resolveTarget({ target_name: nfd }).target.name).toBe("김철수");
    expect(resolveTarget({ target_org: "개발팀".normalize("NFD"), target_name: "김철수" }).target.org).toBe("개발팀");
  });

  it("완성형 30자는 허용, 31자는 거절(자모 분리 입력도 정규화 후 길이)", () => {
    const n30 = "가".repeat(30);
    expect(resolveTarget({ target_name: n30 }).ok).toBe(true);
    expect(resolveTarget({ target_name: n30.normalize("NFD") }).target.name).toBe(n30);
    expect(resolveTarget({ target_name: "가".repeat(31) }).ok).toBe(false);
  });

  it("한글+공백·괄호·영문 혼합 이름·소속", () => {
    const t = resolveTarget({ target_name: "김 철수", target_org: "개발팀(판교)", target_position: "책임 (4급)" }).target;
    expect(t).toEqual({ name: "김 철수", position: "책임 (4급)", org: "개발팀(판교)" });
    expect(parseTeamMarker(teamMemberMarker(t, "timesheet"))).toEqual({ ...t, item: "timesheet" });
  });

  it("마커 안의 자모 분리 값은 조작으로 보고 거절", () => {
    expect(parseTeamMarker(`$TEAM_MEMBER:${"김철수".normalize("NFD")}|||timesheet`)).toBeNull();
  });
});

describe("isTeamMemberRequestAllowed — 경로·cmd·항목 (specs/026 contracts §1)", () => {
  it.each([
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList1" }, "annual_leave_balance"],
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList2" }, "leave_requests"],
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList" }, "timesheet"],
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList" }, "work_status"],
    ["/Home.do", { cmd: "getHomeWorkStatusBarWidgetMap" }, "work_hours"],
    ["/Home.do", { cmd: "getHomeWorkStatusBarWidgetMap" }, "work_status"],
    ["/TAADclzWorkSearchCldr.do", { cmd: "getTAADclzWorkSearchCldr" }, "work_calendar"],
    ["/getMBLDclzWorkOtSchdul.do", {}, "overtime"],
    ["/getMBLDclzWorkOtSchdul.do", {}, "overtime_limit"],
    ["/getMBLDclzWorkOtSchdulPerson.do", {}, "overtime"],
  ])("허용: %s %p %s", (path, form, item) => {
    expect(isTeamMemberRequestAllowed(path, form, item)).toBe(true);
  });

  it.each([
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList2" }, "annual_leave_balance"], // 경로와 항목 불일치
    ["/TAAWrkTimeStatusMgr.do", { cmd: "getTAAWrkTimeStatusMgrList" }, "work_hours"],
    ["/getMBLDclzWorkOtSchdulPerson.do", {}, "overtime_limit"], // 한도 조회는 일자별을 부르지 않는다
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList1" }, undefined],
    ["/SALSalaryDtstmnMgr.do", { cmd: "getSALSalaryDtstmnMgrList" }, "timesheet"],
    ["/PRCHrBassiemMgrTab220.do", { cmd: "getPRCHrBassiemMgrTab220List" }, "timesheet"],
    ["/getMBLPrtEmpCard.do", {}, "timesheet"],
    ["/TAADclzWorkOtSchdul.do", { cmd: "getTAADclzWorkOtSchdulList" }, "overtime"],
    ["/Home.do", { cmd: "getHomeManagerOrgMemberList" }, "work_hours"],
    ["/TAADclzVcatnList.do", { cmd: "getTAADclzVcatnList3" }, "leave_requests"],
    ["/TAADclzVcatnList.do", {}, "leave_requests"],
    ["/getMBLDclzWorkOtSchdul.do", { cmd: "anything" }, "overtime"],
    ["/constructor", {}, "timesheet"],
  ])("거부: %s %p %s", (path, form, item) => {
    expect(isTeamMemberRequestAllowed(path, form, item)).toBe(false);
  });
});

describe("retargetForm — 본인 표시를 조직원 표시로", () => {
  it("사번 칸의 본인 표시만 바꾸고 원본은 그대로 둔다", () => {
    const form = { cmd: "x", staffId: SELF, cmmSearchStaffId: SELF, searchYm: "202612" };
    const marker = "$TEAM_MEMBER:김철수||";
    const out = retargetForm(form, marker, SELF);
    expect(out).toEqual({ cmd: "x", staffId: marker, cmmSearchStaffId: marker, searchYm: "202612" });
    expect(form.staffId).toBe(SELF);
  });

  it("사번 칸이 아닌 곳의 같은 문자열은 바꾸지 않는다", () => {
    const out = retargetForm({ note: SELF, searchId: SELF }, "$TEAM_MEMBER:a||", SELF);
    expect(out).toEqual({ note: SELF, searchId: "$TEAM_MEMBER:a||" });
  });
});

describe("describeTarget — 결과 첫 줄", () => {
  it("이름만 / 직위 / 소속", () => {
    expect(describeTarget({ name: "김철수", position: "", org: "" })).toBe("김철수");
    expect(describeTarget({ name: "김철수", position: "과장", org: "" })).toBe("김철수 과장");
    expect(describeTarget({ name: "김철수", position: "과장", org: "개발팀" })).toBe("김철수 과장 (개발팀)");
    expect(describeTarget({ name: "김철수", position: "", org: "개발팀" })).toBe("김철수 (개발팀)");
  });
});
