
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

/* R105 HIGH-4：pnputil 输出随系统语言本地化，中文 Windows 上英文标签解析
   恒为空。以下夹具逐字取自真机输出样本，不许猜译：
   - /enum-devices：kitsuneMori96/Program archive/misc/usb-devices-report.txt
     （中文 Windows 233 台设备实测报告，含 GameViewer 虚拟屏）；
   - /enum-drivers：Chunyu33/light-c driver_cleanup 真机样本（「发布名称 : 」
     冒号前带空格变体）与 3z9w/3z9wopt 真机解析记录（Win10 旧代「已发布名称」）。 */
test("中文真机样本 /enum-devices：虚拟屏已启动/已禁用识别，问题状态不误吞", async () => {
  const { parseEnumDevicesOutput, isRecoverableDeviceStatus } = await import("./virtual-display-pure.js");
  const stdout = [
    "Microsoft PnP 工具",
    "",
    "实例 ID:                ROOT\\DISPLAY\\0000",
    "设备描述:         GameViewer Virtual Display Adapter",
    "类名:                 Display",
    "类 GUID:                 {4d36e968-e325-11ce-bfc1-08002be10318}",
    "制造商名称:          GameViewer",
    "状态:                     已启动",
    "驱动程序名称:                oem63.inf",
    "",
    "实例 ID:                {5d624f94-8850-40c3-a3fa-a4fd2080baf3}\\vwifimp_wfd\\4&329b8096&0&12",
    "设备描述:         Microsoft Wi-Fi Direct Virtual Adapter #2",
    "类名:                 Net",
    "类 GUID:                 {4d36e972-e325-11ce-bfc1-08002be10318}",
    "制造商名称:          Microsoft",
    "状态:                     已禁用",
    "驱动程序名称:                netvwifimp.inf",
    "",
    "实例 ID:                PCI\\VEN_8086&DEV_06ED\\3&11583659&0&A2",
    "设备描述:         Nahimic",
    "类名:                 MEDIA",
    "状态:                     问题",
    "问题代码:               10 (0x0A) [CM_PROB_FAILED_START]",
    "问题状态:             0x80000011",
    "驱动程序名称:                oem28.inf",
  ].join("\r\n");
  const devices = parseEnumDevicesOutput(stdout);
  assert.equal(devices.length, 3);
  assert.equal(devices[0].description, "GameViewer Virtual Display Adapter");
  assert.equal(devices[0].status, "Started");
  assert.equal(devices[1].status, "Disabled");
  assert.equal(devices[2].status, "问题");
  assert.equal(isRecoverableDeviceStatus(devices[0].status), false);
  assert.equal(isRecoverableDeviceStatus(devices[1].status), true);
  assert.equal(isRecoverableDeviceStatus(devices[2].status), false);
});

test("中文真机样本 /enum-drivers：发布名称/原始名称（含冒号前空格与 Win10 旧代标签）", async () => {
  const { parseEnumDriversOutput } = await import("./virtual-display-pure.js");
  const stdout = [
    "Microsoft PnP 工具",
    "发布名称 : oem42.inf",
    "原始名称 : example.inf",
    "提供程序名称 : Example Provider",
    "类名 : System",
    "",
    "已发布名称:            oem7.inf",
    "原始名称:            vdd.inf",
  ].join("\r\n");
  const drivers = parseEnumDriversOutput(stdout);
  assert.equal(drivers.length, 2);
  assert.equal(drivers[0].publishedName, "oem42.inf");
  assert.equal(drivers[0].originalName, "example.inf");
  assert.equal(drivers[1].publishedName, "oem7.inf");
  assert.equal(drivers[1].originalName, "vdd.inf");
});

test("恢复队列准入：仅 Disabled/Disconnected 生效，Unknown 不进队列", async () => {
  const { isRecoverableDeviceStatus } = await import("./virtual-display-pure.js");
  assert.equal(isRecoverableDeviceStatus("Disabled"), true);
  assert.equal(isRecoverableDeviceStatus("Disconnected"), true);
  for (const status of ["Started", "Unknown", "已启动", "已停止", "问题", "", "Stopped"]) {
    assert.equal(isRecoverableDeviceStatus(status), false, status);
  }
});

/* R105 HIGH-5：提权命令构造。旧实现 JSON.stringify 的 \" / \\ 转义在 PS 双引号
   字符串里不生效（含反斜杠/空格的路径与实例 ID 会被改写或提前截断），且
   -ArgumentList 收到的是一个 JSON 字符串而非数组。新构造可往返验证。 */
function splitPowerShellSingleQuotedList(payload: string): string[] {
  const elements: string[] = [];
  let index = 0;
  while (index < payload.length) {
    if (payload[index] === ",") { index += 1; continue; }
    if (payload[index] !== "'") throw new Error(`非单引号元素 @${index}: ${payload.slice(index, index + 8)}`);
    let content = "";
    index += 1;
    for (;;) {
      if (index >= payload.length) throw new Error("单引号字面量未闭合");
      if (payload[index] === "'") {
        if (payload[index + 1] === "'") { content += "'"; index += 2; continue; }
        index += 1;
        break;
      }
      content += payload[index];
      index += 1;
    }
    elements.push(content);
  }
  return elements;
}

test("提权命令：含反斜杠/空格/中文的参数原样到达 pnputil（往返验证）", async () => {
  const { pnputilElevatedCommand } = await import("./virtual-display-pure.js");
  const args = ["/add-driver", "C:\\Users\\教 师\\AppData\\Local\\SecAgent\\vdd\\vdd.inf", "/install"];
  const command = pnputilElevatedCommand(args);
  assert.equal(command,
    "Start-Process -Verb RunAs -Wait -FilePath pnputil -ArgumentList '\"/add-driver\"','\"C:\\Users\\教 师\\AppData\\Local\\SecAgent\\vdd\\vdd.inf\"','\"/install\"'");
  const payload = command.slice(command.indexOf("-ArgumentList ") + "-ArgumentList ".length);
  const elements = splitPowerShellSingleQuotedList(payload);
  assert.deepEqual(elements, args.map((arg) => `"${arg}"`), "反斜杠/空格/中文不得被改写");
  assert.deepEqual(elements.map((element) => element.slice(1, -1)), args, "去掉预引号后与原参数逐字节一致");
});

test("提权命令：实例 ID 与单引号参数正确转义，双引号直接拒绝", async () => {
  const { pnputilElevatedCommand, pnputilElevatedArgumentElement } = await import("./virtual-display-pure.js");
  const args = ["/enable-device", "@ROOT\\DISPLAY\\0000", "/delete-driver", "C:\\U'ser\\vdd.inf"];
  const command = pnputilElevatedCommand(args);
  const payload = command.slice(command.indexOf("-ArgumentList ") + "-ArgumentList ".length);
  const elements = splitPowerShellSingleQuotedList(payload);
  assert.deepEqual(elements, args.map((arg) => `"${arg}"`), "反斜杠/空格/单引号不得被改写");
  assert.deepEqual(elements.map((element) => element.slice(1, -1)), args, "去掉预引号后与原参数逐字节一致");
  /* '' 翻倍出现在命令字面量里；解析后的值应还原为单个单引号（上面已验证）。 */
  assert.match(command, /'"C:\\U''ser\\vdd\.inf"'/, "单引号按 PS 规则翻倍");
  assert.throws(() => pnputilElevatedArgumentElement('a"b'), /双引号/);
});

test("卸载目标校验：只认 oem<数字>.inf 发布名", async () => {
  const { isPublishedDriverName } = await import("./virtual-display-pure.js");
  assert.equal(isPublishedDriverName("oem12.inf"), true);
  assert.equal(isPublishedDriverName("OEM34.INF"), true);
  for (const name of ["vdd.inf", "oem.inf", "oemabc.inf", "oem12", "oem12.inf.bak", "", "oem12x.inf"]) {
    assert.equal(isPublishedDriverName(name), false, name);
  }
});
