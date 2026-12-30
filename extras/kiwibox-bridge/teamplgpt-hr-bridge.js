/**
 * TeamplGPT HR Bridge — kiwibox 페이지에 삽입되는 부모 브리지 (specs/003 R1).
 *
 * 역할: iframe으로 임베드된 TeamplGPT 채팅 위젯의 HR 도구 실행 요청(postMessage)을 받아
 * kiwibox 엔드포인트를 same-origin fetch(JSESSIONID 자동 동반)로 실행하고 결과를 회신한다.
 * 세션 쿠키는 이 페이지(브라우저) 밖으로 절대 나가지 않는다.
 *
 * 보안 장치:
 *  - postMessage origin 검증: 등록된 위젯 origin에서 온 요청만 처리
 *  - endpoint allowlist: 등록된 kiwibox 경로 외 실행 거부 (임의 URL 실행 차단)
 *  - path + cmd 조합 allowlist: 허용 경로라도 조회 cmd 외(save*·delete* 등) 거부
 *  - self 강제: "$SELF_STAFF_ID" 마커를 페이지 컨텍스트의 본인 사번으로만 치환.
 *    사번 파라미터(STAFF_PARAM_KEYS)는 마커만 허용 — 리터럴 STAFF_ID(다른 직원)는 거부
 *  - 게이트 스킵 값 차단: searchType=mobile 등 금지 조합 거부
 *  - 다른 직원 정보 차단(specs/016): 조직 휴가캘린더·휴가 상세 경로 제외, 결재함은
 *    본인 기안함(selectGubun=2)만 — okrservice hrBridge.ts와 같은 정책
 *
 * 사용법: extras/kiwibox-bridge/README.md 참조.
 */
(function () {
  "use strict";

  var SELF_MARKER = "$SELF_STAFF_ID";
  var REQUEST_TYPE = "teamplgpt:hr-tool-request";
  var RESULT_TYPE = "teamplgpt:hr-tool-result";

  // hr-attendance + hr-personnel + hr-salary 가 사용하는 kiwibox 경로 전체
  // (카탈로그 §4.1~4.3, §4.5, §4.8~4.9)
  var DEFAULT_ALLOWED_PATHS = [
    "/LONLoanReqstListMgr.do",
    "/Home.do", // 월 근무시간(5240 홈 "월별 근무현황") — cmd 하나만, specs/019
    "/PRCHrBassiemMgrTab220.do",
    "/CTIMcrtfReqstRefromMgr.do",
    "/CTIMcrtfIssuMgr.do", // 증명서 발급내역 목록 정본 (Refrom은 단건/초기조회용)
    "/EAPRequestMgr.do",
    "/CommonCode.do",
    "/SALPayslipNewMgr.do",
    "/SALSalaryDtstmnMgr.do",
    "/SALDaylabMgr.do",
    "/TAAWrkTimeStatusMgr.do",
    "/TAADclzVcatnList.do", // 연차 잔여/휴가 사용내역 정본 (getTAADclzVcatnList1/2)
    "/SALSalaryBassMgr.do", // 월별 지급내역 (getSALSalaryBassMgrTab110List)
    "/TAADclzWorkSearchCldr.do",
    "/TAADclzWorkOtSchdul.do", // 구 연장근무(PC) — specs/017 배포 확인 후 제거 예정(R8)
    "/getMBLDclzWorkOtSchdul.do", // 연장근무 한도·사용·잔여(모바일 연장근무현황, specs/017)
    "/getMBLDclzWorkOtSchdulPerson.do", // 연장근무 날짜별 내역(specs/017)
    // 조직 휴가캘린더(/TAADclzVcatnCldrMgr.do)·휴가 상세(/getMBLLeavDetailStaff.do,
    // /getMBLHomeLeaveDetail.do)는 다른 직원 정보라 제외(specs/016). 폐기 경로
    // /TAAWrkTimeListMgrByDate.do·미배포 /getContactList.do도 제외 — okrservice와 동기화.
    "/getMBLPrtEmpCard.do",
    "/getMBLPrtEmpCardPop.do",
    "/getMBLHrBassiemOrgList.do",
    "/getMBLHrBassiemMemberList.do",
    "/getTodoIconCnt.do",
    "/getScheduleDay.do",
    "/getHRDetailList.do", // schedule_titles — 회사 일정·공휴일 제목(개인 정보 없음)
  ];

  // 게이트 스킵/위험 파라미터 값 차단 (카탈로그 §4.5)
  var FORBIDDEN_PARAM_VALUES = { searchType: ["mobile"] };

  // 대상 사번 파라미터 — 값은 반드시 self 마커(specs/016). 리터럴 STAFF_ID를 받으면
  // 다른 직원의 데이터를 이 페이지 세션으로 조회하게 되므로 거부한다.
  // staffIdNm: 증명서 발급내역의 사번·성명 검색 칸(LIKE '값%') — 비우면 조회 권한 범위 전체(specs/017).
  var STAFF_PARAM_KEYS = ["staffId", "cmmSearchStaffId", "searchStaffId", "searchId", "staffIdNm"];

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  // 파라미터 값 allowlist — 같은 cmd가 값에 따라 다른 사람의 데이터를 돌려주는 경로.
  // 키는 반드시 있어야 하고 값은 목록 안이어야 한다(미지정 = 서버 기본 범위라 거부).
  // EAPRequestMgr selectGubun: 2=기안함(본인 기안)만. 3 미결·4 기결·5 참조·6 반려는
  // 다른 직원 문서다(EAPRequestMgr_SQL appl_kind, specs/016 D4).
  // 연장근무현황 searchType: 2=주간, 3=월간 한도·사용·잔여(specs/017).
  var PARAM_VALUE_ALLOWLIST = {
    "/EAPRequestMgr.do": { selectGubun: ["2"] },
    "/getMBLDclzWorkOtSchdul.do": { searchType: ["2", "3"] },
  };

  // 사번 키가 반드시 있어야 하는 경로 — 키가 아예 없으면 값 검사(아래 키별 루프)를 건너뛰고,
  // kiwibox SQL 다수가 대상 직원이 비면 "본인소속조회"/"null이면 전체"로 조회 권한 범위 직원
  // 전체를 돌려준다(MBLDclzWorkOtSchdul·TAADclzWorkOtSchdul·TAAWrkTimeStatusMgr_SQL 등).
  // 목록 = HR handler가 각 경로에 항상 보내는 사번 키(specs/017 보안 리뷰 전수 조사).
  // handler의 사번 키를 바꾸면 이 목록과 okrservice hrBridge.ts 양쪽 갱신.
  var REQUIRED_STAFF_PARAMS = {
    "/TAAWrkTimeStatusMgr.do": ["cmmSearchStaffId"],
    "/TAADclzWorkSearchCldr.do": ["cmmSearchStaffId", "searchId"],
    "/TAADclzWorkOtSchdul.do": ["cmmSearchStaffId"],
    "/getMBLDclzWorkOtSchdul.do": ["cmmSearchStaffId"],
    "/getMBLDclzWorkOtSchdulPerson.do": ["cmmSearchStaffId"],
    "/TAADclzVcatnList.do": ["staffId", "cmmSearchStaffId"],
    "/getMBLPrtEmpCard.do": ["searchStaffId"],
    "/getMBLPrtEmpCardPop.do": ["searchStaffId"],
    "/PRCHrBassiemMgrTab220.do": ["staffId", "cmmSearchStaffId", "searchStaffId"],
    "/CommonCode.do": ["staffId"],
    "/SALSalaryBassMgr.do": ["staffId"],
    "/SALSalaryDtstmnMgr.do": ["cmmSearchStaffId"],
    "/SALDaylabMgr.do": ["cmmSearchStaffId"],
    "/CTIMcrtfIssuMgr.do": ["staffIdNm"],
    "/LONLoanReqstListMgr.do": ["cmmSearchStaffId"],
    "/Home.do": ["cmmSearchStaffId"],
  };

  // 연말정산(YTA*)은 경로에 연도가 붙어 컨트롤러명으로 찾는다 — InDctMgr만 searchStaffId
  function requiredStaffKeys(path) {
    var yta = YTA_PATH_RE.exec(path);
    if (yta) return yta[1] === "InDctMgr" ? ["searchStaffId"] : ["cmmSearchStaffId"];
    return hasOwn(REQUIRED_STAFF_PARAMS, path) ? REQUIRED_STAFF_PARAMS[path] : [];
  }

  function hasRequiredStaffParams(path, formObj) {
    return requiredStaffKeys(path).every(function (key) {
      return hasOwn(formObj, key);
    });
  }

  // 키를 정확히 정한 경로 — 그 밖의 키는 거부한다. 쓸모없는 키 수천 개로 파라미터 수 한도를
  // 넘겨 사번 키를 잘라내는 시도까지 막는다(specs/017 보안 리뷰 MEDIUM-1). 신규 경로부터 적용.
  var ALLOWED_PARAM_KEYS = {
    "/getMBLDclzWorkOtSchdul.do": ["searchType", "searchBaseSYmd", "cmmSearchStaffId"],
    "/getMBLDclzWorkOtSchdulPerson.do": ["searchBaseSYmd", "searchBaseEYmd", "cmmSearchStaffId"],
    "/Home.do": ["cmd", "searchYmd", "cmmSearchStaffId"],
  };

  function areParamKeysAllowed(path, formObj) {
    if (!hasOwn(ALLOWED_PARAM_KEYS, path)) return true;
    var allowed = ALLOWED_PARAM_KEYS[path];
    return Object.keys(formObj).every(function (key) {
      return allowed.indexOf(key) !== -1;
    });
  }

  function areParamValuesAllowed(path, formObj) {
    if (!Object.prototype.hasOwnProperty.call(PARAM_VALUE_ALLOWLIST, path)) return true;
    var rules = PARAM_VALUE_ALLOWLIST[path];
    return Object.keys(rules).every(function (key) {
      return (
        Object.prototype.hasOwnProperty.call(formObj, key) &&
        rules[key].indexOf(String(formObj[key])) !== -1
      );
    });
  }

  // 범용 endpoint(/CommonCode.do)는 queryId 화이트리스트로 제한 — 임의 쿼리 실행 차단.
  // path → 허용 queryId 목록. 목록에 없는 path는 이 제약을 받지 않음.
  var QUERY_ID_ALLOWLIST = {
    "/CommonCode.do": ["getSalYmdTypeCdList", "getSalYmdTypeCdList2"],
  };

  // 연말정산(hr-year-end-tax): 5 endpoint × 지원연도(2022~2025)만 허용.
  var YTA_PATH_RE =
    /^\/YTA(SummaryMgr|YndMedDtlMgr|YtaFamilySttusMgr|YndBefWrkDtlMgr|YndGivPayDtlMgr|InDctMgr)(2022|2023|2024|2025)\.do$/;

  // path + cmd 조합 allowlist — kiwibox 컨트롤러는 cmd로 조회/저장/삭제를 분기하므로
  // 경로만 검사하면 같은 경로의 save*/delete* 명령이 사용자 세션으로 실행될 수 있다.
  // 등록 경로는 목록의 조회 cmd만 허용(cmd 부재도 거부), 미등록 경로(cmd 분기 없는
  // 모바일 경로, config.allowedPaths로 추가한 경로)는 cmd 파라미터 자체를 거부.
  // 스킬 handler의 cmd 추가·변경 시 이 목록과 okrservice hrBridge.ts 양쪽 갱신.
  var CMD_ALLOWLIST = {
    "/TAAWrkTimeStatusMgr.do": ["getTAAWrkTimeStatusMgrList"],
    "/TAADclzWorkSearchCldr.do": ["getTAADclzWorkSearchCldr"],
    "/TAADclzWorkOtSchdul.do": [
      "getTAADclzWorkOtSchdulList",
      "getTAADclzWorkOtSchdulList2",
    ],
    "/TAADclzVcatnList.do": ["getTAADclzVcatnList1", "getTAADclzVcatnList2"],
    "/PRCHrBassiemMgrTab220.do": ["getPRCHrBassiemMgrTab220List"],
    "/SALPayslipNewMgr.do": [
      "getSALPayslipNewMgrList",
      "getSALPayslipNewMgrList2",
      "getSALPayslipNewMgrMap",
    ],
    "/SALSalaryDtstmnMgr.do": [
      "getSALSalaryDtstmnMgrList",
      "getSALSalaryDtstmnMgrList2",
      "getSALSalaryDtstmnMgrList3", // 급여명세서 기재사항 (specs/024)
      "getSALSalaryDtstmnMgrMap",
    ],
    "/SALSalaryBassMgr.do": ["getSALSalaryBassMgrTab110List"],
    "/SALDaylabMgr.do": ["getSALDaylabMgrList"],
    "/CommonCode.do": ["getCommonNSCodeList"],
    "/EAPRequestMgr.do": ["getEAPRequestMgrList"],
    "/CTIMcrtfReqstRefromMgr.do": ["getCTIMcrtfReqstRefromMgrList"],
    "/CTIMcrtfIssuMgr.do": ["getCTIMcrtfIssuMgrList"],
    "/LONLoanReqstListMgr.do": ["getLONLoanReqstListMgrList1"],
    // 홈 경로에는 팀·회사 단위 위젯 조회가 함께 있다 — 본인 월 근무시간 하나만(specs/019)
    "/Home.do": ["getHomeWorkStatusBarWidgetMap"],
  };

  // YTA 경로는 연도를 뗀 컨트롤러명 기준 cmd allowlist
  var YTA_CMD_ALLOWLIST = {
    YTASummaryMgr: ["getYTASummaryMgrList"],
    YTAYndMedDtlMgr: ["getYTAYndMedDtlMgrList"],
    YTAYtaFamilySttusMgr: ["getYTAYtaFamilySttusMgrList"],
    YTAYndBefWrkDtlMgr: ["getYTAYndBefWrkDtlMgrList"],
    YTAYndGivPayDtlMgr: ["getYTAYndGivPayDtlMgrList"],
    YTAInDctMgr: [
      "getYTAInDctMgrTab06List",
      "getYTAInDctMgrTab08List",
      "getYTAInDctMgrTab13List",
      "getYTAInDctMgrTab15List",
    ],
  };

  // ─── 조직원 조회 (specs/025 홈 판정 + specs/026 메뉴 판정, 026 contracts/bridge-menu-decision.md) ───
  // 사번 칸이 "$TEAM_MEMBER:이름|직위|소속|항목"이면 5240 세션 기준 조회로만 판정한다.
  //  - 홈 판정: 5240 홈이 팀장에게 조직원을 보여 줄 때 쓰는 두 조회(팀장 여부·팀장 조직원 목록)를 값 없이.
  //  - 메뉴 판정: "내 메뉴 목록"(세션 본인 권한그룹 메뉴)에서 부서장 그룹의 그 항목 메뉴를 확인한 뒤에만,
  //    그 메뉴 코드로 5240 "볼 수 있는 직원 목록"(월별근무시간현황 조회 — 5240 권한 함수가 거름)을 받는다.
  // 5240 서버는 메뉴 보유를 검사하지 않으므로 메뉴 확인이 범위 조회의 문지기다(026 D10, research R13).
  // 페이지 설정 staffId·요청 값·이전 판정은 쓰지 않는다. 불확실하면 항상 거절(fail-closed).
  // 서버(_shared/teamMember.js)·okrservice hrBridge.ts와 같은 규칙 — 바꾸면 세 곳을 같이 고친다.
  var TEAM_PREFIX = "$TEAM_MEMBER:";
  var TEAM_DENIED = "bridge: team member denied";
  // 이 항목의 메뉴가 없음 — 대상을 보기 전에 메뉴 보유만으로 정해진다(대상 존재를 드러내지 않음)
  var TEAM_ITEM_DENIED = "bridge: team member item denied";
  var TEAM_AMBIGUOUS = "bridge: team member ambiguous ";
  var TEAM_AMBIGUOUS_FINAL = "bridge: team member ambiguous final";
  var TEAM_FIELD_FORBIDDEN = /[$:|\u0000-\u001f\u007f]/;
  var TEAM_ITEMS = [
    "annual_leave_balance", "leave_requests", "timesheet", "work_status",
    "work_hours", "work_calendar", "overtime", "overtime_limit",
  ];
  // (경로, cmd, 항목) → home(홈 판정으로도 대상 확인), menus(필요한 5240 메뉴 프로그램, 하나라도 보유)
  var TEAM_ROUTES = [
    { path: "/TAADclzVcatnList.do", cmd: "getTAADclzVcatnList1", item: "annual_leave_balance", home: true, menus: ["TAA-0490"] },
    { path: "/TAADclzVcatnList.do", cmd: "getTAADclzVcatnList2", item: "leave_requests", home: false, menus: ["TAA-0490"] },
    { path: "/TAAWrkTimeStatusMgr.do", cmd: "getTAAWrkTimeStatusMgrList", item: "timesheet", home: false, menus: ["TAA-0340", "TAA-1410", "TAA-0090"] },
    { path: "/TAAWrkTimeStatusMgr.do", cmd: "getTAAWrkTimeStatusMgrList", item: "work_status", home: false, menus: ["TAA-1410", "TAA-0090"] },
    { path: "/Home.do", cmd: "getHomeWorkStatusBarWidgetMap", item: "work_hours", home: false, menus: ["TAA-0810", "TAA-0820"] },
    { path: "/Home.do", cmd: "getHomeWorkStatusBarWidgetMap", item: "work_status", home: false, menus: ["TAA-0810", "TAA-0820"] },
    { path: "/TAADclzWorkSearchCldr.do", cmd: "getTAADclzWorkSearchCldr", item: "work_calendar", home: false, menus: ["TAA-0730"] },
    { path: "/getMBLDclzWorkOtSchdul.do", cmd: null, item: "overtime", home: true, menus: ["TAA-0770"] },
    { path: "/getMBLDclzWorkOtSchdul.do", cmd: null, item: "overtime_limit", home: true, menus: ["TAA-0770"] },
    { path: "/getMBLDclzWorkOtSchdulPerson.do", cmd: null, item: "overtime", home: false, menus: ["TAA-0770"] },
  ];
  // 부서장 권한그룹(부서장 Head Service). 인사·관리자 그룹 메뉴는 인정하지 않는다(026 D12)
  var MANAGER_GROUP_CODES = ["89"];
  var MENU_LOOKUP_FAILED = {}; // 메뉴 목록 조회 실패 표시(고유 객체)
  var MANAGER_CHECK_URL = "/Home.do?cmd=getHomeManagerChkMap";
  var MANAGER_MEMBERS_URL = "/Home.do?cmd=getHomeManagerOrgMemberList";
  var MENU_LIST_URL = "/getSubLowMenuList.do";
  var SCOPE_URL = "/TAADclzWorkSchdulDay.do?cmd=getTAADclzWorkSchdulDayList";
  var MENU_CD_RE = /^[0-9A-Za-z-]{1,30}$/;
  // 조직원 요청에 허용하는 form 키 — 서버 handler가 실제로 보내는 키만(보안 리뷰 026 M-2).
  // 연장근무·/Home.do는 ALLOWED_PARAM_KEYS가 이미 제한한다
  var TEAM_PARAM_KEYS = {
    "/TAADclzVcatnList.do": [
      "activeTab", "chkAppYn", "cmd", "cmmSearchStaffId", "gubun", "searchBaseYmd", "searchEymdFy",
      "searchEymdLv", "searchLeavCd", "searchSymdFy", "searchSymdLv", "staffId", "wkareaCd",
    ],
    "/TAAWrkTimeStatusMgr.do": ["cmd", "cmmSearchStaffId", "searchBaseEYmd", "searchBaseSYmd", "searchEYmd", "searchSYmd"],
    "/TAADclzWorkSearchCldr.do": ["cmd", "cmmSearchStaffId", "searchBaseYmd", "searchEYmd", "searchId", "searchSYmd", "searchYm"],
  };

  function areTeamParamKeysAllowed(path, formObj) {
    if (!hasOwn(TEAM_PARAM_KEYS, path)) return true;
    var allowed = TEAM_PARAM_KEYS[path];
    return Object.keys(formObj).every(function (key) {
      return allowed.indexOf(key) !== -1;
    });
  }

  function normalizeName(v) {
    var s = String(v);
    if (typeof s.normalize === "function") s = s.normalize("NFC"); // 자모 분리 입력(헌장 VII)
    return s.replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ");
  }

  // 마커 → {name, position, org, item}. 형식이 틀리거나 정규화 결과가 원문과 다르면 null
  function parseTeamMarker(value) {
    if (typeof value !== "string" || value.indexOf(TEAM_PREFIX) !== 0) return null;
    var parts = value.slice(TEAM_PREFIX.length).split("|");
    if (parts.length !== 4) return null; // 025 3칸 마커(항목 없음)는 받지 않는다
    if (TEAM_ITEMS.indexOf(parts[3]) === -1) return null;
    for (var i = 0; i < 3; i++) {
      if (TEAM_FIELD_FORBIDDEN.test(parts[i]) || parts[i].length > 30) return null;
      if (normalizeName(parts[i]) !== parts[i]) return null;
    }
    if (parts[0] === "") return null;
    return { name: parts[0], position: parts[1], org: parts[2], item: parts[3] };
  }

  function findTeamRoute(path, formObj, item) {
    var hasCmd = hasOwn(formObj, "cmd");
    for (var i = 0; i < TEAM_ROUTES.length; i++) {
      var r = TEAM_ROUTES[i];
      if (r.path !== path || r.item !== item) continue;
      if (r.cmd === null ? !hasCmd : hasCmd && String(formObj.cmd) === r.cmd) return r;
    }
    return null;
  }

  // 범위 조회 기준 연-월(브라우저 현재 날짜 기준, offset 개월 전)
  function yearMonth(offset) {
    var d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - offset);
    var m = d.getMonth() + 1;
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : String(m));
  }

  // STAFF_ID 기준 합치기(같은 사람은 한 명)
  function unionMembers(a, b) {
    var seen = {};
    var out = [];
    var all = a.concat(b);
    for (var i = 0; i < all.length; i++) {
      var id = String(pick(all[i], "staffId"));
      if (hasOwn(seen, id)) continue;
      seen[id] = true;
      out.push(all[i]);
    }
    return out;
  }

  // 응답 객체에서 키를 대소문자·밑줄 무관하게 찾는다(managerYn|MANAGER_YN …)
  function pick(obj, name) {
    if (!obj || typeof obj !== "object") return undefined;
    var want = name.toLowerCase();
    for (var k in obj) {
      if (hasOwn(obj, k) && k.replace(/_/g, "").toLowerCase() === want) return obj[k];
    }
    return undefined;
  }

  function parseJsonOrNull(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  // 이름(+직위·소속) 완전 일치. 같은 사람이 두 번 오면 한 명으로 센다. staffId 빈 행은 무효
  function matchMembers(rows, target) {
    var seen = {};
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var id = pick(r, "staffId");
      if (id === undefined || id === null || String(id).replace(/\s/g, "") === "") continue;
      if (normalizeName(pick(r, "staffNm") || "") !== target.name) continue;
      if (target.position && normalizeName(pick(r, "posNm") || "") !== target.position) continue;
      if (target.org && normalizeName(pick(r, "orgNm") || "") !== target.org) continue;
      if (hasOwn(seen, String(id))) continue;
      seen[String(id)] = true;
      out.push(r);
    }
    return out;
  }

  // 내부 ID·사번 칸(staffId·STAFF_NO·workStaffId·preStaffId …) — 키 끝이 staffid/staffno
  function isIdKey(key) {
    var k = String(key).replace(/_/g, "").toLowerCase();
    return k.slice(-7) === "staffid" || k.slice(-7) === "staffno";
  }

  // 조직원 응답 정리(보안 리뷰 M-1·L-2): 대상 행의 내부 ID가 판정한 ID와 다르면 null(거절),
  // 같으면 내부 ID·사번 칸을 모두 지운 새 값. 원본은 바꾸지 않는다
  function scrubTeamValue(value, staffId) {
    if (Array.isArray(value)) {
      var arr = [];
      for (var i = 0; i < value.length; i++) {
        var item = scrubTeamValue(value[i], staffId);
        if (item === null && value[i] !== null) return null; // 원래 null 원소는 그대로 둔다
        arr.push(item);
      }
      return arr;
    }
    if (!value || typeof value !== "object") return value;
    var out = {};
    for (var k in value) {
      if (!hasOwn(value, k)) continue;
      if (isIdKey(k)) {
        var norm = k.replace(/_/g, "").toLowerCase();
        var v = value[k];
        if (norm === "staffid" && v !== null && v !== undefined && String(v) !== "" && String(v) !== staffId) {
          return null;
        }
        continue;
      }
      var child = scrubTeamValue(value[k], staffId);
      if (child === null && value[k] !== null) return null;
      out[k] = child;
    }
    return out;
  }

  function isCmdAllowed(path, formObj) {
    var hasCmd = Object.prototype.hasOwnProperty.call(formObj, "cmd");
    var yta = YTA_PATH_RE.exec(path);
    var allowed = yta
      ? YTA_CMD_ALLOWLIST["YTA" + yta[1]]
      : Object.prototype.hasOwnProperty.call(CMD_ALLOWLIST, path)
      ? CMD_ALLOWLIST[path]
      : null;
    if (!allowed) return !hasCmd;
    return hasCmd && allowed.indexOf(String(formObj.cmd)) !== -1;
  }

  function TeamplGPTHRBridge(config) {
    if (!config || !config.widgetOrigin) {
      throw new Error("TeamplGPTHRBridge: widgetOrigin is required");
    }
    this.widgetOrigin = config.widgetOrigin;
    this.iframe =
      config.iframe ||
      document.querySelector(config.iframeSelector || "iframe[data-teamplgpt]");
    // JSP가 렌더한 본인 사번 (self 치환용). 공백뿐이면 SQL에서 빈 값(XTRIM → NULL) = 조회 권한
    // 범위 전체가 되므로 없는 것으로 본다(specs/017 보안 리뷰).
    this.staffId = config.staffId != null && String(config.staffId).trim() !== ""
      ? String(config.staffId).trim()
      : null;
    // ntest.5240.kr은 루트 배포(getContextPath()="") → 기본 빈 값.
    // /kiwibox 하위 배포면 config.contextPath="/kiwibox" 명시.
    this.contextPath =
      config.contextPath !== undefined ? config.contextPath : "";
    // 설정으로 경로를 줄일 수는 있어도 늘릴 수는 없다 — 예전 목록을 넘겨 016/017에서 뺀 경로가
    // 되살아나는 것을 막는다(specs/017 보안 리뷰 MEDIUM-2)
    this.allowedPaths = config.allowedPaths
      ? config.allowedPaths.filter(function (p) {
          return DEFAULT_ALLOWED_PATHS.indexOf(p) !== -1;
        })
      : DEFAULT_ALLOWED_PATHS;
    this.timeoutMs = config.timeoutMs || 20000;
    // 팀장 조직원 조회 기능 스위치(specs/026 T040) — 정확히 true일 때만 켠다. 꺼져 있으면 조직원 요청은
    // 판정 조회 없이 거절. 켜도 누가 누구를 보는지는 5240 세션 판정만으로 정해지므로 스위치로 권한이 늘지 않는다
    this.teamLeaderLookup = config.teamLeaderLookup === true;
    this._listener = this._onMessage.bind(this);
    window.addEventListener("message", this._listener);
  }

  TeamplGPTHRBridge.prototype.destroy = function () {
    window.removeEventListener("message", this._listener);
  };

  TeamplGPTHRBridge.prototype._reply = function (callId, result) {
    if (!this.iframe || !this.iframe.contentWindow) return;
    this.iframe.contentWindow.postMessage(
      {
        type: RESULT_TYPE,
        callId: callId,
        ok: result.ok,
        status: result.status,
        body: result.body,
      },
      this.widgetOrigin
    );
  };

  TeamplGPTHRBridge.prototype._onMessage = function (event) {
    if (event.origin !== this.widgetOrigin) return; // origin 검증
    // 출처 창 검증 — 위젯 iframe이 보낸 메시지만(okrservice hrBridge.ts와 같은 이중 검증, specs/025 보안 리뷰 L-3)
    if (!this.iframe || event.source !== this.iframe.contentWindow) return;
    var msg = event.data;
    if (!msg || msg.type !== REQUEST_TYPE || !msg.callId || !msg.spec) return;

    var spec = msg.spec;
    var callId = msg.callId;
    var self = this;

    // 연말정산(YTA)은 컨트롤러가 연도별 분리 → 경로에 연도 박힘(/YTA{Name}Mgr{YYYY}.do).
    // endpoint명 + 지원연도(2022~2025)를 정규식으로 정확 제한(임의 YTA 경로 차단).
    var isAllowedPath =
      this.allowedPaths.indexOf(spec.path) !== -1 ||
      YTA_PATH_RE.test(spec.path);
    if (!isAllowedPath) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: path not allowed",
      });
      return;
    }

    if (!isCmdAllowed(spec.path, spec.form || {})) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: cmd not allowed",
      });
      return;
    }

    if (!areParamValuesAllowed(spec.path, spec.form || {})) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: param not allowed",
      });
      return;
    }

    if (!hasRequiredStaffParams(spec.path, spec.form || {})) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: staff param required",
      });
      return;
    }

    if (!areParamKeysAllowed(spec.path, spec.form || {})) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: param key not allowed",
      });
      return;
    }

    // 범용 endpoint queryId 화이트리스트 검사
    var allowedQueryIds = QUERY_ID_ALLOWLIST[spec.path];
    if (allowedQueryIds) {
      var reqQueryId = spec.form ? String(spec.form.queryId || "") : "";
      if (allowedQueryIds.indexOf(reqQueryId) === -1) {
        this._reply(callId, {
          ok: false,
          status: 0,
          body: "bridge: queryId not allowed",
        });
        return;
      }
    }

    // 값 검사 — 금지 값, 사번 칸은 본인 표시 또는 (같은 하나의) 조직원 표시만
    var formObj = spec.form || {};
    var staffValue = null;
    for (var key in formObj) {
      if (!Object.prototype.hasOwnProperty.call(formObj, key)) continue;
      var value = String(formObj[key]);
      if (
        hasOwn(FORBIDDEN_PARAM_VALUES, key) &&
        FORBIDDEN_PARAM_VALUES[key].indexOf(value) !== -1
      ) {
        this._reply(callId, {
          ok: false,
          status: 0,
          body: "bridge: forbidden param value",
        });
        return;
      }
      if (STAFF_PARAM_KEYS.indexOf(key) === -1) continue;
      var validMarker = value === SELF_MARKER || parseTeamMarker(value) !== null;
      if (!validMarker || (staffValue !== null && value !== staffValue)) {
        this._reply(callId, {
          ok: false,
          status: 0,
          body: "bridge: staff param must be self",
        });
        return;
      }
      staffValue = value;
    }

    // 조직원 조회 — 근태·휴가 경로에서만, 5240 세션 기준 판정을 통과해야 실행한다
    var target = staffValue === null ? null : parseTeamMarker(staffValue);
    if (target) {
      var route = findTeamRoute(spec.path, formObj, target.item);
      if (!this.teamLeaderLookup || !route || !areTeamParamKeysAllowed(spec.path, formObj)) {
        this._reply(callId, { ok: false, status: 0, body: TEAM_DENIED });
        return;
      }
      this._decideTeamMember(target, route).then(function (decision) {
        if (decision.staffId) {
          self._send(callId, spec, formObj, decision.staffId, true);
          return;
        }
        self._reply(callId, { ok: false, status: 0, body: decision.body });
      });
      return;
    }

    if (staffValue === SELF_MARKER && !this.staffId) {
      this._reply(callId, {
        ok: false,
        status: 0,
        body: "bridge: staffId not configured",
      });
      return;
    }
    this._send(callId, spec, formObj, this.staffId); // self 강제 — 페이지 컨텍스트 사번만
  };

  // 판정용 조회 — 본문은 브리지가 만든 값뿐(빈 본문·menuKind·searchYm+보유 메뉴코드). 실패·JSON 아님은 null
  TeamplGPTHRBridge.prototype._postDecision = function (url, body) {
    var controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, this.timeoutMs)
      : null;
    return fetch(this.contextPath + url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body,
      signal: controller ? controller.signal : undefined,
    })
      .then(function (response) {
        return response.text().then(function (text) {
          if (timer) clearTimeout(timer);
          return response.ok ? parseJsonOrNull(text) : null;
        });
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        return null;
      });
  };

  // 홈 판정 — 팀장이면 홈 팀장 조직원 목록 행 배열, 아니거나 실패면 null
  TeamplGPTHRBridge.prototype._homeMembers = function () {
    var self = this;
    return this._postDecision(MANAGER_CHECK_URL, "").then(function (chk) {
      var map = chk ? pick(chk, "map") : null;
      if (pick(map, "managerYn") !== "Y") return null;
      return self._postDecision(MANAGER_MEMBERS_URL, "").then(function (list) {
        var rows = list ? pick(list, "DATA") : null;
        return Array.isArray(rows) ? rows : null;
      });
    });
  };

  // 세션 기준 내 메뉴 목록(직원용·업무담당자용)에서 부서장 그룹의 허용 프로그램 메뉴 코드.
  // 메뉴코드 문자열 / 없음 null / 두 목록 모두 조회 실패 MENU_LOOKUP_FAILED(미보유와 구분 — 코드 리뷰 026 M-1)
  TeamplGPTHRBridge.prototype._ownedMenuCd = function (progs) {
    return Promise.all([
      this._postDecision(MENU_LIST_URL, "menuKind=menu01"),
      this._postDecision(MENU_LIST_URL, "menuKind=menu02"),
    ]).then(function (lists) {
      var ok = lists.filter(function (l) {
        return l && Array.isArray(pick(l, "result"));
      });
      if (ok.length === 0) return MENU_LOOKUP_FAILED;
      for (var p = 0; p < progs.length; p++) {
        for (var l = 0; l < lists.length; l++) {
          var rows = lists[l] ? pick(lists[l], "result") : null;
          if (!Array.isArray(rows)) continue;
          for (var i = 0; i < rows.length; i++) {
            var grp = String(pick(rows[i], "grpCd"));
            var menuCd = pick(rows[i], "menuCd");
            if (MANAGER_GROUP_CODES.indexOf(grp) === -1) continue;
            if (String(pick(rows[i], "progCd")) !== progs[p]) continue;
            if (typeof menuCd === "string" && MENU_CD_RE.test(menuCd)) return menuCd;
          }
        }
      }
      return null;
    });
  };

  // 그 메뉴로 5240이 보여 주는 직원 목록(offset 개월 전) — 실패·형식 이상이면 null(빈 목록 []과 구분 — 보안 리뷰 026 M-1)
  TeamplGPTHRBridge.prototype._scopeMembers = function (menuCd, offset) {
    var body = "searchYm=" + yearMonth(offset) + "&ActiveMenuCd=" + encodeURIComponent(menuCd);
    return this._postDecision(SCOPE_URL, body).then(function (res) {
      var rows = res ? pick(res, "DATA") : null;
      return Array.isArray(rows) ? rows : null;
    });
  };

  // 이번 달 → 지난달 범위에서 대상 찾기. 범위 조회가 한 번이라도 실패하면 null(fail-closed)
  TeamplGPTHRBridge.prototype._scopeMatch = function (menuCd, target) {
    var self = this;
    return this._scopeMembers(menuCd, 0).then(function (rows) {
      if (rows === null) return null;
      var found = matchMembers(rows, target);
      if (found.length) return found;
      return self._scopeMembers(menuCd, 1).then(function (prev) {
        return prev === null ? null : matchMembers(prev, target);
      });
    });
  };

  function verdict(found, target) {
    if (found.length === 1) return { staffId: String(pick(found[0], "staffId")) };
    if (found.length === 0) return { body: TEAM_DENIED };
    if (target.position || target.org) return { body: TEAM_AMBIGUOUS_FINAL };
    var brief = [];
    for (var i = 0; i < found.length; i++) {
      brief.push({
        posNm: String(pick(found[i], "posNm") || ""),
        orgNm: String(pick(found[i], "orgNm") || ""),
      });
    }
    return { body: TEAM_AMBIGUOUS + JSON.stringify(brief) };
  }

  // → {staffId} 허용 / {body} 거부. 요청마다 새로 판정하고 결과를 저장하지 않는다(contracts §3)
  // 한 갈래(메뉴 목록·범위 조회)가 실패하면 그 갈래는 후보 없음 — 홈 항목은 홈 판정 결과만, 그 밖은 거절
  TeamplGPTHRBridge.prototype._decideTeamMember = function (target, route) {
    var self = this;
    var homeFound = [];
    var start = route.home
      ? this._homeMembers().then(function (rows) {
          if (rows) homeFound = matchMembers(rows, target);
        })
      : Promise.resolve();
    var homeOnly = function () {
      return route.home ? verdict(homeFound, target) : { body: TEAM_DENIED };
    };
    return start
      .then(function () {
        return self._ownedMenuCd(route.menus);
      })
      .then(function (menuCd) {
        if (menuCd === MENU_LOOKUP_FAILED) return homeOnly();
        if (!menuCd) return route.home ? verdict(homeFound, target) : { body: TEAM_ITEM_DENIED };
        return self._scopeMatch(menuCd, target).then(function (menuFound) {
          if (menuFound === null) return homeOnly();
          if (menuFound.length || route.home) return verdict(unionMembers(homeFound, menuFound), target);
          // 그 달·지난달 근무 기록이 없는 직원 — 메뉴를 가진 조직장이면 홈 팀장 목록으로 보완(plan P2)
          return self._homeMembers().then(function (rows) {
            return verdict(rows ? matchMembers(rows, target) : [], target);
          });
        });
      })
      .catch(function () {
        return { body: TEAM_DENIED };
      });
  };

  // 사번 칸의 표시(본인·조직원)를 staffId로 바꿔 원래 요청을 실행하고 회신한다.
  // 조직원 조회(team)면 응답이 그 사람 것인지 확인하고 내부 ID·사번 칸을 지운다(JSON이 아니면 그대로)
  TeamplGPTHRBridge.prototype._send = function (callId, spec, formObj, staffId, team) {
    var self = this;
    var form = new URLSearchParams();
    for (var key in formObj) {
      if (!Object.prototype.hasOwnProperty.call(formObj, key)) continue;
      var value = String(formObj[key]);
      if (STAFF_PARAM_KEYS.indexOf(key) !== -1) value = String(staffId);
      form.append(key, value);
    }

    var controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, this.timeoutMs)
      : null;

    fetch(this.contextPath + spec.path, {
      method: "POST",
      credentials: "same-origin", // JSESSIONID 자동 동반 — 세션은 페이지 밖으로 안 나감
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller ? controller.signal : undefined,
    })
      .then(function (response) {
        return response.text().then(function (body) {
          if (team) {
            var parsed = parseJsonOrNull(body);
            if (parsed !== null) {
              var scrubbed = scrubTeamValue(parsed, String(staffId));
              if (scrubbed === null) {
                self._reply(callId, { ok: false, status: 0, body: TEAM_DENIED });
                return;
              }
              body = JSON.stringify(scrubbed);
            }
          }
          self._reply(callId, {
            ok: response.ok,
            status: response.status,
            body: body,
          });
        });
      })
      .catch(function (e) {
        self._reply(callId, {
          ok: false,
          status: 0,
          body: "bridge: fetch failed - " + e.message,
        });
      })
      .then(function () {
        if (timer) clearTimeout(timer);
      });
  };

  // 경로 표 — 서버 _shared/teamMember.js와 같은지 테스트가 확인한다(코드 리뷰 026 M-2). 읽기 전용 사본
  TeamplGPTHRBridge.TEAM_ROUTES = JSON.parse(JSON.stringify(TEAM_ROUTES));
  window.TeamplGPTHRBridge = TeamplGPTHRBridge;
})();
