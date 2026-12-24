<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { copyCode } from "./clipboard.js";
import type { AuthenticatorGroup, EntryDto } from "./shared/types.js";

type Grant = { alias: string; entryId: string };
const props = defineProps<{ entries: EntryDto[]; groups: AuthenticatorGroup[]; headers: () => Record<string, string> }>();
const grants = ref<Grant[]>([]);
const httpUrl = ref("");
const entryId = ref("");
const alias = ref("");
const search = ref("");
const selectedIds = ref<string[]>([]);
const batchAliases = ref<Record<string, string>>({});
const credential = ref("");
const busy = ref(false);
const feedback = ref("");
const failed = ref(false);
let closed = false;

const isAlias = (value: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
const entriesById = computed(() => new Map(props.entries.map((entry) => [entry.id, entry])));
const bindable = computed(() => isAlias(alias.value) && props.entries.some((entry) => entry.id === entryId.value));
const matchingEntries = computed(() => {
  const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  return props.entries.filter((entry) => {
    const label = entryLabel(entry.id).toLowerCase();
    return terms.every((term) => label.includes(term));
  });
});
const batch = computed(() => selectedIds.value.map((id) => ({ entryId: id, alias: batchAliases.value[id]?.trim() ?? "" })));
const batchError = computed(() => {
  if (batch.value.some((item) => !entriesById.value.has(item.entryId))) return "有条目已不可用，请清空选择后重试。";
  const names = batch.value.map((item) => item.alias);
  if (names.some((name) => !isAlias(name))) return "为每条记录输入别名，使用小写字母、数字、连字符或下划线，并以字母或数字开头。";
  if (new Set(names).size !== names.length) return "每条记录需要不同的别名。";
  const conflict = batch.value.find((item) => grants.value.some((grant) => grant.alias === item.alias && grant.entryId !== item.entryId));
  return conflict ? `别名 ${conflict.alias} 已绑定到其他条目。` : "";
});
const httpCommand = computed(() => `codex mcp add ume-authenticator-http --url ${httpUrl.value} --bearer-token-env-var UME_AUTHENTICATOR_MCP_TOKEN`);
const stdioCommand = "codex mcp add ume-authenticator -- ume-authenticator-mcp serve";

function entryLabel(id: string) {
  const entry = entriesById.value.get(id);
  if (!entry) return "条目已删除或不可用";
  const group = props.groups.find((item) => item.id === entry.groupId);
  return [entry.name, entry.issuer, entry.account, group?.name].filter(Boolean).join(" · ");
}

async function manage(operation: () => Promise<void>) {
  busy.value = true;
  failed.value = false;
  feedback.value = "";
  try {
    await operation();
  } catch (error) {
    failed.value = true;
    feedback.value = error instanceof Error ? error.message : "MCP 操作失败，请重试。";
  } finally {
    busy.value = false;
  }
}

async function request(path: string, method = "GET", data?: object) {
  const response = await fetch(`/api/mcp/${path}`, {
    method,
    headers: { ...props.headers(), ...(data ? { "content-type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401) throw new Error("解锁会话已过期，请锁定页面后重新解锁。");
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    if (error === "alias_in_use") throw new Error("别名已绑定到其他条目，请换一个别名。");
    throw new Error(error === "entry_not_found" ? "该条目已不可用，请重新选择账号。" : "MCP 操作失败，请重试。");
  }
  return response.json();
}

async function refresh() {
  const result = await request("grants") as { grants: Grant[]; httpUrl: string };
  grants.value = result.grants;
  httpUrl.value = result.httpUrl;
}

async function bind() {
  if (!bindable.value || busy.value) return;
  const name = alias.value;
  if (grants.value.some((grant) => grant.alias === name && grant.entryId !== entryId.value)
    && !window.confirm(`将别名 ${name} 改绑到「${entryLabel(entryId.value)}」？`)) return;
  await manage(async () => {
    const grant = await request(`grants/${name}`, "PUT", { entryId: entryId.value }) as Grant;
    grants.value = [...grants.value.filter((item) => item.alias !== grant.alias), grant].sort((a, b) => a.alias.localeCompare(b.alias));
    alias.value = "";
    feedback.value = `已授权 ${grant.alias}。`;
  });
}

async function bindBatch() {
  if (busy.value || !batch.value.length || batchError.value) return;
  const items = batch.value;
  await manage(async () => {
    let saved = 0;
    for (const item of items) {
      try {
        const grant = await request(`grants/${item.alias}`, "PUT", { entryId: item.entryId, createOnly: true }) as Grant;
        grants.value = [...grants.value.filter((existing) => existing.alias !== grant.alias), grant].sort((a, b) => a.alias.localeCompare(b.alias));
        selectedIds.value = selectedIds.value.filter((id) => id !== item.entryId);
        delete batchAliases.value[item.entryId];
        saved++;
      } catch (error) {
        const reason = error instanceof Error ? error.message : "MCP 操作失败，请重试。";
        throw new Error(`已确认 ${saved}/${items.length} 条。${item.alias} 未能确认，剩余条目仍可重试。${reason}`);
      }
    }
    feedback.value = `已授权 ${saved} 条记录。`;
  });
}

async function revoke(name: string) {
  await manage(async () => {
    await request(`grants/${name}`, "DELETE");
    grants.value = grants.value.filter((grant) => grant.alias !== name);
    feedback.value = `已撤销 ${name}。`;
  });
}

async function rotate() {
  if (!window.confirm("生成新的 HTTP 令牌后，旧令牌会立即失效。继续？")) return;
  await manage(async () => {
    const result = await request("http-token", "POST") as { token: string };
    if (closed) return;
    credential.value = result.token;
    feedback.value = "新令牌已生成。";
  });
}

async function copy(value: string) {
  const writer = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  const copied = writer ? await copyCode(value, writer) : false;
  failed.value = !copied;
  feedback.value = copied ? "已复制到剪贴板。" : "复制失败，请手动选中文本并复制。";
}

onMounted(() => void manage(refresh));
onBeforeUnmount(() => { closed = true; credential.value = ""; });
</script>

<template>
  <section class="panel mcp-panel" aria-labelledby="mcp-heading">
    <h2 id="mcp-heading">连接 Coding Agent</h2>
    <section class="mcp-step">
      <h3>授权验证码账号</h3>
      <p>选择已导入的验证码条目，再给它取一个 Agent 调用时使用的别名。HTTP 和 stdio 共用这些授权。</p>
      <form v-if="entries.length" class="mcp-form" @submit.prevent="bind">
        <label>验证码条目
          <select v-model="entryId" :disabled="busy">
            <option disabled value="">选择名称或账号</option>
            <option v-for="entry in entries" :key="entry.id" :value="entry.id">{{ entryLabel(entry.id) }}</option>
          </select>
        </label>
        <label>MCP 别名
          <input v-model.trim="alias" maxlength="64" pattern="[a-z0-9][a-z0-9_\-]{0,63}" placeholder="例如 work-vpn" autocomplete="off" :disabled="busy" />
        </label>
        <button type="submit" class="primary" :disabled="busy || !bindable">授权</button>
      </form>
      <p v-else>请先导入需要授权的验证码条目。</p>
      <details v-if="entries.length" class="mcp-batch">
        <summary>批量授权</summary>
        <label>筛选验证码条目
          <input v-model="search" placeholder="搜索项目、环境或用户名" :disabled="busy" />
        </label>
        <fieldset class="mcp-choices" :disabled="busy">
          <legend>勾选要授权的条目</legend>
          <label v-for="entry in matchingEntries" :key="entry.id" class="mcp-choice">
            <input v-model="selectedIds" type="checkbox" :value="entry.id" />{{ entryLabel(entry.id) }}
          </label>
          <p v-if="!matchingEntries.length">没有匹配的条目。</p>
        </fieldset>
        <form v-if="batch.length" @submit.prevent="bindBatch">
          <label v-for="item in batch" :key="item.entryId" class="mcp-batch-alias">
            <span>{{ entryLabel(item.entryId) }} 的别名</span>
            <input v-model.trim="batchAliases[item.entryId]" maxlength="64" autocomplete="off" :disabled="busy" />
          </label>
          <p v-if="batchError" class="mcp-error">{{ batchError }}</p>
          <button type="submit" class="primary" :disabled="busy || !!batchError">授权所选 {{ batch.length }} 条</button>
          <button type="button" class="text-button" :disabled="busy" @click="selectedIds = []">清空选择</button>
        </form>
      </details>
      <ul v-if="grants.length" class="mcp-grants" aria-label="已授权别名">
        <li v-for="grant in grants" :key="grant.alias">
          <div><code>{{ grant.alias }}</code> <span>{{ entryLabel(grant.entryId) }}</span></div>
          <button type="button" class="text-button danger" :disabled="busy" :aria-label="`撤销 ${grant.alias}`" @click="revoke(grant.alias)">撤销</button>
        </li>
      </ul>
      <p v-if="feedback" :role="failed ? 'alert' : 'status'" :class="{ 'mcp-error': failed }">{{ feedback }}</p>
    </section>

    <section class="mcp-step">
      <h3>用 Tool Hub 的 Web 服务接入</h3>
      <p>在 Tool Hub 启动或重启 <code>ume-authenticator</code>。服务运行时，Coding Agent 可用 Streamable HTTP 连接以下地址。</p>
      <div v-if="httpUrl" class="mcp-snippet"><code>{{ httpUrl }}</code><button type="button" class="copy-button" @click="copy(httpUrl)">复制地址</button></div>
      <p>生成令牌后，其他 Agent 可将它配置为 <code>Authorization: Bearer &lt;令牌&gt;</code>。Codex 从启动环境读取 <code>UME_AUTHENTICATOR_MCP_TOKEN</code>。</p>
      <button type="button" class="secondary" :disabled="busy" @click="rotate">生成或轮换 HTTP 令牌</button>
      <div v-if="credential" class="mcp-credential">
        <p>请现在复制令牌。关闭面板或锁定页面后，当前令牌无法再次从页面查看。</p>
        <label>HTTP 令牌<input :value="credential" readonly spellcheck="false" autocomplete="off" /></label>
        <button type="button" class="copy-button" @click="copy(credential)">复制令牌</button>
        <button type="button" class="text-button" @click="credential = ''">隐藏令牌</button>
      </div>
      <p>在 macOS 默认的 zsh 终端执行下列两行。在提示后粘贴令牌，再回车。然后在同一终端注册并启动 Codex。</p>
      <pre class="mcp-snippet">read -rs 'UME_AUTHENTICATOR_MCP_TOKEN?粘贴 HTTP 令牌后回车：'
export UME_AUTHENTICATOR_MCP_TOKEN</pre>
      <div v-if="httpUrl" class="mcp-snippet"><code>{{ httpCommand }}</code><button type="button" class="copy-button" @click="copy(httpCommand)">复制注册命令</button></div>
    </section>

    <details class="mcp-step">
      <summary>用本机 stdio 接入</summary>
      <p>在项目目录执行 <code>npm ci</code>、<code>npm pack</code>，然后运行 <code>npm install -g ./ume-authenticator-0.1.0.tgz</code>。注册后，Agent 会自动启动 MCP 子进程，可以关闭 Web 服务。</p>
      <div class="mcp-snippet"><code>{{ stdioCommand }}</code><button type="button" class="copy-button" @click="copy(stdioCommand)">复制注册命令</button></div>
      <p>其他支持 stdio 的 Agent 使用命令 <code>ume-authenticator-mcp</code>，参数填 <code>serve</code>。</p>
    </details>

    <p>打开新的 Agent 会话后，试着说「读取 {{ grants[0]?.alias || 'work-vpn' }} 的当前验证码」。验证码会进入 Agent 会话。</p>
  </section>
</template>
