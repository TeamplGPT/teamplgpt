// hr-attendance/handler.js
// 5240 HR(kiwibox) 조회 — R1 클라이언트 위임 정본 + 서버 폴백 (specs/001·003·011).
// 근거 카탈로그: $KIWIBOX/spec-docs/SYS/CMM/cmmAiAssistantToolEndpoints.md (신판)
//   $KIWIBOX 경로를 모르면 사용자에게 묻거나 아래로 찾는다. 절대경로를 코드에 박지 말 것.
//   find ~ -maxdepth 7 -path "*spec-docs/SYS/CMM/cmmAiAssistantToolEndpoints.md" 2>/dev/null
//   (절차 원본: HR-SKILL-GUIDE.md "0. 사전 준비")
//  - 일일 근태 정본 = TAA-1410 근태현황(§2.1). 휴가/연차 정본 = TAADclzVcatnList
//    List1/List2(§3, 모바일 getMBL* 미사용 판정). BODY는 실측 성공 본문 전량(임의 축약 금지).
//  - 대상 식별자는 LLM 미노출: $SELF_STAFF_ID 마커 → 브리지(ssnStaffId) 또는
//    HR_STAFF_ID(서버 폴백)가 kiwibox 내부 STAFF_ID로 치환. self 강제(카탈로그 §0).
const { resolveDateParam } = require("../_shared/dateResolver");
const { resolveYearPeriod } = require("../_shared/periodResolver");
const { OTHER_EMPLOYEE_REFUSAL, isBlockedQueryType } = require("../_shared/otherEmployee");
const { resolveTarget, teamMemberMarker, describeTarget, TEAM_QUERY_TYPES } = require("../_shared/teamMember");
const { periodProblem, UNRESOLVED_DATE } = require("../_shared/periodCheck");
const { resolveDateRange, inRange, monthsOf, topicParticle } = require("../_shared/dateRange");
const { prepareAttendanceTable, DAY_TABLE_LINE, ISSUE_SUMMARY_LINE } = require("../_shared/attendanceDisplay");
const {
  runMonthly,
  monthlyPeriod,
  withPeriodHeader,
  appendBeforeAnswerGuide,
} = require("../_shared/yearQuery");
const { planOvertime, runOvertime } = require("../_shared/overtimeStatus");
const { planWorkHours, runWorkHours, workHoursBlock, planYm } = require("../_shared/workHours");
const {
  hrFetch,
  monthRange,
  todayDashed,
  todayYmd,
  SELF_STAFF_ID_MARKER,
} = require("../_shared/hrSession");

// period: "range"=searchBaseSYmd/EYmd, "range-alt"=searchSYmd/EYmd,
//         "range-both"=둘 다(§2.1 실측), "ym"=searchYm, "none"
// staffParam: 문자열 또는 배열(다중 사번 파라미터 동시 마커 주입)
// leaveBody: §3 휴가 공통 BODY(wkareaCd·휴가/회계연도 범위·searchBaseYmd·chkAppYn) 주입
// baseYmdDashed: searchBaseYmd={오늘 YYYY-MM-DD} 주입 (§2.2)
const ENDPOINT_MAP = {
  timesheet: {
    path: "/TAAWrkTimeStatusMgr.do", cmd: "getTAAWrkTimeStatusMgrList", // TAA-1410 정본(§2.1)
    period: "range-both", staffParam: "cmmSearchStaffId", gate: true,
  },
  work_status: {
    path: "/TAAWrkTimeStatusMgr.do", cmd: "getTAAWrkTimeStatusMgrList",
    period: "range-both", staffParam: "cmmSearchStaffId", gate: true,
  },
  work_calendar: {
    // SQL(getTAADclzWorkSearchCldr) 필수 파라미터 = searchYm + searchId + searchSYmd/EYmd.
    // searchSYmd/EYmd 미전송 시 A.YMD BETWEEN null로 항상 0건이 된다(실측 SQL 대조).
    path: "/TAADclzWorkSearchCldr.do", cmd: "getTAADclzWorkSearchCldr",
    period: "ym", rangeAltToo: true,
    staffParam: ["searchId", "cmmSearchStaffId"], gate: false,
    baseYmdDashed: true, // §2.2 — searchId 무게이트, self 강제 필수
  },
  // 연장근무 두 값은 같은 경로 — 5240 모바일 연장근무현황(한도·사용·잔여 + 날짜별 내역)을
  // _shared/overtimeStatus가 조회·렌더한다(specs/017). 기존 PC 주차별 표(TAADclzWorkOtSchdul)는
  // 한도가 없고, 연장근무가 없는 달엔 성명·소속만 남아 "1건"으로 오답이 났다.
  overtime: { custom: "overtimeStatus" },
  overtime_limit: { custom: "overtimeStatus" },
  // 월 근무시간 — 5240 홈 "월별 근무현황"과 같은 조회를 _shared/workHours가 조회·렌더한다(specs/019)
  work_hours: { custom: "workHours" },
  leave_requests: {
    path: "/TAADclzVcatnList.do", cmd: "getTAADclzVcatnList2", // TAA-0490 정본(§3.2)
    period: "none", staffParam: ["staffId", "cmmSearchStaffId"], gate: false,
    leaveBody: true,
  },
  annual_leave_balance: {
    path: "/TAADclzVcatnList.do", cmd: "getTAADclzVcatnList1", // TAA-1310 정본(§3.1)
    period: "none", staffParam: ["staffId", "cmmSearchStaffId"], gate: false,
    leaveBody: true,
  },
  // vacation_calendar(조직 휴가캘린더) — 팀원 휴가·사유가 다른 직원 정보라 제공 중단(specs/016)
};

const QUERY_LABELS = {
  timesheet: "출퇴근 기록",
  work_status: "근무현황 요약",
  work_calendar: "월 근무캘린더",
  overtime: "연장근무 현황",
  overtime_limit: "연장근무 현황",
  work_hours: "월 근무시간",
  leave_requests: "본인 휴가신청 상세",
  annual_leave_balance: "연차 발생/사용/잔여",
};

// 연도 단위 질의("올해"/"2026년"/"작년" …) 처리 방식 (specs/015 data-model §2·§3).
//  kind: record=실적(올해면 오늘까지) / schedule=일정(12/31까지)
//  mode: range=기간만 1년으로 1회 호출 / monthly=searchYm 한 달만 받는 endpoint라 달마다 순차 호출
//        / yearOnly=이미 연 단위 BODY(leaveBody)라 연도만 교정
// 여기 없는 query_type(annual_leave_balance)은 연도 표현이 와도 기존 경로를 탄다(머리 줄 없음).
// 단 휴가 BODY의 연도는 아래 leaveBody 블록에서 periodResolver로 교정한다.
const YEAR_MODE = {
  timesheet: { kind: "record", mode: "range" },
  work_status: { kind: "record", mode: "range" },
  // 연장근무(overtime·overtime_limit)의 연도 질의는 _shared/overtimeStatus가 직접 처리한다(specs/017).
  // 휴가·회계연도 칸(searchSymdLv 등)은 항상 그해 1/1~12/31로 보낸다 — 머리 줄도 그해 전체(schedule).
  // 연도 교정은 기존 leaveBody 블록에서 하고, 여기서는 머리 줄만 붙인다.
  leave_requests: { kind: "schedule", mode: "yearOnly" },
  // searchYm도 필수인 endpoint — 1년 범위 1회 조회가 실서버에서 12개월치를 주는지 확인 전(spec D7).
  // 안 되면 mode를 "monthly"로 바꾼다(달별 행을 이어 붙여 렌더).
  work_calendar: { kind: "schedule", mode: "range" },
};
// 단위 테스트 전용 — work_calendar monthly 전환 경로 검증용(로더는 runtime만 읽는다)
module.exports.YEAR_MODE = YEAR_MODE;
// 하루=1행 응답이라 1년이면 수백 행 — 특이사항 있는 날만 표로 넘긴다(contracts §2)
const DAY_ROW_QUERY_TYPES = new Set(["timesheet", "work_status"]);
// date(하루·주)를 받는 조회(specs/020) — 그 밖의 query_type은 date를 보지 않는다
const DATE_QUERY_TYPES = new Set(["timesheet", "work_status", "work_calendar", "overtime", "overtime_limit"]);

// 게이트 스킵 파라미터 주입 금지 (§4.5 searchType=mobile 사례 방어)
const FORBIDDEN_FIXED_VALUES = { searchType: ["mobile"] };

// query_type별 응답 컬럼 화이트리스트 (실측 — 내부 PK·사번·코드 제외, 한글 라벨).
// 정의 없는 query_type은 통짜 렌더(하위호환) — 실측 후 순차 추가.
const COLUMNS_BY_QT = {
  annual_leave_balance: {
    // §3.1 TAADclzVcatnList1 실측 7필드 중 leavCd(코드) 제외
    workNm: "휴가종류",
    creDd: "발생일수",
    useDd: "사용일수",
    remDd: "잔여일수",
    // staYmd·endYmd(시작일·종료일)는 뺀다 — 사용자 결정 2026-10-20 "시작일 종료일 필요 없지 않아?"
  },
  leave_requests: {
    // §3.2 TAADclzVcatnList2 실측 7필드 중 dayTypeCd·addNum 제외
    ymd: "사용일",
    week: "요일",
    leavNm: "휴가종류",
    useDd: "사용일수",
    reason: "사유",
  },
  timesheet: {
    // §2.1 TAA-1410 42필드 중 출퇴근 중심 발췌 (사번·PK·OT 세부 제외)
    workYmd: "일자",
    week: "요일",
    staTime: "출근",
    endTime: "퇴근",
    baseStaTime: "기준출근",
    baseEndTime: "기준퇴근",
    // 상태(mark)·지각·조퇴·결근 칸 대신 5240 화면의 "근무판정" 한 칸(verdictOf) — 사용자 결정 2026-10-21
    verdict: "근무판정",
    workComment: "근무특이사항",
  },
  work_status: {
    // 표는 여섯 칸만 — 사용자 결정 2026-11-17 "일자 요일 근무판정 근무특이사항 출근 퇴근".
    // 지각·조퇴·외출·연장(분)과 연차·기타휴가·출장·교육·휴직 칸은 근무판정 한 칸에 이미 담긴다.
    // 기준출근·기준퇴근은 표 칸이 아니라 표 위 "기준 근무시간" 한 줄로 빠진다(attendanceDisplay).
    workYmd: "일자",
    week: "요일",
    verdict: "근무판정",
    workComment: "근무특이사항",
    baseStaTime: "기준출근",
    baseEndTime: "기준퇴근",
    inTime: "출근",
    outTime: "퇴근",
  },
  // 이하 근거: docs/03-analysis/hr-column-whitelist-audit.analysis.md
  // (TAADclzWorkSearchCldr_SQL·TAADclzVcatnCldrMgr_SQL 대조)
  work_calendar: {
    // getTAADclzWorkSearchCldr — kind/wktypeCd/reqNo 차단
    ymd: "일자",
    workTypeNm: "근무유형",
    holidayNm: "공휴일",
    mark: "상태",
  },
};
// 단위 테스트 전용 — 표 열 정의 검증용(로더는 runtime만 읽는다)
module.exports.COLUMNS_BY_QT = COLUMNS_BY_QT;

module.exports.runtime = {
  handler: async function ({ query_type, year_month, date, target_name, target_position, target_org }) {
    // 다른 직원 정보 조회는 HR 호출 없이 거절(specs/016) — 잘못된 값 안내보다 먼저
    if (isBlockedQueryType("hr-attendance", query_type)) return OTHER_EMPLOYEE_REFUSAL;
    // 조직원 조회(specs/025) — 대상은 이름(+직위·소속)뿐. 형식이 틀리면 HR 호출 없이 거절.
    // 요청 전용 맥락(Object.create)에만 조직원 표시를 단다 — 원래 this(공유될 수 있음)는 바꾸지 않는다.
    // 실제 내부 ID로 바꾸는 일과 팀장 판정은 브리지가 5240 세션 기준으로 한다(서버 폴백은 거절).
    const resolved = resolveTarget({ target_name, target_position, target_org });
    if (!resolved.ok) return OTHER_EMPLOYEE_REFUSAL;
    const { target } = resolved;
    if (!target) return runAttendance(this, { query_type, year_month, date });
    // 팀원은 근태·휴가 8종만(specs/026 — 항목별 최종 허용은 브리지가 5240 메뉴 권한으로 판정)
    if (!TEAM_QUERY_TYPES.includes(query_type)) return OTHER_EMPLOYEE_REFUSAL;
    const teamState = { blocked: null };
    const ctx = Object.assign(Object.create(this), { staffMarker: teamMemberMarker(target, query_type), teamState });
    // 연장근무 한도(overtime_limit)는 한도 질문이라 날짜별 내역을 부르지 않는다. overtime은 내역도 요청하고,
    // 월간연장근무현황 메뉴가 없으면 브리지가 item denied → 한도·사용·잔여만(specs/026 D8)
    const limitOnly = query_type === "overtime_limit";
    const out = await runAttendance(ctx, { query_type, year_month, date, limitOnly });
    // 조회 중 하나라도 팀원 판정에서 거절·되묻기로 끝났으면 그 문구만(실패를 "—" 표로 그리는 모듈이 있음)
    return teamState.blocked || withTargetLine(out, target);
  },
};

// 조직원 조회 결과의 첫 줄 — 누구의 정보인지(내부 ID·사번 없음). 거절·오류 안내(> ⚠️)에는 붙이지 않는다
function withTargetLine(out, target) {
  if (typeof out !== "string" || out.startsWith("> ⚠️")) return out;
  return afterTitle(out, `> 조회 대상: ${describeTarget(target)}`);
}

async function runAttendance(ctx, { query_type, year_month, date, limitOnly = false }) {
    try {
      // 자기 키만 인정 — "constructor"·"__proto__" 같은 프로토타입 키 우회 차단(코드 리뷰 H1)
      if (typeof query_type !== "string" || !Object.hasOwn(ENDPOINT_MAP, query_type)) {
        const types = Object.keys(ENDPOINT_MAP).join(", ");
        return `> ⚠️ query_type이 올바르지 않습니다. 가능한 값: ${types}`;
      }
      // 하루·주(date)가 오면 year_month보다 우선한다(specs/020). 해석하지 못하면 다른 기간으로 바꾸지 않고 안내
      const range = DATE_QUERY_TYPES.has(query_type) ? resolveDateRange(date) : undefined;
      if (range === null) return UNRESOLVED_DATE;

      // 연차 잔여는 기간을 쓰지 않는다. 기간을 말했는데 해석하지 못하면 다른 기간으로 바꿔 조회하지 않고 안내(2026-10-21, _shared/periodCheck)
      const periodMsg = query_type === "annual_leave_balance" || range ? null : periodProblem(year_month);
      if (periodMsg) return periodMsg;

      const spec = ENDPOINT_MAP[query_type];
      const label = QUERY_LABELS[query_type];

      // 월 근무시간 — 대상은 본인 마커 고정(모듈 내부), 값이 숫자로 읽히지 않으면 "—"(0으로 채우지 않음)
      if (spec.custom === "workHours") {
        ctx.introspect(`${label} 조회 중...`);
        return await runWorkHours(planWorkHours(year_month), (req) =>
          hrFetch(ctx, { ...req, gate: false })
        );
      }

      // 연장근무 — 대상은 본인 마커 고정(모듈 내부), 응답이 본인 1행이 아니면 결과를 쓰지 않는다
      if (spec.custom === "overtimeStatus") {
        ctx.introspect(`${label} 조회 중...`);
        // 하루·주면 한도 표는 범위 끝(오늘 이후면 오늘)이 속한 달, 내역만 그 범위(specs/020)
        const plan = planOvertime(range ? rangeBaseYmd(range).slice(0, 6) : year_month);
        return await runOvertime(plan, (req) => hrFetch(ctx, { ...req, gate: false }), { range, limitOnly });
      }

      const form = {};
      if (spec.cmd) form.cmd = spec.cmd;

      const ym =
        resolveDateParam(year_month, "year_month") ||
        resolveDateParam("이번달", "year_month");
      if (spec.period === "ym") {
        form.searchYm = ym;
      } else if (
        spec.period === "range" ||
        spec.period === "range-alt" ||
        spec.period === "range-both"
      ) {
        const [sYmd, eYmd] = monthRange(ym);
        if (spec.period === "range" || spec.period === "range-both") {
          form.searchBaseSYmd = sYmd;
          form.searchBaseEYmd = eYmd;
        }
        if (spec.period === "range-alt" || spec.period === "range-both") {
          form.searchSYmd = sYmd;
          form.searchEYmd = eYmd;
        }
      }

      if (spec.rangeAltToo) {
        const [sYmd, eYmd] = monthRange(ym);
        form.searchSYmd = sYmd;
        form.searchEYmd = eYmd;
      }

      if (spec.baseYmdDashed) form.searchBaseYmd = todayDashed();

      // §3 휴가 공통 BODY (카탈로그 실측 본문 전량 — 임의 축약 금지)
      if (spec.leaveBody) {
        // 연도 표현("재작년"·"전년도" 등 dateResolver가 못 읽는 것)은 periodResolver로 연도만
        // 교정한다(specs/015). 연도 표현이 아니면 기존 그대로 ym 앞 4자리.
        const y =
          resolveYearPeriod(year_month, { kind: "schedule" })?.year ?? ym.slice(0, 4);
        form.wkareaCd = String(ctx.runtimeArgs["HR_WKAREA_CD"] || "1000").trim();
        form.searchLeavCd = "";
        form.gubun = "A";
        form.activeTab = "0";
        form.searchSymdLv = `${y}0101`; // 휴가연도
        form.searchEymdLv = `${y}1231`;
        form.searchSymdFy = `${y}0101`; // 회계연도
        form.searchEymdFy = `${y}1231`;
        form.searchBaseYmd = todayDashed();
        form.chkAppYn = "Y";
      }

      // 대상 사번 self 강제 — LLM 파라미터 없음, 마커 치환은 브리지/폴백이 수행
      const staffParams = Array.isArray(spec.staffParam)
        ? spec.staffParam
        : spec.staffParam
          ? [spec.staffParam]
          : [];
      for (const p of staffParams) form[p] = SELF_STAFF_ID_MARKER;

      for (const [k, v] of Object.entries(spec.fixed || {})) {
        if ((FORBIDDEN_FIXED_VALUES[k] || []).includes(v)) continue;
        form[k] = v;
      }

      if (range && query_type === "work_calendar") {
        return await runCalendarRange(ctx, { spec, label, form, range });
      }
      if (range) return await runRangeQuery(ctx, { query_type, spec, label, form, range });

      // 연도 단위 질의(specs/015) — 연도 표현이 아니면 null이라 아래 기존 경로를 그대로 탄다.
      const yearMode = YEAR_MODE[query_type];
      const yearPeriod = yearMode
        ? resolveYearPeriod(year_month, { kind: yearMode.kind })
        : null;
      if (yearPeriod) {
        return await runYearQuery(ctx, { query_type, spec, label, form, yearPeriod });
      }

      return await runMonthQuery(ctx, { query_type, spec, label, form, ym, year_month });
    } catch (e) {
      ctx.logger("Error in hr-attendance", e.message);
      return `> ⚠️ 근태 조회 중 오류가 발생했습니다: ${e.message}`;
    }
}

// ─── 연도 단위 질의 (specs/015) ───────────────────────────────────────────────

/**
 * 기존 경로가 만든 월 단위 form을 받아 연도 기간으로 조회·렌더한다.
 * form은 변경하지 않는다(기간 칸만 바꾼 사본으로 호출).
 */
async function runYearQuery(ctx, { query_type, spec, label, form, yearPeriod }) {
  const { mode } = YEAR_MODE[query_type];
  if (mode === "monthly") {
    return runYearMonthly(ctx, {
      query_type, spec, label, form, yearPeriod: monthlyPeriod(yearPeriod),
    });
  }

  ctx.introspect(`${label} ${yearPeriod.year}년 조회 중...`);
  // yearOnly(leave_requests)는 기존 경로가 이미 대상 연도로 휴가·회계연도 BODY를 만들었다
  const yearForm = mode === "yearOnly" ? form : withYearRange(form, spec, yearPeriod);
  const { errorMessage, records, isEmpty } = await hrFetch(ctx, {
    path: spec.path,
    form: yearForm,
    gate: spec.gate,
  });
  if (errorMessage) return errorMessage;
  if (isEmpty) {
    return withPeriodHeader(`> ⚠️ **${label}** 조회 결과가 존재하지 않습니다.`, yearPeriod);
  }

  ctx.introspect(`${label} 조회 완료.`);
  return withPeriodHeader(formatYearRecords(records, label, query_type), yearPeriod);
}

// 하루 행의 날짜("YYYYMMDD") — 실서버는 workYmd를 "10-21"(월-일)로, 전체 날짜를 ymd("20261021")로 준다
// (2026-10-21 ntest 확인). ymd를 먼저 보고, 없으면 8자리 workYmd(mock·구형식). 못 읽으면 null.
function rowYmd(row) {
  for (const key of ["ymd", "workYmd"]) {
    const digits = String(field(row, key) ?? "").replace(/\D/g, "");
    if (digits.length === 8) return digits;
  }
  return null;
}

// 출퇴근 기록·근무현황은 오늘(서울)까지만 — 5240은 오지 않은 날에도 mark=NORMAL을 줘서 실서버에서
// "10/22~10/31 정상"이 표에 나왔다(사용자 결정 2026-10-21: 안내 줄 없이 오늘까지만).
// 날짜를 읽을 수 없는 행은 남긴다. 앞으로의 일정은 work_calendar가 맡는다.
function untilToday(records, query_type) {
  if (!DAY_ROW_QUERY_TYPES.has(query_type)) return records;
  const rows = Array.isArray(records) ? records : records ? [records] : [];
  const today = todayYmd();
  return rows.filter((r) => {
    const ymd = rowYmd(r);
    return ymd === null || ymd <= today;
  });
}

/**
 * 월 단위 조회. 근무현황(work_status)은 그 달 근무시간(5240 홈 "월별 근무현황")을 동시에 조회해
 * 제목 다음에 붙인다(specs/019 R7, 계약 §5). 근무시간 쪽은 계획 단계 예외까지 그 블록에서 끝난다 —
 * 근무현황 응답을 막거나 늦추지 않는다(019 코드 리뷰 M-4).
 */
async function runMonthQuery(ctx, { query_type, spec, label, form, ym, year_month }) {
  ctx.introspect(`${label} 조회 중...`);
  const [main, hoursBlock] = await Promise.all([
    hrFetch(ctx, { path: spec.path, form, gate: spec.gate }),
    query_type === "work_status" ? monthHoursBlock(ctx, year_month, ym) : Promise.resolve(""),
  ]);
  const { errorMessage, records, isEmpty } = main;
  if (errorMessage) return errorMessage;
  if (isEmpty) {
    const empty = `> ⚠️ **${label}** 조회 결과가 존재하지 않습니다.`;
    // 근무현황이 0건이어도 받아 둔 근무시간은 버리지 않는다(019 코드 리뷰 M-7, 계약 §5)
    return hoursBlock ? `## HR 근태 - ${label}\n\n${hoursBlock}\n\n${empty}` : empty;
  }
  ctx.introspect(`${label} 조회 완료.`);
  const out = formatAttendance(untilToday(records, query_type), label, COLUMNS_BY_QT[query_type], query_type);
  return hoursBlock ? afterTitle(out, hoursBlock) : out;
}

// ─── 하루·주 조회 (specs/020) ─────────────────────────────────────────────────

const WEEK_KO = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 출퇴근 기록·근무현황을 date 범위로 조회한다. 끝은 오늘까지(기존 "오늘까지만"), 시작이 오늘 이후면
 * 조회하지 않고 안내한다. 서버가 범위 밖 행을 줘도 표에는 범위 행만 둔다. 월 근무시간 블록은 붙이지 않는다(D5).
 */
async function runRangeQuery(ctx, { query_type, spec, label, form, range }) {
  const today = todayYmd();
  if (range.start > today) {
    return `> ⚠️ ${range.label}${topicParticle(range.label)} 아직 지나지 않은 날이라 출퇴근 기록이 없습니다.`;
  }
  const shown = { start: range.start, end: range.end < today ? range.end : today };

  ctx.introspect(`${label} ${range.label} 조회 중...`);
  const { errorMessage, records } = await hrFetch(ctx, {
    path: spec.path,
    form: withYearRange(form, spec, shown),
    gate: spec.gate,
  });
  if (errorMessage) return errorMessage;
  const all = Array.isArray(records) ? records : records ? [records] : [];
  const rows = all.filter((r) => inRange(rowYmd(r), shown));
  if (rows.length === 0) return noRowsNotice(all, range, "출퇴근 기록");

  ctx.introspect(`${label} 조회 완료.`);
  const out = formatAttendance(rows, label, COLUMNS_BY_QT[query_type], query_type);
  return afterTitle(out, rangeInfoLine(range));
}

// 범위 행이 0일 때 — 받은 행의 날짜를 하나도 읽지 못했으면 "없다"고 단정하지 않는다(실서버 형식이 바뀐 경우, 코드 리뷰 M3)
function noRowsNotice(all, range, what) {
  if (all.length > 0 && all.every((r) => rowYmd(r) === null)) {
    return `> ⚠️ ${range.label} ${what}의 날짜를 확인하지 못해 표시하지 않았습니다.`;
  }
  return `> ⚠️ ${range.label} ${what}이 없습니다.`;
}

// 범위의 기준일 — 끝, 오늘 이후면 오늘
function rangeBaseYmd(range) {
  const today = todayYmd();
  return range.end < today ? range.end : today;
}

/**
 * 근무캘린더를 date 범위로 — 앞으로의 일정이라 오늘 이후도 보여준다. searchYm 한 달 단위 endpoint라
 * 범위가 걸친 달(최대 2)을 조회한 뒤 그 범위 행만 남긴다.
 */
async function runCalendarRange(ctx, { spec, label, form, range }) {
  ctx.introspect(`${label} ${range.label} 조회 중...`);
  const results = await Promise.all(
    monthsOf(range).map((ym) => hrFetch(ctx, { path: spec.path, form: withMonth(form, spec, ym), gate: spec.gate }))
  );
  const failed = results.find((r) => r.errorMessage);
  if (failed) return failed.errorMessage;
  const all = results.flatMap(({ records }) => (Array.isArray(records) ? records : records ? [records] : []));
  const rows = all
    .filter((r) => inRange(rowYmd(r), range));
  if (rows.length === 0) return noRowsNotice(all, range, "근무일정");

  ctx.introspect(`${label} 조회 완료.`);
  const out = formatAttendance(rows, label, COLUMNS_BY_QT.work_calendar, "work_calendar");
  return afterTitle(out, rangeInfoLine(range));
}

// 머리 정보 줄(contracts §4) — "> 조회 날짜: 10월 23일(금)" / "> 조회 기간: 10/19(월) ~ 10/25(일)"
function rangeInfoLine(range) {
  const dateOf = (ymd) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
  const dow = (ymd) => WEEK_KO[dateOf(ymd).getUTCDay()];
  const [y, m, d] = [range.start.slice(0, 4), +range.start.slice(4, 6), +range.start.slice(6, 8)];
  if (range.kind === "day") {
    const md = `${m}월 ${d}일`;
    const text = y === todayYmd().slice(0, 4) ? md : `${y}년 ${md}`;
    return `> 조회 날짜: ${text}(${dow(range.start)})`;
  }
  const short = (ymd) => `${+ymd.slice(4, 6)}/${+ymd.slice(6, 8)}(${dow(ymd)})`;
  return `> 조회 기간: ${short(range.start)} ~ ${short(range.end)}`;
}

// 근무시간 블록 — 근무현황과 같은 달일 때만(시간대·해석 차이로 두 달이 섞이지 않게, 019 코드 리뷰 M-3)
async function monthHoursBlock(ctx, year_month, ym) {
  try {
    const plan = planWorkHours(year_month);
    if (planYm(plan) !== ym) return "";
    // 조직원 조회에서 월별근무시간현황 메뉴가 없으면(브리지 item denied) 근무시간 부분만 뺀다(specs/026)
    let itemDenied = false;
    const block = await workHoursBlock(plan, (req) =>
      hrFetch(ctx, { ...req, gate: false }).then((res) => {
        if (res && res.itemDenied) itemDenied = true;
        return res;
      })
    );
    return itemDenied ? "" : block;
  } catch (e) {
    ctx.logger?.("hr-attendance work hours block skipped", e.message);
    return "";
  }
}

// 출력의 "## " 제목 줄 바로 다음에 블록을 넣는다 — 근무시간 블록(019 계약 §5 — 요약을 먼저, 날짜별 표를 나중에),
// 하루·주 조회의 머리 정보 줄(020 계약 §4)
function afterTitle(out, block) {
  const lines = out.split("\n");
  const at = lines.findIndex((l) => l.startsWith("## "));
  if (at === -1) return `${block}\n\n${out}`;
  const rest = lines.slice(at + 1).join("\n").replace(/^\n+/, "");
  return [...lines.slice(0, at + 1), "", block, "", rest].join("\n");
}

// 연도 질의 결과 렌더 — 하루=1행 응답은 축약하고, 나머지는 기존 렌더러 그대로
function formatYearRecords(records, label, query_type) {
  const columns = COLUMNS_BY_QT[query_type];
  if (DAY_ROW_QUERY_TYPES.has(query_type)) {
    return formatNotableDays(untilToday(records, query_type), label, columns, query_type);
  }
  if (query_type === "work_calendar") return formatCalendarExceptions(records, label, columns);
  return formatAttendance(records, label, columns, query_type);
}

// 기간 파라미터 칸만 1년 범위로 바꾼 사본 — 어떤 칸을 쓰는지는 기존 period 규칙 그대로.
// searchYm도 받는 endpoint(work_calendar)는 시작 월(1월)을 넣는다.
function withYearRange(form, spec, { start, end }) {
  const next = { ...form };
  if (spec.period === "ym") next.searchYm = start.slice(0, 6);
  if (spec.period === "range" || spec.period === "range-both") {
    next.searchBaseSYmd = start;
    next.searchBaseEYmd = end;
  }
  if (spec.period === "range-alt" || spec.period === "range-both" || spec.rangeAltToo) {
    next.searchSYmd = start;
    next.searchEYmd = end;
  }
  return next;
}

// 한 달 조회 form — 기존 월 단위 form에서 그 달 기간 칸만 바꾼 사본
function withMonth(form, spec, ym) {
  const next = { ...form, searchYm: ym };
  if (spec.rangeAltToo) {
    const [sYmd, eYmd] = monthRange(ym);
    next.searchSYmd = sYmd;
    next.searchEYmd = eYmd;
  }
  return next;
}

// searchYm 한 달만 받는 endpoint — 1월부터 달마다 순차 호출
async function runYearMonthly(ctx, { query_type, spec, label, form, yearPeriod }) {
  ctx.introspect(`${label} ${yearPeriod.year}년 월별 조회 중...`);
  const merged = await runMonthly(yearPeriod.months, (ym) =>
    hrFetch(ctx, { path: spec.path, form: withMonth(form, spec, ym), gate: spec.gate })
  );
  if (merged.errorMessage) return merged.errorMessage;
  if (merged.perMonth.length === 0) {
    return withPeriodHeader(
      `> ⚠️ **${label}** 조회 결과가 존재하지 않습니다.`,
      yearPeriod,
      merged.failedMonths
    );
  }

  ctx.introspect(`${label} 조회 완료.`);
  // 달별 행을 이어 붙여 range 모드와 같은 렌더러로 그린다
  const rows = merged.perMonth.flatMap(({ records }) =>
    Array.isArray(records) ? records : records ? [records] : []
  );
  return withPeriodHeader(
    formatYearRecords(rows, label, query_type),
    yearPeriod,
    merged.failedMonths
  );
}

/**
 * 근무캘린더 1년치(365행)에서 공휴일·평소와 다른 근무유형·상태가 있는 날만 표로 넘긴다
 * (코드 리뷰 M-5 — 하루 단위 축약을 근무캘린더에도 적용). 평소 근무유형 = 가장 많은 유형.
 */
function formatCalendarExceptions(data, label, columns) {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const typeOf = (r) => String(field(r, "workTypeNm") ?? "");
  // 평일·주말을 따로 본다 — 실서버 1년치에서 주말 "휴일" 104일이 전부 특이 날로 잡혀 축약이 안 됐다
  const usualWeekday = mostFrequent(rows.filter((r) => !isWeekendRow(r)).map(typeOf));
  const usualWeekend = mostFrequent(rows.filter(isWeekendRow).map(typeOf));
  const isException = (r) =>
    has(field(r, "holidayNm")) ||
    typeOf(r) !== (isWeekendRow(r) ? usualWeekend : usualWeekday) ||
    (has(field(r, "mark")) && field(r, "mark") !== "NORMAL");
  const exceptions = rows.filter(isException);
  const rest = rows.length - exceptions.length;
  const usualText =
    [usualWeekday && `평일 ${usualWeekday}`, usualWeekend && `주말 ${usualWeekend}`]
      .filter(Boolean)
      .join(" / ") || "평소 근무";
  const restLine = `> 그 외 ${rest}일은 ${usualText}`;
  if (exceptions.length === 0) return `## HR 근태 - ${label}\n\n${restLine}`;
  const body = formatAttendance(exceptions, label, columns, "work_calendar");
  return rest > 0 ? appendBeforeAnswerGuide(body, restLine) : body;
}

// ymd는 "2026-01-01"(실서버) 또는 "20260101" — 숫자만 뽑아 판정, 형식이 다르면 평일로 본다
function isWeekendRow(row) {
  const d = String(field(row, "ymd") ?? "").replace(/\D/g, "");
  if (d.length !== 8) return false;
  const day = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
  return day === 0 || day === 6;
}

function mostFrequent(values) {
  const counts = values.reduce((acc, v) => ({ ...acc, [v]: (acc[v] || 0) + 1 }), {});
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] ?? "";
}

/**
 * 하루=1행 응답(1년이면 수백 행)에서 특이사항 있는 날만 표로 넘긴다(contracts §2).
 * 근무현황 집계 줄은 원본 전체 행으로 계산한다 — 표가 줄어도 집계는 1년 전체다.
 */
function formatNotableDays(data, label, columns, query_type) {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const notable = rows.filter(isNotableDay);
  const summaryLine = query_type === "work_status" ? safeSummarizeWorkStatus(rows) : "";
  const head = `## HR 근태 - ${label}\n\n${summaryLine}`;
  if (notable.length === 0) {
    return `${head}> 조회 기간 동안 특이사항이 있는 날이 없습니다.`;
  }

  const { renderWhitelisted } = require("../_shared/formatTable");
  const { normalizeDisplayRows } = require("../_shared/renderNormalize");
  const displayData = normalizeDisplayRows(withPunchPlaceholders(withVerdict(notable)), { weekKey: "week", markKey: "mark" });
  const shown = prepareAttendanceTable(displayData, columns);
  const table = renderWhitelisted(shown.rows, shown.columns);
  if (!table) return `${head}> 조회된 데이터가 없습니다.`;
  const rest = rows.length - notable.length;
  const withIssues = withIssueSummary(table, notable);
  const body = query_type === "work_status" ? withMinuteDetail(withIssues, notable) : withIssues;
  return rest > 0
    ? head + shown.basisLine + appendBeforeAnswerGuide(body, `> 그 외 ${rest}일은 특이사항 없음`)
    : head + shown.basisLine + body;
}

// 날짜별 기록 표의 답변 형식(사용자 결정 2026-10-16): 여러 날이면 표 그대로, 지각·조퇴·결근·
// 출퇴근 누락이 있으면 표 아래 요약
function withIssueSummary(table, rawRows) {
  const asTable = rawRows.length >= 2 ? appendBeforeAnswerGuide(table, DAY_TABLE_LINE) : table;
  const hasIssue = rawRows.some((row) => {
    const f = dayFlags(row);
    return f.isLate || f.isEarly || f.isAbsent || f.isMissing;
  });
  return hasIssue ? appendBeforeAnswerGuide(asTable, ISSUE_SUMMARY_LINE) : asTable;
}

function formatAttendance(data, label, columns, query_type) {
  const {
    normalizeData,
    renderTable,
    renderSummary,
    renderWhitelisted,
  } = require("../_shared/formatTable");
  const { normalizeDisplayRows } = require("../_shared/renderNormalize");

  let md = `## HR 근태 - ${label}\n\n`;

  // 근무현황은 해당하는 날만 — 정상 출퇴근·출퇴근 특이사항·근무예외사항·연장근로(사용자 결정 2026-11-17).
  // 휴일·기록 없는 날을 빼면 하나도 없을 때는 빈 표 대신 한 줄로 안내한다.
  if (query_type === "work_status") {
    const all = Array.isArray(data) ? data : data ? [data] : [];
    data = all.filter(isWorkStatusDay);
    if (data.length === 0) return md + WORK_STATUS_EMPTY_LINE;
  }

  // 화이트리스트 정의가 있으면 선별 렌더(내부 PK·사번·코드 제외).
  if (columns) {
    // 표시용 사본만 정규화(week 영문 3자→한글, mark NORMAL/ABNORMAL→정상/비정상).
    // summarizeWorkStatus는 원본 mark 문자열("NORMAL")로 비교하므로 반드시 원본
    // data를 그대로 넘긴다 — 정규화된 사본을 넘기면 집계가 항상 0으로 깨진다.
    // 출퇴근 기록·근무현황은 시각 HH:MM + 기준시간 분리(_shared/attendanceDisplay)
    const isDayRows = DAY_ROW_QUERY_TYPES.has(query_type);
    const sourceRows = Array.isArray(data) ? data : data ? [data] : [];
    const displayData = normalizeDisplayRows(isDayRows ? withPunchPlaceholders(withVerdict(sourceRows)) : data, {
      weekKey: "week",
      markKey: "mark",
    });
    const shown = isDayRows
      ? prepareAttendanceTable(displayData, columns)
      : { rows: displayData, columns, basisLine: "" };
    const rendered = renderWhitelisted(shown.rows, shown.columns);
    if (!rendered) return md + "> 조회된 데이터가 없습니다.";
    const rawRows = Array.isArray(data) ? data : data ? [data] : [];
    const withIssues = isDayRows ? withIssueSummary(rendered, rawRows) : rendered;
    const table = query_type === "work_status" ? withMinuteDetail(withIssues, rawRows) : withIssues;
    // 근무현황 요약만 표 위에 집계 한 줄을 붙인다. 실패해도 표 렌더는 살려야 한다
    // (집계는 부가 정보, 표가 본체 — specs/014).
    const summaryLine =
      query_type === "work_status" ? safeSummarizeWorkStatus(data) : "";
    return md + summaryLine + shown.basisLine + table;
  }

  // 정의 없는 query_type은 통짜 렌더(하위호환) — 단 공통 내부 식별자만 제외.
  const { rows, summary } = normalizeData(data);
  if (rows.length === 0) {
    return md + "> 조회된 데이터가 없습니다.";
  }
  md += renderTable(rows, {
    excludeKeys: ["code", "message", "servareaId", "staffId", "staffNo"],
  });
  md += `\n> 총 **${rows.length}건** 조회됨`;
  if (summary) {
    md += `\n${renderSummary(summary)}`;
  }
  return md;
}

// row[col] ?? row[col.toLowerCase()] ?? row[camel(col)] — renderWhitelisted와 동일 규칙.
// 집계기가 다른 키 조회 규칙을 쓰면 "표엔 결근이 찍히는데 집계는 결근 0일"처럼
// 모순된 두 정보를 LLM에 동시에 주게 된다(specs/014 §5, "조용한 0").
function camel(snake) {
  return snake.toLowerCase().replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}
function field(row, col) {
  return row[col] ?? row[col.toLowerCase()] ?? row[camel(col)];
}

// 플래그: 존재 여부. kiwibox는 해당 없을 때 NULL/공백을 주지 "N"을 주지 않는다 —
// "N"이 들어오면 계상되는 것이 화면(taaWrkTimeStatusMgr.jsp) 판정과 같은 동작이다.
function has(v) {
  return v != null && String(v).replace(/\s/g, "") !== "";
}
// 승인OT: 숫자 > 0. "1.5시간"처럼 단위가 붙어 와도 숫자만 추출해 판정한다.
function otHas(v) {
  return parseFloat(String(v).replace(/[^0-9.-]/g, "")) > 0;
}

const OT_FIELDS = ["otWorkOver", "otWorkNight", "otHoliWork", "otHoliOver", "otHoliNight"];

// 하루 행의 근태 판정 — 집계(summarizeWorkStatus)와 연도 질의 특이사항 필터가 같은 규칙을 쓴다.
function dayFlags(row, today = todayYmd()) {
  const otAmounts = OT_FIELDS.map((k) => field(row, k));
  // 오늘은 아직 근무 중일 수 있다 — 출근만 있어도 출퇴근 누락으로 보지 않는다
  const isToday = rowYmd(row) === today;
  return {
    isLate: has(field(row, "lateYn")),
    isEarly: has(field(row, "earlyYn")) || has(field(row, "earlyOtYn")),
    isAbsent: has(field(row, "absentYn")),
    isMissing: !isToday && has(field(row, "inTime")) !== has(field(row, "outTime")), // XOR
    isLeave: has(field(row, "annualLeave")) || has(field(row, "etcLeave")),
    isBizTrip: has(field(row, "bizTrip")),
    isEducation: has(field(row, "education")),
    otAmounts,
    isOt: otAmounts.some(otHas),
  };
}

// 근무판정 — 5240 출퇴근기록 화면(taaWrkTimeStatusMgr.jsp)의 분류 문구를 그대로 쓴다.
// 판정할 것이 없고 출퇴근이 모두 찍힌 날만 "정상", 휴일·기록 없는 날은 빈 칸(MARK의 "정상"을 옮기지 않는다).
function verdictOf(row) {
  const f = dayFlags(row);
  const tags = [
    f.isLate && "지각",
    f.isEarly && "조퇴",
    f.isAbsent && "결근",
    f.isMissing && "출퇴근 누락",
    f.isLeave && "휴가",
    f.isBizTrip && "출장",
    f.isEducation && "교육",
    otHas(field(row, "otWorkOver")) && "평일연장",
    (otHas(field(row, "otWorkNight")) || otHas(field(row, "otHoliNight"))) && "야간근로",
    otHas(field(row, "otHoliWork")) && "휴일근로",
    otHas(field(row, "otHoliOver")) && "휴일연장",
  ].filter(Boolean);
  if (tags.length > 0) return tags.join(", ");
  return has(field(row, "inTime")) && has(field(row, "outTime")) ? "정상" : "";
}

const withVerdict = (rows) => rows.map((r) => ({ ...r, verdict: verdictOf(r) }));

// 출퇴근 시각이 없는 칸은 "—" — 빈 칸만 있으면 표에서 칸이 통째로 빠져, AI가 "지각"만 보고
// "출근 처리는 되었지만 지각"처럼 출근을 지어냈다(2026-11-18). 판정(verdict)은 원본으로 먼저 계산한다.
const PUNCH_KEYS = ["inTime", "outTime", "staTime", "endTime"];
const withPunchPlaceholders = (rows) =>
  rows.map((r) => ({
    ...r,
    ...Object.fromEntries(PUNCH_KEYS.filter((k) => !has(field(r, k))).map((k) => [k, "—"])),
  }));

// 특이사항 = 지각·조퇴·결근·출퇴근 누락·휴가·출장·교육·연장근무 중 하나 이상 (contracts §2)
function isNotableDay(row) {
  const f = dayFlags(row);
  return (
    f.isLate || f.isEarly || f.isAbsent || f.isMissing ||
    f.isLeave || f.isBizTrip || f.isEducation || f.isOt
  );
}

/**
 * 근무현황 표 위에 붙일 집계 한 줄. 실패하면 빈 문자열 — 집계 실패가 표 렌더를
 * 죽이면 안 된다(specs/014 §5). 화이트리스트 적용 **전** raw 레코드를 받아야
 * absentYn·승인OT 5종처럼 표에는 안 나오는 필드까지 판정할 수 있다.
 */
function safeSummarizeWorkStatus(data) {
  try {
    return summarizeWorkStatus(data);
  } catch (_) {
    return "";
  }
}

// 근무현황 분류 — 5240 근무현황 화면(taaWrkTimeStatusMgr.jsp)과 같은 묶음(사용자 결정 2026-11-17).
// 정상 출퇴근(출근·퇴근 찍힘 + 지각·조퇴·결근·누락 없음) / 출퇴근 특이사항(지각·조퇴·결근·누락) /
// 근무예외사항(휴가·출장·교육) / 연장근로(승인 OT). 5240 화면처럼 겹칠 수 있다(반차 출근 = 정상 + 휴가).
// 휴일·기록 없는 날은 어느 분류에도 들지 않아 표·요약에서 빠진다 — 휴일 판정 기준(회사 달력 vs 근무유형)이
// 5240 화면마다 달라 "휴일 N일"을 세면 화면과 숫자가 어긋났다(2026-11-17 4월 사례).
const WORK_STATUS_EMPTY_LINE = "> 이 기간에는 출퇴근·특이사항·예외 기록이 없습니다.";

// 정상 출퇴근 — 5240 판정(mark)이 정상이거나 연장근로가 있고, 지각·조퇴·결근·누락이 없는 근무일.
// 출퇴근 기록이 없는 종일 출장일도 5240은 정상으로 센다(2026-11-17 4월 실데이터: 5240 근태현황(월) 정상 2건 =
// 출장(국내) 1일 + 출근·외근 1일). 휴일은 isWorkStatusDay에서 먼저 빠진다.
function isNormalDay(row, f) {
  return (
    (String(field(row, "mark") ?? "").trim() === "NORMAL" || f.isOt) &&
    !f.isLate && !f.isEarly && !f.isAbsent && !f.isMissing
  );
}

/**
 * 근무현황 표·요약에 넣는 날 — 출퇴근 기록이 있거나, 지각·조퇴·결근·휴가·출장·교육·연장근로가 있는 날.
 * 지각·조퇴도 따로 본다: 5240은 기준 출근 시각이 지나도 출근 체크가 없으면 "지각"으로 표시해,
 * 출퇴근 기록 없는 지각이 있다(2026-11-18 실데이터 — 빠뜨려 "지각 기록 없음"으로 답한 회귀).
 */
function isWorkStatusDay(row) {
  const f = dayFlags(row);
  return (
    has(field(row, "inTime")) || has(field(row, "outTime")) ||
    f.isLate || f.isEarly ||
    f.isAbsent || f.isLeave || f.isBizTrip || f.isEducation || f.isOt
  );
}

// 분 단위 값(지각·조퇴·외출·연장) — 표 칸에서는 뺐지만(2026-11-17) "몇 분" 질문에 답할 수 있게
// AI만 읽는 줄로 넘긴다. "> ["로 시작해 사용자 화면용 표 추출(hrTableBlocks)에서 빠진다. 0이 아닌 날만.
const MINUTE_FIELDS = [
  ["lateTime", "지각"],
  ["earlyTime", "조퇴"],
  ["goOutTime", "외출"],
  ["otTime", "연장"],
];

function minuteDetailLine(rows) {
  const days = rows
    .map((row) => {
      const parts = MINUTE_FIELDS.map(([key, label]) => [label, parseFloat(String(field(row, key) ?? "").replace(/[^0-9.]/g, ""))])
        .filter(([, n]) => Number.isFinite(n) && n > 0)
        .map(([label, n]) => `${label} ${n}분`);
      const ymd = rowYmd(row);
      const date = ymd ? `${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : String(field(row, "workYmd") ?? "");
      return parts.length > 0 ? `${date} ${parts.join(", ")}` : "";
    })
    .filter(Boolean);
  return days.length > 0
    ? `> [근무 상세(분)] ${days.join(" · ")} — 사용자가 몇 분인지 물을 때만 이 값을 쓰세요. 이 줄은 답변에 포함하지 마세요.`
    : "";
}

const withMinuteDetail = (table, rows) => {
  const line = minuteDetailLine(rows);
  return line ? appendBeforeAnswerGuide(table, line) : table;
};

const joinCounts = (items) => items.filter(([, n]) => n > 0).map(([label, n, unit]) => `${label} ${n}${unit}`).join(", ");

/** 근무현황 요약 줄 — 해당하는 분류만. 하나도 없으면 빈 문자열 */
function summarizeWorkStatus(data) {
  // 해당하는 날만 센다 — 연도 질의는 전체 행을 넘기므로 여기서도 휴일·기록 없는 날을 뺀다
  const rows = (Array.isArray(data) ? data : data ? [data] : []).filter(isWorkStatusDay);
  if (rows.length === 0) return "";

  const counts = rows.reduce(
    (acc, row) => {
      const f = dayFlags(row);
      const otHours = f.otAmounts
        .map((v) => parseFloat(String(v).replace(/[^0-9.-]/g, "")))
        .filter((n) => Number.isFinite(n) && n > 0)
        .reduce((a, b) => a + b, 0);
      return {
        normal: acc.normal + (isNormalDay(row, f) ? 1 : 0),
        late: acc.late + (f.isLate ? 1 : 0),
        early: acc.early + (f.isEarly ? 1 : 0),
        absent: acc.absent + (f.isAbsent ? 1 : 0),
        missing: acc.missing + (f.isMissing ? 1 : 0),
        leave: acc.leave + (f.isLeave ? 1 : 0),
        bizTrip: acc.bizTrip + (f.isBizTrip ? 1 : 0),
        education: acc.education + (f.isEducation ? 1 : 0),
        otDays: acc.otDays + (f.isOt ? 1 : 0),
        otHours: acc.otHours + (f.isOt ? otHours : 0),
      };
    },
    { normal: 0, late: 0, early: 0, absent: 0, missing: 0, leave: 0, bizTrip: 0, education: 0, otDays: 0, otHours: 0 }
  );

  const commute = joinCounts([
    ["지각", counts.late, "회"],
    ["조퇴", counts.early, "회"],
    ["결근", counts.absent, "일"],
    ["출퇴근 누락", counts.missing, "일"],
  ]);
  const exception = joinCounts([
    ["휴가", counts.leave, "일"],
    ["출장", counts.bizTrip, "일"],
    ["교육", counts.education, "일"],
  ]);
  const parts = [
    counts.normal > 0 && `정상 출퇴근 ${counts.normal}일`,
    commute && `출퇴근 특이사항(${commute})`,
    exception && `근무예외사항(${exception})`,
    // OT 5종 합산은 TAAF_OT_TIME이 배수(1.5/0.5/2.0)로 계산한 값이라 단순 시간이 아니다
    // — "총 연장시간"이라 단정하지 않고 "승인 N.Nh"로만 적는다. 종류별 상세는 표에 있다.
    counts.otDays > 0 && `연장근로 ${counts.otDays}일(승인 ${counts.otHours.toFixed(1)}h)`,
  ].filter(Boolean);
  if (parts.length === 0) return "";

  return `> 요약: ${parts.join(" · ")}\n\n`;
}
