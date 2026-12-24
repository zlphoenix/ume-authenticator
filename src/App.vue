<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { copyCode as writeCodeToClipboard } from "./clipboard.js";
import { advanceCountdown } from "./countdown.js";
import { importErrorMessage, readImportResult } from "./import-feedback.js";
import McpSetup from "./McpSetup.vue";
import type { AuthenticatorGroup, EntryDto } from "./shared/types.js";

const locked = ref(true); const password = ref(""); const search = ref(""); const message = ref("本地服务尚未连接");
const importStatus = ref("");
const showImport = ref(false); const importText = ref(""); const importGroupId = ref("default"); const importMessage = ref(""); const importing = ref(false);
const showExport = ref(false); const exportPassword = ref(""); const exportMessage = ref(""); const exporting = ref(false);
const showMcp = ref(false);
const groups = ref<AuthenticatorGroup[]>([]); const entries = ref<EntryDto[]>([]); const refreshing = ref(false); const dragEntryId = ref<string | null>(null);
const editEntry = ref<EntryDto | null>(null); const editName = ref(""); const editIssuer = ref(""); const editAccount = ref(""); const editGroupId = ref("default"); const editMessage = ref("");
const copiedEntryId = ref<string | null>(null); const copyMessage = ref("");
let sessionToken = ""; let timer: number | undefined; let copyTimer: number | undefined; let lastCountdownAt = 0; let refreshGeneration = 0;
const headers = () => ({ authorization: `Bearer ${sessionToken}` });
const filtered = computed(() => entries.value.filter((entry) => `${entry.name} ${entry.issuer} ${entry.account}`.toLowerCase().includes(search.value.toLowerCase())));
const entriesFor = (groupId: string) => filtered.value.filter((entry) => entry.groupId === groupId);
const progress = (entry: EntryDto) => entry.type === "hotp" ? 0 : Math.max(0, Math.min(100, (entry.remaining / (entry.period ?? 30)) * 100));

async function unlock() { if (!password.value) return; const response = await fetch("/api/session/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: password.value }) }); if (!response.ok) { message.value = "解锁失败"; return; } sessionToken = (await response.json()).token; locked.value = false; password.value = ""; await refresh(); startCountdown(); }
async function refresh() {
  if (!sessionToken || refreshing.value) return;
  refreshing.value = true;
  const generation = refreshGeneration;
  try {
    const [groupResponse, entryResponse] = await Promise.all([
      fetch("/api/groups", { headers: headers() }), fetch("/api/entries", { headers: headers() }),
    ]);
    const [groupData, entryData] = await Promise.all([
      groupResponse.ok ? groupResponse.json() : null, entryResponse.ok ? entryResponse.json() : null,
    ]);
    if (generation !== refreshGeneration) return;
    if (groupData) groups.value = groupData.groups;
    if (entryData) entries.value = entryData.entries;
  } catch {
    if (generation === refreshGeneration) message.value = "无法连接本机服务，请确认 Ume Authenticator 正在运行";
  } finally {
    if (generation === refreshGeneration) refreshing.value = false;
  }
}
async function tickCountdown() { if (locked.value || refreshing.value) return; const now = Date.now(); const elapsed = Math.max(1, Math.floor((now - lastCountdownAt) / 1000)); lastCountdownAt = now; const next = advanceCountdown(entries.value, elapsed); entries.value = next.entries; if (next.refreshNeeded) await refresh(); }
function startCountdown() { stopCountdown(); lastCountdownAt = Date.now(); timer = window.setInterval(() => { void tickCountdown(); }, 1000); }
function stopCountdown() { if (timer !== undefined) window.clearInterval(timer); timer = undefined; lastCountdownAt = 0; }
async function lock() { await fetch("/api/session/lock", { method: "POST", headers: headers() }); refreshGeneration++; refreshing.value = false; sessionToken = ""; locked.value = true; showMcp.value = false; importStatus.value = ""; search.value = ""; entries.value = []; groups.value = []; stopCountdown(); message.value = "已锁定；验证码已从页面清除"; }
function openExport() { showExport.value = true; exportPassword.value = ""; exportMessage.value = ""; }
function cancelExport() { if (!exporting.value) { showExport.value = false; exportPassword.value = ""; } }
async function submitExport() { if (exporting.value) return; if (exportPassword.value.length < 8) { exportMessage.value = "备份口令至少需要 8 位"; return; } exporting.value = true; exportMessage.value = ""; try { const response = await fetch("/api/backup/export", { method: "POST", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ password: exportPassword.value }) }); if (!response.ok) { exportMessage.value = await safeError(response); return; } const blob = new Blob([JSON.stringify(await response.json())], { type: "application/json" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `ume-${new Date().toISOString().slice(0, 10)}.authenticator-backup`; anchor.click(); URL.revokeObjectURL(url); showExport.value = false; exportPassword.value = ""; message.value = "加密备份已导出"; } catch { exportMessage.value = "无法连接本机服务，请确认 Ume Authenticator 正在运行"; } finally { exporting.value = false; } }
function importEntry() { importStatus.value = ""; showImport.value = true; importText.value = ""; importMessage.value = ""; importGroupId.value = groups.value[0]?.id || "default"; }
function cancelImport() { if (!importing.value) { showImport.value = false; importText.value = ""; } }
async function submitImport() {
  if (importing.value) return;
  importing.value = true;
  importMessage.value = "";
  const groupId = importGroupId.value;
  const activeToken = sessionToken;
  try {
    const response = await fetch("/api/entries/import", {
      method: "POST", headers: { "content-type": "application/json", ...headers() },
      body: JSON.stringify({ text: importText.value, groupId }),
    });
    if (!response.ok) { importMessage.value = await safeError(response); return; }
    const result = await readImportResult(response);
    if (activeToken !== sessionToken) return;
    // A countdown refresh started before the import may still contain the old list.
    refreshGeneration++;
    refreshing.value = false;
    if (!result) {
      importMessage.value = "未能确认导入结果，请先关闭弹窗核对目标分组，避免重复导入";
      await refresh();
      return;
    }
    entries.value = result.entries;
    const group = groups.value.find(item => item.id === groupId);
    if (group) group.collapsed = false;
    search.value = "";
    importStatus.value = `已导入 ${result.importedCount} 条到「${group?.name ?? "目标分组"}」`;
    showImport.value = false;
    importText.value = "";
  } catch {
    importMessage.value = "连接中断，无法确认导入结果，请先核对目标分组，避免重复导入";
  } finally {
    importing.value = false;
  }
}
async function createGroup() { const name = window.prompt("新分组名称"); if (!name?.trim()) return; const response = await fetch("/api/groups", { method: "POST", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ name }) }); if (!response.ok) return window.alert(await safeError(response)); const group = (await response.json()).group as AuthenticatorGroup; groups.value.push(group); importGroupId.value = group.id; }
async function toggleGroup(group: AuthenticatorGroup) { const response = await fetch(`/api/groups/${encodeURIComponent(group.id)}`, { method: "PATCH", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ collapsed: !group.collapsed }) }); if (!response.ok) return window.alert(await safeError(response)); group.collapsed = (await response.json()).group.collapsed; }
async function renameGroup(group: AuthenticatorGroup) { const name = window.prompt("分组名称", group.name); if (!name?.trim()) return; const response = await fetch(`/api/groups/${encodeURIComponent(group.id)}`, { method: "PATCH", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ name }) }); if (!response.ok) return window.alert(await safeError(response)); group.name = (await response.json()).group.name; }
async function deleteGroup(group: AuthenticatorGroup) { if (!window.confirm(`删除“${group.name}”后，其中的验证码会移动到默认分组。是否继续？`)) return; const response = await fetch(`/api/groups/${encodeURIComponent(group.id)}`, { method: "DELETE", headers: headers() }); if (!response.ok) return window.alert(await safeError(response)); await refresh(); }
function beginEdit(entry: EntryDto) { editEntry.value = entry; editName.value = entry.name; editIssuer.value = entry.issuer; editAccount.value = entry.account; editGroupId.value = entry.groupId; editMessage.value = ""; }
async function saveEdit() { const entry = editEntry.value; if (!entry) return; const response = await fetch(`/api/entries/${encodeURIComponent(entry.id)}`, { method: "PATCH", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ name: editName.value, issuer: editIssuer.value, account: editAccount.value }) }); if (!response.ok) { editMessage.value = await safeError(response); return; } if (editGroupId.value !== entry.groupId) { const move = await fetch(`/api/entries/${encodeURIComponent(entry.id)}/move`, { method: "POST", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ groupId: editGroupId.value }) }); if (!move.ok) { editMessage.value = await safeError(move); return; } } editEntry.value = null; await refresh(); }
async function deleteEntry(entry: EntryDto) { if (!window.confirm(`删除“${entry.name}”的验证码条目？此操作无法撤销。`)) return; const response = await fetch(`/api/entries/${encodeURIComponent(entry.id)}`, { method: "DELETE", headers: headers() }); if (!response.ok) return window.alert(await safeError(response)); await refresh(); }
function dragStart(entry: EntryDto, event: DragEvent) { if ((event.target as HTMLElement | null)?.closest(".code-area")) { event.preventDefault(); return; } dragEntryId.value = entry.id; event.dataTransfer?.setData("text/plain", entry.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; }
async function dropToGroup(groupId: string) { const id = dragEntryId.value; dragEntryId.value = null; const entry = entries.value.find((candidate) => candidate.id === id); if (!id || !entry || entry.groupId === groupId) return; const name = groups.value.find((group) => group.id === groupId)?.name || "目标分组"; if (!window.confirm(`将“${entry.name}”移动到“${name}”？`)) return; const response = await fetch(`/api/entries/${encodeURIComponent(id)}/move`, { method: "POST", headers: { "content-type": "application/json", ...headers() }, body: JSON.stringify({ groupId }) }); if (!response.ok) return window.alert(await safeError(response)); await refresh(); }
async function copyCode(entry: EntryDto) { const writer = navigator.clipboard?.writeText?.bind(navigator.clipboard); const copied = writer ? await writeCodeToClipboard(entry.code, writer) : false; if (copyTimer !== undefined) window.clearTimeout(copyTimer); copiedEntryId.value = copied ? entry.id : null; copyMessage.value = copied ? "验证码已复制到剪贴板" : "复制失败，请选中验证码后手动复制"; copyTimer = window.setTimeout(() => { copiedEntryId.value = null; copyMessage.value = ""; }, 1800); }
async function safeError(response: Response) { const data = await response.json().catch(() => ({})) as { error?: unknown }; return importErrorMessage(typeof data.error === "string" ? data.error : "request_failed"); }
onBeforeUnmount(() => { stopCountdown(); if (copyTimer !== undefined) window.clearTimeout(copyTimer); });
</script>

<template>
  <main class="shell">
    <header class="header"><div><p class="eyebrow">LOCAL-ONLY AUTHENTICATOR</p><h1>验证码保险箱</h1></div><span class="badge">仅本机存储 · 不同步云端</span></header>
    <section v-if="locked" class="panel unlock"><h2>输入本地口令</h2><p>服务默认锁定。口令不会写入文件或 Keychain。</p><input v-model="password" type="password" placeholder="本地解锁口令" @keyup.enter="unlock" /><button class="primary" @click="unlock">解锁</button><p class="hint">{{ message }}</p></section>
    <template v-else>
      <section class="toolbar"><input v-model="search" placeholder="搜索名称、服务名称或用户名" /><button class="primary" @click="importEntry">导入条目</button><button class="secondary" @click="openExport">导出备份</button><button class="secondary" @click="createGroup">新建分组</button><button class="secondary" @click="lock">立即锁定</button></section>
      <section class="panel security"><strong>安全状态</strong><span>已解锁 · 仅本机 · 不自动填充</span><small>条目与分组均保存为本地 AES-256-GCM 文件。</small></section>
      <button type="button" class="secondary mcp-toggle" :aria-expanded="showMcp" @click="showMcp = !showMcp">{{ showMcp ? "关闭 MCP 设置" : "MCP 接入" }}</button>
      <McpSetup v-if="showMcp" :entries="entries" :groups="groups" :headers="headers" />
      <p v-if="importStatus" class="import-status" role="status">{{ importStatus }} <button type="button" class="text-button" @click="importStatus = ''">关闭</button></p>
      <section v-if="groups.length" class="groups">
        <article v-for="group in groups" :key="group.id" class="group" @dragover.prevent @drop="dropToGroup(group.id)">
          <header class="group-header"><button class="group-toggle" @click="toggleGroup(group)">{{ group.collapsed ? "▸" : "▾" }} {{ group.name }} <small>{{ entriesFor(group.id).length }} 条{{ group.collapsed ? " · 点击展开" : "" }}</small></button><span class="group-actions"><button v-if="group.id !== 'default'" class="text-button" @click="renameGroup(group)">改名</button><button v-if="group.id !== 'default'" class="text-button danger" @click="deleteGroup(group)">删除</button></span></header>
          <div v-if="!group.collapsed" class="list"><article v-for="entry in entriesFor(group.id)" :key="entry.id" class="entry" draggable="true" @dragstart="dragStart(entry, $event)"><div><h3>{{ entry.name }}</h3><p>{{ entry.issuer }} · {{ entry.account }}</p></div><div class="entry-right"><div class="code-area"><div class="code" :aria-label="`${entry.name} 当前验证码`">{{ entry.code }}<small>{{ entry.type === 'hotp' ? 'HOTP' : `${entry.remaining} 秒后刷新` }}</small></div><button class="copy-button" type="button" :aria-label="`复制 ${entry.name} 的验证码`" @click="copyCode(entry)">{{ copiedEntryId === entry.id ? "已复制" : "复制" }}</button></div><div v-if="entry.type !== 'hotp'" class="countdown" :style="{ '--progress': `${progress(entry)}%` }" :aria-label="`${entry.remaining} 秒后刷新`"><span>{{ entry.remaining }}</span></div><div class="entry-actions"><button class="text-button" @click="beginEdit(entry)">编辑</button><button class="text-button danger" @click="deleteEntry(entry)">删除</button></div></div></article></div>
        </article>
      </section>
      <p v-if="copyMessage" class="copy-feedback" role="status" aria-live="polite">{{ copyMessage }}</p>
      <section v-if="entries.length === 0" class="panel empty"><h2>还没有条目</h2><p>导入 otpauth URI 或 Google Authenticator migration 数据后，这里只显示名称和当前验证码。</p><button class="primary" @click="importEntry">导入第一个条目</button></section>
      <section v-if="showImport" class="modal-backdrop"><div class="modal panel"><h2>导入条目</h2><p>内容只发送到本机服务，不会上传。</p><label>保存到分组<select v-model="importGroupId" :disabled="importing"><option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option></select></label><button class="text-button" :disabled="importing" @click="createGroup">新建分组</button><textarea v-model="importText" rows="6" placeholder="otpauth://totp/..." :disabled="importing" /><p v-if="importMessage" class="import-error" role="alert">{{ importMessage }}</p><div class="modal-actions"><button class="secondary" :disabled="importing" @click="cancelImport">取消</button><button class="primary" :disabled="importing || !importText.trim()" @click="submitImport">{{ importing ? "导入中…" : "本地导入" }}</button></div></div></section>
      <section v-if="showExport" class="modal-backdrop"><div class="modal panel"><h2>导出加密备份</h2><p>备份包含全部条目和分组，文件只保存密文。请设置一个至少 8 位的备份口令。</p><label>备份口令<input v-model="exportPassword" type="password" autocomplete="new-password" /></label><p v-if="exportMessage" class="import-error" role="alert">{{ exportMessage }}</p><div class="modal-actions"><button class="secondary" :disabled="exporting" @click="cancelExport">取消</button><button class="primary" :disabled="exporting || exportPassword.length < 8" @click="submitExport">{{ exporting ? "导出中…" : "下载 .authenticator-backup" }}</button></div></div></section>
      <section v-if="editEntry" class="modal-backdrop"><div class="modal panel"><h2>编辑验证码条目</h2><label>显示名称<input v-model="editName" /></label><label>服务名称<input v-model="editIssuer" placeholder="例如：生产环境 / 测试环境" /></label><label>用户名<input v-model="editAccount" /></label><label>分组<select v-model="editGroupId"><option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option></select></label><p v-if="editMessage" class="import-error" role="alert">{{ editMessage }}</p><div class="modal-actions"><button class="secondary" @click="editEntry = null">取消</button><button class="primary" @click="saveEdit">保存</button></div></div></section>
    </template>
  </main>
</template>
