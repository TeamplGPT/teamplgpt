/**
 * specs/025 — 브리지 팀장 판정 케이스 정본과 okrservice 사본이 같아야 한다.
 * 두 브리지(teamplgpt-hr-bridge.js, okrservice hrBridge.ts)가 같은 케이스로 검증되는 것을 보장한다.
 * okrservice가 옆 폴더에 없으면(CI 등) 건너뛴다.
 */
const fs = require("fs");
const path = require("path");

const CANON = path.resolve(__dirname, "../../../extras/kiwibox-bridge/team-decision-cases.json");
const COPY = path.resolve(
  __dirname,
  "../../../../okrservice/widgets/client/messenger/widget/__tests__/team-decision-cases.json"
);

const hasCopy = fs.existsSync(COPY);

(hasCopy ? describe : describe.skip)("팀장 판정 케이스 사본 일치 (specs/025)", () => {
  it("okrservice 사본이 정본과 바이트 단위로 같다", () => {
    expect(fs.readFileSync(COPY, "utf8")).toBe(fs.readFileSync(CANON, "utf8"));
  });
});
