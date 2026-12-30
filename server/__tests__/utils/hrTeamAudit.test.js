/* eslint-env jest */
// specs/026 FR-018 — 조직원 조회 감사 기록. 계약: specs/026-team-leader-menu-items/contracts/team-audit-log.md
const { teamLookupEvent, recordTeamLookup, outcomeOf } = require("../../utils/hrTeamAudit");

const REFUSAL = '> ⚠️ 다른 직원의 정보는 조회할 수 없어요. 본인 정보는 "내 연차 알려줘"처럼 물어봐 주세요.';
const TABLE = "## HR 근태 - 출퇴근 기록\n\n> 조회 대상: 김철수\n\n| 일자 | 출근 | 퇴근 |\n|---|---|---|\n| 2026-12-29 | 08:57 | 18:12 |";

describe("outcomeOf — tool 결과 분류", () => {
  it.each([
    [REFUSAL, "denied"],
    ["> ⚠️ 같은 이름의 조직원이 2명 있어요: 김철수 대리(개발팀), 김철수 과장(영업팀). 어느 분인지 …", "ambiguous"],
    ["> ⚠️ 같은 이름·직위·소속의 조직원이 여러 명이라 조회할 수 없어요. HR 담당자에게 문의해 주세요.", "ambiguous_final"],
    ["> ⚠️ HR 세션이 만료되었거나 로그인 페이지로 이동되었습니다.", "error"],
    ["> ⚠️ **출퇴근 기록** 조회 결과가 존재하지 않습니다.", "error"],
    [TABLE, "allowed"],
    ["", "error"],
    [undefined, "error"],
  ])("%p → %s", (result, outcome) => {
    expect(outcomeOf(result)).toBe(outcome);
  });
});

describe("teamLookupEvent — 기록 내용", () => {
  const base = { toolName: "hr-attendance", mode: "embed", requester: "sess-1", workspace: "hr" };

  it("target_name이 있는 HR 호출이면 사람·항목·결과만 남긴다", () => {
    const ev = teamLookupEvent({
      ...base,
      args: { query_type: "timesheet", target_name: "김철수", target_position: "대리", target_org: "개발팀" },
      result: TABLE,
    });
    expect(ev).toEqual({
      skill: "hr-attendance",
      queryType: "timesheet",
      targetName: "김철수",
      targetPosition: "대리",
      targetOrg: "개발팀",
      outcome: "allowed",
      mode: "embed",
      requester: "sess-1",
      workspace: "hr",
    });
  });

  it("조회 결과 데이터(시각·사유 등)와 내부 ID·사번은 남기지 않는다", () => {
    const ev = teamLookupEvent({ ...base, args: '{"query_type":"leave_requests","target_name":"김철수"}', result: TABLE });
    const text = JSON.stringify(ev);
    expect(text).not.toMatch(/08:57|18:12|2026-12-29|조회 대상/);
    expect(text).not.toMatch(/staffId|S-KIM|staffNo/i);
  });

  it("target_name이 없거나 HR tool이 아니면 기록하지 않는다", () => {
    expect(teamLookupEvent({ ...base, args: { query_type: "timesheet" }, result: TABLE })).toBeNull();
    expect(teamLookupEvent({ ...base, toolName: "web-browsing", args: { target_name: "김철수" }, result: "x" })).toBeNull();
  });

  it("가드가 막은 다른 skill 호출(hr-salary + target_name)도 기록한다", () => {
    const ev = teamLookupEvent({ ...base, toolName: "hr-salary", args: { query_type: "payslip", target_name: "김철수" }, result: REFUSAL });
    expect(ev).toMatchObject({ skill: "hr-salary", queryType: "payslip", outcome: "denied" });
  });

  it("이름·직위·소속은 제어문자를 빼고 30자까지만(인자 조작 대비)", () => {
    const ev = teamLookupEvent({ ...base, args: { query_type: "timesheet", target_name: `김\n철수${"가".repeat(40)}` }, result: REFUSAL });
    expect(ev.targetName).not.toMatch(/\n/);
    expect(ev.targetName.length).toBeLessThanOrEqual(30);
  });

  it("다른 직원 지칭 인자(employee_name 등)로 가드가 막은 호출은 target_name이 없어도 기록(코드 리뷰 026 L-5)", () => {
    const ev = teamLookupEvent({ ...base, toolName: "hr-salary", args: { query_type: "payslip", employee_name: "김철수" }, result: REFUSAL, guarded: true });
    expect(ev).toMatchObject({ skill: "hr-salary", outcome: "denied", targetName: "" });
    expect(teamLookupEvent({ ...base, toolName: "hr-salary", args: { query_type: "payslip" }, result: "x" })).toBeNull();
  });

  it("query_type도 제어문자를 빼고 30자까지(보안 리뷰 026 LOW-2)", () => {
    const ev = teamLookupEvent({ ...base, args: { query_type: `time\nsheet${"x".repeat(40)}`, target_name: "김철수" }, result: REFUSAL });
    expect(ev.queryType).not.toMatch(/\n/);
    expect(ev.queryType.length).toBeLessThanOrEqual(30);
  });

  it("빈 직위·소속은 남기지 않는다", () => {
    const ev = teamLookupEvent({ ...base, args: { query_type: "timesheet", target_name: "김철수" }, result: REFUSAL });
    expect(ev).not.toHaveProperty("targetPosition");
    expect(ev).not.toHaveProperty("targetOrg");
  });
});

describe("recordTeamLookup — 저장", () => {
  it("이벤트 이름 hr_team_member_lookup으로 한 건 저장", async () => {
    const logEvent = jest.fn().mockResolvedValue({});
    await recordTeamLookup(
      { toolName: "hr-attendance", args: { query_type: "timesheet", target_name: "김철수" }, result: TABLE, mode: "chat", userId: 7 },
      logEvent
    );
    expect(logEvent).toHaveBeenCalledTimes(1);
    expect(logEvent.mock.calls[0][0]).toBe("hr_team_member_lookup");
    expect(logEvent.mock.calls[0][1]).toMatchObject({ outcome: "allowed", queryType: "timesheet" });
    expect(logEvent.mock.calls[0][2]).toBe(7);
  });

  it("기록 대상이 아니면 저장하지 않는다", async () => {
    const logEvent = jest.fn();
    await recordTeamLookup({ toolName: "hr-attendance", args: { query_type: "timesheet" }, result: TABLE, mode: "chat" }, logEvent);
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("저장 실패는 삼킨다(조회를 막지 않음)", async () => {
    const logEvent = jest.fn().mockRejectedValue(new Error("db down"));
    await expect(
      recordTeamLookup({ toolName: "hr-attendance", args: { query_type: "timesheet", target_name: "김철수" }, result: TABLE, mode: "chat" }, logEvent)
    ).resolves.toBeUndefined();
  });
});
