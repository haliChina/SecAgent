/**
 * 虚拟显示器管理的纯解析逻辑（R100）——与 electron 依赖分离，
 * node --test 可直接测试；virtual-display.ts 组合执行层引用。
 */

/** 已知虚拟屏的设备描述特征（小写包含匹配）。模块内私有。 */
const VIRTUAL_DISPLAY_PATTERNS = [
  "virtual display driver", // VirtualDrivers/Virtual-Display-Driver（推荐）
  "virtual display",
  "gameviewer", // 网易 UU 远程
  "parsec",
  "duetdisplay",
  "spacedesk",
  "idd sample driver", // 微软 IddCx 样例
];

import path from "node:path";

export function isVirtualDisplayDescription(description: string): boolean {
  const lower = description.toLowerCase();
  return VIRTUAL_DISPLAY_PATTERNS.some((pattern) => lower.includes(pattern));
}

/* pnputil 输出随系统语言本地化——目标用户是中文 Windows，只认英文标签会导致
   设备列表恒空、installed 恒 false。标签/状态值均取自真机输出样本，不许猜：
   - 中文 /enum-devices（233 台设备实测报告 kitsuneMori96/Program 与蓝牙枚举
     样本 caucy2026/kemi-bt-board）：实例 ID / 设备描述 / 状态（已启动、已停止、
     已禁用、问题）/ 驱动程序名称；中文输出还存在「发布名称 : 」这类冒号前带
     空格的写法（Chunyu33/light-c 真机样本），因此标签与冒号间允许空白。
   - Disconnected 的中文译文未在真机核实——保持不映射（Unknown 语义），解析
     层绝不猜译。 */
const ENUM_DEVICES_LABELS = {
  instanceId: /^(?:Instance ID|实例 ID)\s*:\s*(.+)$/,
  description: /^(?:Device Description|设备描述)\s*:\s*(.+)$/,
  status: /^(?:Status|状态)\s*:\s*(.+)$/,
};
/** 真机样本证实过的状态值 → 逻辑态；其余（已停止/问题/未收录语种）原样保留。 */
const DEVICE_STATUS_ALIASES: Record<string, string> = {
  "started": "Started",
  "已启动": "Started",
  "disabled": "Disabled",
  "已禁用": "Disabled",
};
function normalizeDeviceStatus(status: string): string {
  return DEVICE_STATUS_ALIASES[status.trim().toLowerCase()] ?? status;
}

/** 恢复队列准入（R105 HIGH-4）：只收明确识别为 Disabled / Disconnected 的设备；
 *  Unknown / 未收录语种的状态原文一律不进队列（宁可不恢复，不可误操作）。 */
export function isRecoverableDeviceStatus(status: string): boolean {
  return status === "Disabled" || status === "Disconnected";
}

/* R105 HIGH-5：提权命令构造（纯函数，node --test 可测）。
 * 旧实现 `JSON.stringify(args.map(a => `"${a}"`).join(","))` 的问题：
 *  1. JSON.stringify 会把反斜杠翻倍（C:\x → "C:\\x"）、把内嵌引号转成 \"，
 *     而 PowerShell 双引号字符串里反斜杠是普通字符、双引号也无法用 \" 转义
 *     （会被提前终止），路径与实例 ID 到达 pnputil 时已被改写或截断；
 *  2. -ArgumentList 收到的是「一个 JSON 字符串」而不是 PowerShell 数组。
 * 修正：每个元素自带成对双引号（Start-Process 把数组以空格拼接交给原生
 * 进程，含空格的路径/实例 ID 必须预引号），再以单引号字面量嵌入 -Command——
 * PS 单引号字符串除 '' → ' 外没有任何转义，反斜杠/空格/中文原样保留。 */

/** PowerShell 单引号字符串字面量。 */
function powerShellSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** -ArgumentList 单个元素：内容为带成对双引号的原始参数。 */
export function pnputilElevatedArgumentElement(value: string): string {
  if (value.includes('"')) throw new Error(`pnputil 参数不能包含双引号：${value}`);
  return powerShellSingleQuoted(`"${value}"`);
}

/** 完整提权命令（-Verb RunAs 弹 UAC，-Wait 等待完成）。 */
export function pnputilElevatedCommand(args: string[]): string {
  return `Start-Process -Verb RunAs -Wait -FilePath pnputil -ArgumentList ${args.map(pnputilElevatedArgumentElement).join(",")}`;
}

/** 卸载目标校验：只认 pnputil /enum-drivers 报告的 oem<数字>.inf 发布名。 */
export function isPublishedDriverName(name: string): boolean {
  return /^oem\d+\.inf$/i.test(name);
}

/** R105 HIGH-3：驱动包目录统一为 %LOCALAPPDATA%\SecAgent\vdd（用户可写、升级不丢）。
 *  旧版打包进安装目录 resources/vdd 只作兼容回落（有就认、没有不报错、不强制）。 */
export function driverPackCandidates(localAppData: string | undefined, home: string, fallbackRoot: string | null): string[] {
  const primary = path.join(localAppData || path.join(home, "AppData", "Local"), "SecAgent", "vdd");
  const fallback = fallbackRoot ? path.join(fallbackRoot, "vdd") : null;
  return fallback && fallback !== primary ? [primary, fallback] : [primary];
}

/** 按候选顺序找第一个含 vdd.inf 的驱动包目录，返回 vdd.inf 全路径；找不到返回 null。 */
export function findDriverPackInf(candidates: string[], exists: (candidate: string) => boolean): string | null {
  for (const candidate of candidates) {
    if (exists(path.join(candidate, "vdd.inf"))) return path.join(candidate, "vdd.inf");
  }
  return null;
}

/** pnputil /enum-devices /class Display 输出 → 设备三元组（含状态）。
 * 状态取值：Started（工作）/ Disabled（被禁用——虚拟屏「消失」主因之一）/
 * Disconnected（驱动在、设备断开——重启或重装驱动可恢复）/ 其他。 */
export interface EnumeratedDisplayDevice { instanceId: string; description: string; status: string; }

export function parseEnumDevicesOutput(stdout: string): EnumeratedDisplayDevice[] {
  const devices: EnumeratedDisplayDevice[] = [];
  let instanceId = "";
  let description = "";
  let status = "";
  const flush = () => {
    if (instanceId && description) devices.push({ instanceId, description, status: status ? normalizeDeviceStatus(status) : "Unknown" });
    instanceId = "";
    description = "";
    status = "";
  };
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    const idMatch = ENUM_DEVICES_LABELS.instanceId.exec(trimmed);
    if (idMatch) { flush(); instanceId = idMatch[1].trim(); continue; }
    const descMatch = ENUM_DEVICES_LABELS.description.exec(trimmed);
    if (descMatch) { description = descMatch[1].trim(); continue; }
    const statusMatch = ENUM_DEVICES_LABELS.status.exec(trimmed);
    /* 问题状态: / Problem Status: 以别的字开头，锚定表达式天然不误吞。 */
    if (statusMatch) { status = statusMatch[1].trim(); continue; }
  }
  flush();
  return devices;
}

/** pnputil /enum-drivers 输出 → 第三方驱动清单（卸载按 oem inf 反查）。
 *  中文标签：发布名称（Win11；Win10 旧版为 已发布名称）/ 原始名称（真机样本）。 */
export function parseEnumDriversOutput(stdout: string): Array<{ publishedName: string; originalName: string }> {
  const drivers: Array<{ publishedName: string; originalName: string }> = [];
  let current: { publishedName?: string; originalName?: string } = {};
  const flush = () => {
    if (current.publishedName) drivers.push({ publishedName: current.publishedName, originalName: current.originalName || "" });
    current = {};
  };
  const published = /^(?:Published Name|发布名称|已发布名称)\s*:\s*(.+)$/;
  const original = /^(?:Original Name|原始名称)\s*:\s*(.+)$/;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    const publishedMatch = published.exec(trimmed);
    const originalMatch = original.exec(trimmed);
    if (publishedMatch) {
      flush();
      current.publishedName = publishedMatch[1].trim();
    }
    if (originalMatch) current.originalName = originalMatch[1].trim();
  }
  flush();
  return drivers;
}
