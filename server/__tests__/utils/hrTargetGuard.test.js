/* eslint-env jest */
// specs/025·026 — target_name이 hr-attendance 근태·휴가 8종 밖으로 새지 않게 막는 서버 공통 가드(025 research R4).
// 급여 등 다른 HR handler는 target_name을 모르고 무시해 "본인" 데이터를 돌려주므로, 실행 전에 막아야 한다.
const { targetGuardResult, TEAM_QUERY_TYPES, hasTargetName } = require("../../utils/hrTargetGuard");

const REFUSAL = '> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.';

describe("targetGuardResult", () => {
  const EIGHT = ["annual_leave_balance", "leave_requests", "timesheet", "work_status", "work_hours", "work_calendar", "overtime", "overtime_limit"];

  it("팀원 조회 허용 query_type — 근태·휴가 8종(specs/026, 최종 허용은 브리지 메뉴 판정)", () => {
    expect([...TEAM_QUERY_TYPES].sort()).toEqual([...EIGHT].sort());
  });

  it.each(EIGHT)("hr-attendance %s + target_name → 통과(null)", (qt) => {
    expect(targetGuardResult("hr-attendance", { query_type: qt, target_name: "김철수" })).toBeNull();
  });

  it("서버 가드 집합과 _shared/teamMember TEAM_QUERY_TYPES가 같다", () => {
    const { TEAM_QUERY_TYPES: shared } = require("../../storage/plugins/agent-skills/_shared/teamMember");
    expect([...TEAM_QUERY_TYPES].sort()).toEqual([...shared].sort());
  });

  it("target_name이 없거나 비어 있으면 어떤 skill이든 통과", () => {
    expect(targetGuardResult("hr-salary", { query_type: "payslip" })).toBeNull();
    expect(targetGuardResult("hr-salary", { query_type: "payslip", target_name: "" })).toBeNull();
    expect(targetGuardResult("hr-salary", { query_type: "payslip", target_name: "   " })).toBeNull();
    expect(targetGuardResult("hr-salary", { query_type: "payslip", target_name: null })).toBeNull();
  });

  it.each([
    ["hr-salary", { query_type: "payslip" }],
    ["hr-personnel", { query_type: "profile" }],
    ["hr-year-end-tax", { query_type: "summary" }],
    ["hr-approval", { query_type: "drafted" }],
    ["hr-certificate", { query_type: "list" }],
    ["hr-welfare", { query_type: "loan" }],
  ])("다른 HR skill(%s)에 target_name → 실행 없이 거절", (skill, args) => {
    expect(targetGuardResult(skill, { ...args, target_name: "김철수" })).toBe(REFUSAL);
  });

  it.each(["vacation_calendar", "unknown", undefined, "constructor"])(
    "hr-attendance의 8종 밖 query_type(%p) + target_name → 거절",
    (qt) => {
      expect(targetGuardResult("hr-attendance", { query_type: qt, target_name: "김철수" })).toBe(REFUSAL);
    }
  );

  it("target_name이 문자열이 아니면 거절", () => {
    expect(targetGuardResult("hr-attendance", { query_type: "timesheet", target_name: 1 })).toBe(REFUSAL);
    expect(targetGuardResult("hr-attendance", { query_type: "timesheet", target_name: ["김"] })).toBe(REFUSAL);
  });

  it("인자가 JSON 문자열이어도 같은 판정", () => {
    expect(
      targetGuardResult("hr-salary", JSON.stringify({ query_type: "payslip", target_name: "김철수" }))
    ).toBe(REFUSAL);
    expect(
      targetGuardResult("hr-attendance", JSON.stringify({ query_type: "overtime", target_name: "김철수" }))
    ).toBeNull();
  });

  it("JSON이 깨진 문자열 인자는 판정하지 않는다(target 없음으로 봄 — handler가 인자 오류 처리)", () => {
    expect(targetGuardResult("hr-salary", "{not json")).toBeNull();
  });

  it("경로처럼 생긴 tool 이름도 skill id로 판정", () => {
    expect(targetGuardResult("./hr-salary/", { query_type: "payslip", target_name: "김철수" })).toBe(REFUSAL);
    expect(targetGuardResult("hr-attendance", { query_type: "overtime_limit", target_name: "김철수" })).toBeNull();
  });

  it("거절 문구는 서버 안내(hrSelfDataNotice)·skill handler(otherEmployee)와 같다", () => {
    const { OTHER_EMPLOYEE_REFUSAL: notice } = require("../../utils/hrSelfDataNotice");
    const { OTHER_EMPLOYEE_REFUSAL: skill } = require("../../storage/plugins/agent-skills/_shared/otherEmployee");
    expect(REFUSAL).toBe(notice);
    expect(REFUSAL).toBe(skill);
  });

  // 보안 리뷰 L-1 — 이름 변형으로 가드를 지나지 못하게
  it.each([
    ["hr-salary", { query_type: "payslip", employee_name: "김철수" }],
    ["hr-salary", { query_type: "payslip", targetName: "김철수" }],
    ["hr-attendance", { query_type: "timesheet", targetName: "김철수" }],
    ["hr-attendance", { query_type: "timesheet", staff_id: "100:2007" }],
    ["hr-attendance", { query_type: "timesheet", emp_no: "20070133" }],
    ["hr-personnel", { query_type: "profile", name: "김철수" }],
    ["hr-personnel", { query_type: "profile", 직원: "김철수" }],
    ["hr-salary", { query_type: "payslip", target: "김철수" }],
  ])("사람을 가리키는 다른 인자(%s %p)는 거절", (skill, args) => {
    expect(targetGuardResult(skill, args)).toBe(REFUSAL);
  });

  it("사람을 가리키는 인자라도 값이 비어 있으면 통과", () => {
    expect(targetGuardResult("hr-salary", { query_type: "payslip", employee_name: "" })).toBeNull();
    expect(targetGuardResult("hr-salary", { query_type: "payslip", employee_name: null })).toBeNull();
  });

  it("기존 HR 파라미터는 사람 인자로 보지 않는다", () => {
    expect(targetGuardResult("hr-salary", { query_type: "payslip", year_month: "202612", pay_item: "X" })).toBeNull();
    expect(targetGuardResult("hr-personnel", { query_type: "org_members", org_cd: "0303", date: "오늘" })).toBeNull();
    expect(targetGuardResult("hr-year-end-tax", { query_type: "summary", cal_yy: "2025" })).toBeNull();
  });

  it("tool 이름 대소문자를 무시한다", () => {
    expect(targetGuardResult("HR-SALARY", { query_type: "payslip", target_name: "김철수" })).toBe(REFUSAL);
    expect(targetGuardResult("HR-Attendance", { query_type: "overtime", target_name: "김철수" })).toBeNull();
  });

  it("근태가 아닌 HR skill에 직위·소속만 와도 거절(코드 리뷰 L-6)", () => {
    expect(targetGuardResult("hr-salary", { query_type: "payslip", target_org: "개발팀" })).toBe(REFUSAL);
    expect(targetGuardResult("hr-personnel", { query_type: "profile", target_position: "과장" })).toBe(REFUSAL);
  });

  it("hr-attendance에 이름 없이 직위·소속만 오면 거절", () => {
    expect(targetGuardResult("hr-attendance", { query_type: "overtime", target_position: "과장" })).toBe(REFUSAL);
  });

  it("hasTargetName — 객체·JSON 문자열·빈 값", () => {
    expect(hasTargetName({ target_name: "김철수" })).toBe(true);
    expect(hasTargetName('{"target_name":"김철수"}')).toBe(true);
    expect(hasTargetName({ target_name: "  " })).toBe(false);
    expect(hasTargetName("{broken")).toBe(false);
  });

  it("현재 HR skill 7종의 파라미터는 사람 인자로 오인하지 않는다(코드 리뷰 L-7 — 파라미터 추가 시 이 테스트가 깨진다)", () => {
    const fs = require("fs");
    const path = require("path");
    const dir = path.resolve(__dirname, "../../storage/plugins/agent-skills");
    const skills = fs.readdirSync(dir).filter((d) => d.startsWith("hr-") && fs.existsSync(path.join(dir, d, "plugin.json")));
    expect(skills.length).toBeGreaterThanOrEqual(7);
    for (const s of skills) {
      const params = Object.keys(require(path.join(dir, s, "plugin.json")).entrypoint.params);
      const args = Object.fromEntries(params.filter((k) => !k.startsWith("target_")).map((k) => [k, "x"]));
      args.query_type = s === "hr-attendance" ? "overtime" : "x";
      expect([s, targetGuardResult(s, args)]).toEqual([s, null]);
    }
  });

  it("HR이 아닌 tool은 건드리지 않는다", () => {
    expect(targetGuardResult("web-browsing", { target_name: "김철수" })).toBeNull();
  });
});
