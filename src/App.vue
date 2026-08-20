<script setup lang="ts">
import { ref } from "vue";
import { importErrorMessage } from "./import-feedback.js";

const locked = ref(true);
const password = ref("");
const search = ref("");
const message = ref("本地服务尚未连接");
const showImport = ref(false);
const importText = ref("");
const importMessage = ref("");
const importing = ref(false);
const entries = ref<Array<{ id: string; name: string; issuer: string; account: string; code: string; remaining: number }>>([]);

let sessionToken = "";
async function unlock() { if (!password.value) return; const response = await fetch("/api/session/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: password.value }) }); if (!response.ok) { message.value = "解锁失败"; return; } sessionToken = (await response.json()).token; locked.value = false; password.value = ""; await refresh(); }
async function refresh() { const response = await fetch("/api/entries", { headers: { authorization: `Bearer ${sessionToken}` } }); if (response.ok) entries.value = (await response.json()).entries; }
async function lock() { await fetch("/api/session/lock", { method: "POST", headers: { authorization: `Bearer ${sessionToken}` } }); sessionToken = ""; locked.value = true; entries.value = []; message.value = "已锁定；验证码已从页面清除"; }
function importEntry() { showImport.value = true; importText.value = ""; importMessage.value = ""; }
function cancelImport() { if (!importing.value) showImport.value = false; }
async function submitImport() {
  if (importing.value) return;
  importing.value = true;
  importMessage.value = "";
  try {
    const response = await fetch("/api/entries/import", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${sessionToken}` }, body: JSON.stringify({ text: importText.value }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { error?: unknown };
      importMessage.value = importErrorMessage(typeof payload.error === "string" ? payload.error : "request_failed");
      return;
    }
    showImport.value = false;
    importText.value = "";
    message.value = "导入成功";
    await refresh();
  } catch {
    importMessage.value = "无法连接本机服务，请确认 Ume Authenticator 正在运行";
  } finally {
    importing.value = false;
  }
}
const filtered = () => entries.value.filter((entry) => `${entry.name} ${entry.issuer} ${entry.account}`.toLowerCase().includes(search.value.toLowerCase()));
</script>

<template>
  <main class="shell">
    <header class="header"><div><p class="eyebrow">LOCAL-ONLY AUTHENTICATOR</p><h1>验证码保险箱</h1></div><span class="badge">仅本机存储 · 不同步云端</span></header>
    <section v-if="locked" class="panel unlock"><h2>输入本地口令</h2><p>服务默认锁定。口令不会写入文件或 Keychain。</p><input v-model="password" type="password" placeholder="本地解锁口令" @keyup.enter="unlock" /><button class="primary" @click="unlock">解锁</button><p class="hint">{{ message }}</p></section>
    <template v-else>
      <section class="toolbar"><input v-model="search" placeholder="搜索名称、发行方或账号" /><button class="primary" @click="importEntry">导入条目</button><button class="secondary" @click="lock">立即锁定</button></section>
      <section class="panel security"><strong>安全状态</strong><span>已解锁 · 仅本机 · 不自动填充</span><small>备份为本地 AES-256-GCM 文件，Keychain 只保存应用密钥。</small></section>
      <section v-if="filtered().length" class="list"><article v-for="entry in filtered()" :key="entry.id" class="entry"><div><h3>{{ entry.name }}</h3><p>{{ entry.issuer }} · {{ entry.account }}</p></div><div class="code">{{ entry.code }}<small>{{ entry.remaining ? `${entry.remaining} 秒后刷新` : "HOTP" }}</small></div></article></section>
      <section v-else class="panel empty"><h2>还没有条目</h2><p>导入 otpauth URI 或 Google Authenticator migration 数据后，这里只显示名称和当前验证码。</p><button class="primary" @click="importEntry">导入第一个条目</button></section>
      <section v-if="showImport" class="modal-backdrop"><div class="modal panel"><h2>导入条目</h2><p>内容只发送到本机服务，不会上传。</p><textarea v-model="importText" rows="6" placeholder="otpauth://totp/..." :disabled="importing" /><p v-if="importMessage" class="import-error" role="alert">{{ importMessage }}</p><div class="modal-actions"><button class="secondary" :disabled="importing" @click="cancelImport">取消</button><button class="primary" :disabled="importing || !importText.trim()" @click="submitImport">{{ importing ? "导入中…" : "本地导入" }}</button></div></div></section>
    </template>
  </main>
</template>
