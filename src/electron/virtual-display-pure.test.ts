
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

/* R105 HIGH-3 回归：驱动包路径统一 %LOCALAPPDATA%\SecAgent\vdd（UI 文案所指），
   resources/vdd 只作兼容回落——有就认、没有不报错。
   期望值用 path.join 构造：函数本身按宿主平台拼接，测试不硬编码分隔符。 */
const packDir = (root: string): string => path.join(root, "SecAgent", "vdd");
const fallbackDir = (root: string): string => path.join(root, "vdd");
const infPath = (dir: string): string => path.join(dir, "vdd.inf");

test("驱动包候选：主路径取 LOCALAPPDATA，缺省回退 home，resources 目录作兼容回落", async () => {
  const { driverPackCandidates } = await import("./virtual-display-pure.js");
  assert.deepEqual(
    driverPackCandidates("C:\\Users\\u\\AppData\\Local", "C:\\Users\\u", "C:\\Program Files\\SecAgent\\resources"),
    [packDir("C:\\Users\\u\\AppData\\Local"), fallbackDir("C:\\Program Files\\SecAgent\\resources")]);
  assert.deepEqual(driverPackCandidates(undefined, "/home/u", "/opt/SecAgent/resources"),
    [packDir("/home/u/AppData/Local"), fallbackDir("/opt/SecAgent/resources")]);
  /* 回落与主路径相同（罕见）或无回落时只报主路径。 */
  assert.deepEqual(driverPackCandidates("C:\\Users\\u\\AppData\\Local", "C:\\Users\\u", null),
    [packDir("C:\\Users\\u\\AppData\\Local")]);
});

test("驱动包探测：按 UI 文案放到 LOCALAPPDATA 必须认到；不放必须报缺失", async () => {
  const { driverPackCandidates, findDriverPackInf } = await import("./virtual-display-pure.js");
  const candidates = driverPackCandidates(undefined, "/home/u", "/opt/app/resources");
  const exists = (candidate: string) => candidate.includes("SecAgent");
  /* 用户按设置页文案把 vdd.inf 放进 %LOCALAPPDATA%\SecAgent\vdd\ → 认到。 */
  const found = findDriverPackInf(candidates, exists);
  assert.equal(found, infPath(packDir("/home/u/AppData/Local")));
  /* 什么都不放 → 明确缺失（null → 调用方抛「驱动包缺失」），不静默。 */
  assert.equal(findDriverPackInf(candidates, () => false), null);
  /* 只有旧版 resources/vdd 有驱动（升级后用户未迁移）→ 兼容回落认到。 */
  const fallbackOnly = findDriverPackInf(candidates, (candidate) => candidate.startsWith("/opt/"));
  assert.equal(fallbackOnly, infPath(fallbackDir("/opt/app/resources")));
});
