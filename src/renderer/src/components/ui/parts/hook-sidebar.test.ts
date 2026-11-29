/**
 * R105 HIGH-2 回归锁：HookSidebar 分组必须恢复 R101 语义——只有「条目带
 * group」或「还没有任何段」才开新段，其余一律并入当前段。
 * 用真实调用数据（SettingsApp 15 项 4 组 + 动态插件页）验证。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { groupSidebarSections, type HookSidebarItem } from "./hook-sidebar.js";

/* 与 SettingsApp.tsx 的 settingsNavGroups 逐字一致（R104 基线）。 */
const settingsNavGroups: Array<{ label: string; items: Array<{ id: string; label: string }> }> = [
  { label: "通用", items: [{ id: "settings-account", label: "账户与通用" }] },
  { label: "基础", items: [{ id: "settings-wake", label: "随时唤醒" }, { id: "settings-rules", label: "规则与记忆" }, { id: "settings-sessions", label: "已归档会话" }, { id: "settings-observe", label: "操作观察" }, { id: "settings-system", label: "系统" }, { id: "settings-updates", label: "更新" }, { id: "settings-telemetry", label: "诊断与隐私" }] },
  { label: "语音", items: [{ id: "settings-tts", label: "朗读" }, { id: "settings-asr", label: "语音识别" }] },
  { label: "模型与服务", items: [{ id: "settings-models", label: "模型" }, { id: "settings-websearch", label: "联网搜索" }, { id: "settings-mcp", label: "MCP 服务" }, { id: "settings-plugins", label: "插件" }, { id: "settings-commands", label: "命令" }] }
];

function callerItems(pluginPages: Array<{ id: string; label: string }> = []): HookSidebarItem[] {
  return [
    ...settingsNavGroups.flatMap((group) => group.items.map((item, itemIndex) => ({
      id: item.id,
      label: item.label,
      ...(itemIndex === 0 ? { group: group.label } : {})
    }))),
    ...pluginPages.map((item, index) => ({
      id: item.id,
      label: item.label,
      ...(index === 0 ? { group: "插件设置" } : {})
    }))
  ];
}

test("真实调用数据（15 项 4 组）：段数=组数，组内条目完整，key 无重复", () => {
  const sections = groupSidebarSections(callerItems());
  assert.equal(sections.length, 4);
  assert.deepEqual(sections.map((section) => section.label), ["通用", "基础", "语音", "模型与服务"]);
  assert.deepEqual(sections.map((section) => section.entries.length), [1, 7, 2, 5]);
  const keys = sections.map((section) => section.label ?? "_ungrouped");
  assert.equal(new Set(keys).size, keys.length, "React key 不得重复");
  assert.deepEqual(sections[1].entries.map((entry) => entry.item.id),
    ["settings-wake", "settings-rules", "settings-sessions", "settings-observe", "settings-system", "settings-updates", "settings-telemetry"]);
  /* 每一项都恰好落进一个段（无丢失、无重复）。 */
  const placed = sections.flatMap((section) => section.entries.map((entry) => entry.item.id));
  assert.equal(placed.length, 15);
  assert.equal(new Set(placed).size, 15);
});

test("动态插件页（首项带 group）并入为独立第 5 段", () => {
  const sections = groupSidebarSections(callerItems([
    { id: "plugin-fix-service", label: "隔离服务面板" },
    { id: "plugin-fix-advanced", label: "高级设置" }
  ]));
  assert.equal(sections.length, 5);
  assert.equal(sections[4].label, "插件设置");
  assert.deepEqual(sections[4].entries.map((entry) => entry.item.id), ["plugin-fix-service", "plugin-fix-advanced"]);
});

test("首项无 group 时并入无标签段；带 group 的项开新段", () => {
  const sections = groupSidebarSections([
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C", group: "组" },
    { id: "d", label: "D" }
  ]);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].label, null);
  assert.deepEqual(sections[0].entries.map((entry) => entry.item.id), ["a", "b"]);
  assert.equal(sections[1].label, "组");
  assert.deepEqual(sections[1].entries.map((entry) => entry.item.id), ["c", "d"]);
});

test("空列表与 null 兜底不产生段（IPC 缺字段防崩溃契约）", () => {
  assert.deepEqual(groupSidebarSections([]), []);
  assert.deepEqual(groupSidebarSections(undefined as unknown as HookSidebarItem[]), []);
});
