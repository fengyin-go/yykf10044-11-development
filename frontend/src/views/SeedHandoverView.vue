<template>
  <section class="page" data-module="seed-handover">
    <header class="page-head">
      <div>
        <h2>采种交割台账</h2>
        <p class="page-desc">
          分袋手机交割：采集人用母树批次交割单把实交颗粒与保管人交代清楚；供苗端凭单验收，验收联回写台账，重复回传只入账一次。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn ghost" data-testid="reset-scenario" type="button" @click="resetAll">
          重置 M22 场景
        </button>
      </div>
    </header>

    <!-- 当前登录账号：原采集人、接班人、验收人各用自己的账号 -->
    <div class="account-bar" data-testid="account-bar">
      <span class="account-label">当前账号</span>
      <button
        v-for="account in state.accounts"
        :key="account.id"
        type="button"
        class="btn"
        :class="primary(account.id === state.currentAccountId)"
        :data-testid="`switch-${account.id}`"
        @click="switchTo(account.id)"
      >
        {{ account.name }}（{{ account.role }}）
      </button>
    </div>

    <p class="status-legend">
      <span class="legend-item" data-testid="current-account">在岗：{{ currentAccountName }}</span>
    </p>

    <div v-if="message" class="notice" :class="messageOk ? 'notice-ok' : 'notice-bad'" data-testid="message">
      {{ message }}
    </div>

    <!-- 母树批次与可交割份额 -->
    <div class="stat-row">
      <article v-for="batch in state.batches" :key="batch.id" class="stat-card" :data-testid="`batch-${batch.motherTree}`">
        <span class="stat-label">母树批次 {{ batch.motherTree }}（现场清点）</span>
        <strong class="stat-value" data-testid="batch-total">{{ batch.totalCount }} 粒</strong>
        <p class="card-note">{{ batch.note }}</p>
        <p class="card-note">
          已转交（未回交）：<span data-testid="batch-handed">{{ handedOut(batch.id) }}</span> 粒 ｜
          已供苗出库：<span data-testid="batch-supplied">{{ suppliedOut(batch.id) }}</span> 粒 ｜
          原采集人可交割：<strong data-testid="batch-deliverable">{{ deliverable(batch.id) }}</strong> 粒
        </p>
      </article>
    </div>

    <!-- 采集人：办理采种移交（分袋手机交割） -->
    <section class="panel">
      <h3>① 办理采种移交（母树批次交割单）</h3>
      <form class="filter-bar" @submit.prevent="submitHandover">
        <label class="filter-item">
          <span>母树批次</span>
          <select v-model="handoverForm.batchId" data-testid="handover-batch">
            <option v-for="batch in state.batches" :key="batch.id" :value="batch.id">{{ batch.motherTree }}</option>
          </select>
        </label>
        <label class="filter-item">
          <span>袋号</span>
          <input v-model="handoverForm.bagNo" data-testid="handover-bag" placeholder="如 M22-袋1" />
        </label>
        <label class="filter-item">
          <span>实交颗粒数</span>
          <input v-model.number="handoverForm.grainCount" data-testid="handover-count" type="number" min="1" />
        </label>
        <button class="btn primary" data-testid="submit-handover" type="submit" :disabled="!isCollector">
          采集人办理实交
        </button>
      </form>
      <p v-if="!isCollector" class="card-note warn">只有原采集人账号可以办理采种移交。</p>
    </section>

    <!-- 交割单与双方凭据 -->
    <section class="panel">
      <h3>② 母树批次交割单与双方凭据</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>交割单号</th><th>母树/袋号</th><th>实交粒数</th><th>采集人联</th><th>接班人联</th>
              <th>当前状态</th><th>颗粒归属</th><th>可执行动作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="note in state.handovers" :key="note.id" :data-testid="`handover-row-${note.id}`">
              <td>{{ note.id }}</td>
              <td>{{ batchName(note.batchId) }} / {{ note.bagNo }}</td>
              <td data-testid="handover-grains">{{ note.grainCount }}</td>
              <td>{{ accountName(note.collector) }}留存</td>
              <td>{{ accountName(note.receiver) }}留存（持单送验）</td>
              <td data-testid="handover-status">{{ note.status }}</td>
              <td>
                <template v-if="attributionOf(note.id)">
                  下发 {{ attributionOf(note.id)!.issued }} 粒 ｜
                  隔离 {{ attributionOf(note.id)!.isolated }} 粒（{{ accountName(attributionOf(note.id)!.custodianOfIsolated) }}保管）｜
                  持单 {{ attributionOf(note.id)!.withReceiver }} 粒
                </template>
                <span v-else>—</span>
              </td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`action-acceptance-${note.id}`"
                  :disabled="!isInspector"
                  @click="openAcceptance(note.id)"
                >
                  验收人凭单验收
                </button>
                <button
                  class="link"
                  type="button"
                  :data-testid="`action-withdraw-${note.id}`"
                  :disabled="!isCollector"
                  @click="withdraw(note.id)"
                >
                  采集人申请撤回整袋
                </button>
                <button
                  class="link"
                  type="button"
                  :data-testid="`action-return-${note.id}`"
                  :disabled="!isReceiver"
                  @click="returnGrains(note.id)"
                >
                  接班人实际回交隔离粒
                </button>
              </td>
            </tr>
            <tr v-if="!state.handovers.length">
              <td colspan="8" class="empty-state">尚无交割单，先由原采集人办理一袋实交。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 验收人：实物验收弹窗 -->
    <div v-if="acceptanceTarget" class="modal-backdrop" data-testid="acceptance-modal">
      <form class="modal" @submit.prevent="submitAcceptance">
        <h3>供苗端实物验收（{{ acceptanceTarget }}）</h3>
        <p class="card-note">接班人持单送验，验收人登记实收与出库去向；点收粒 + 隔离粒须等于交割实交粒数。</p>
        <label class="create-field">
          <span>已点收（下发育苗）粒数</span>
          <input v-model.number="acceptanceForm.acceptedCount" data-testid="acceptance-accepted" type="number" min="0" />
        </label>
        <label class="create-field">
          <span>隔离退回粒数（退接班人保管）</span>
          <input v-model.number="acceptanceForm.isolatedCount" data-testid="acceptance-isolated" type="number" min="0" />
        </label>
        <label class="create-field">
          <span>出库去向（发给谁）</span>
          <input v-model="acceptanceForm.outbound" data-testid="acceptance-outbound" placeholder="如 育苗工-3号棚" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="acceptanceTarget = ''">取消</button>
          <button class="btn primary" data-testid="submit-acceptance" type="submit">登记验收凭据</button>
        </div>
      </form>
    </div>

    <!-- 验收凭据与台账回写 -->
    <section class="panel">
      <h3>③ 验收凭据（点收联）与采种台账回写</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>凭据号</th><th>交割单</th><th>持单送验</th><th>验收人</th>
              <th>点收粒</th><th>隔离粒</th><th>出库去向</th><th>台账状态</th><th>动作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="voucher in state.vouchers" :key="voucher.id" :data-testid="`voucher-row-${voucher.id}`">
              <td>{{ voucher.id }}</td>
              <td>{{ voucher.handoverId }}</td>
              <td>{{ accountName(voucher.presentedBy) }}</td>
              <td>{{ accountName(voucher.inspector) }}</td>
              <td data-testid="voucher-accepted">{{ voucher.acceptedCount }}</td>
              <td data-testid="voucher-isolated">{{ voucher.isolatedCount }}</td>
              <td>{{ voucher.outbound }}</td>
              <td data-testid="voucher-posted">{{ voucher.postedToLedger ? '已回写台账' : '台账尚未收到' }}</td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`action-post-${voucher.id}`"
                  @click="postVoucher(voucher.id)"
                >
                  补传验收联回写
                </button>
              </td>
            </tr>
            <tr v-if="!state.vouchers.length">
              <td colspan="9" class="empty-state">尚无验收凭据。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 采种交割台账 -->
    <section class="panel">
      <h3>④ 采种交割台账（只统计已回写验收联）</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>交割单</th><th>母树/袋号</th><th>实交</th><th>已入账点收</th><th>已入账隔离</th><th>验收联</th><th>单状态</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in ledger" :key="row.handoverId" :data-testid="`ledger-row-${row.handoverId}`">
              <td>{{ row.handoverId }}</td>
              <td>{{ batchName(row.batchId) }} / {{ row.bagNo }}</td>
              <td>{{ row.handedCount }}</td>
              <td data-testid="ledger-accepted">{{ row.acceptedCount }}</td>
              <td data-testid="ledger-isolated">{{ row.isolatedCount }}</td>
              <td data-testid="ledger-posted">{{ row.posted ? '已收到' : '未收到' }}</td>
              <td>{{ row.status }}</td>
            </tr>
            <tr v-if="!ledger.length">
              <td colspan="7" class="empty-state">台账暂无交割记录。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 采集人：另办供苗 -->
    <section class="panel">
      <h3>⑤ 另办供苗（只动用原采集人可交割份额，袋外颗粒不受撤回影响）</h3>
      <form class="filter-bar" @submit.prevent="submitSupply">
        <label class="filter-item">
          <span>母树批次</span>
          <select v-model="supplyForm.batchId" data-testid="supply-batch">
            <option v-for="batch in state.batches" :key="batch.id" :value="batch.id">{{ batch.motherTree }}</option>
          </select>
        </label>
        <label class="filter-item">
          <span>供苗颗粒数</span>
          <input v-model.number="supplyForm.grainCount" data-testid="supply-count" type="number" min="1" />
        </label>
        <label class="filter-item">
          <span>出库去向</span>
          <input v-model="supplyForm.outbound" data-testid="supply-outbound" placeholder="如 另办供苗-东区苗床" />
        </label>
        <button class="btn primary" data-testid="submit-supply" type="submit" :disabled="!isCollector">
          采集人另办供苗
        </button>
      </form>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>供苗单号</th><th>批次</th><th>出库粒数</th><th>去向</th><th>经办人</th></tr></thead>
          <tbody>
            <tr v-for="order in state.supplies" :key="order.id" :data-testid="`supply-row-${order.id}`">
              <td>{{ order.id }}</td>
              <td>{{ batchName(order.batchId) }}</td>
              <td data-testid="supply-grains">{{ order.grainCount }}</td>
              <td>{{ order.outbound }}</td>
              <td>{{ accountName(order.applicant) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 撤回申请留痕 -->
    <section class="panel">
      <h3>⑥ 撤回申请留痕</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>申请号</th><th>交割单</th><th>申请人</th><th>申请粒数</th><th>受理</th><th>办理说明</th></tr></thead>
          <tbody>
            <tr v-for="item in state.withdrawals" :key="item.id" :data-testid="`withdrawal-row-${item.id}`">
              <td>{{ item.id }}</td>
              <td>{{ item.handoverId }}</td>
              <td>{{ accountName(item.applicant) }}</td>
              <td>{{ item.requestedCount }}</td>
              <td data-testid="withdrawal-approved">{{ item.approved ? '已受理' : '未受理' }}</td>
              <td>{{ item.decision }}</td>
            </tr>
            <tr v-if="!state.withdrawals.length">
              <td colspan="6" class="empty-state">尚无撤回申请。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import {
  createHandover,
  createSupplyOrder,
  getAttribution,
  getLedger,
  getState,
  postAcceptance,
  recordAcceptance,
  requestWithdrawal,
  resetScenario,
  returnIsolatedGrains,
  switchAccount,
} from '@/api/handover-service'
import {
  ACCOUNT_COLLECTOR,
  ACCOUNT_INSPECTOR,
  ACCOUNT_RECEIVER,
  collectorDeliverable,
  handedOutCount,
  suppliedOutCount,
} from '@/domain/seed-handover/logic'
import type { HandoverState } from '@/domain/seed-handover/types'

const state = ref<HandoverState>(getState())
const message = ref('')
const messageOk = ref(true)

const handoverForm = reactive({ batchId: state.value.batches[0]?.id ?? '', bagNo: 'M22-袋1', grainCount: 40 })
const supplyForm = reactive({ batchId: state.value.batches[0]?.id ?? '', grainCount: 60, outbound: '' })
const acceptanceTarget = ref('')
const acceptanceForm = reactive({ acceptedCount: 36, isolatedCount: 4, outbound: '育苗工-3号棚' })

const isCollector = computed(() => state.value.currentAccountId === ACCOUNT_COLLECTOR)
const isReceiver = computed(() => state.value.currentAccountId === ACCOUNT_RECEIVER)
const isInspector = computed(() => state.value.currentAccountId === ACCOUNT_INSPECTOR)
const currentAccountName = computed(
  () => state.value.accounts.find((item) => item.id === state.value.currentAccountId)?.name ?? '',
)
const ledger = computed(() => getLedger())

function primary(active: boolean): Record<string, boolean> {
  return { primary: active }
}

function refresh() {
  state.value = getState()
}

function notify(ok: boolean, text: string) {
  messageOk.value = ok
  message.value = text
}

function switchTo(accountId: string) {
  const result = switchAccount(accountId)
  refresh()
  notify(result.ok, result.message)
}

function accountName(id: string): string {
  return state.value.accounts.find((item) => item.id === id)?.name ?? id
}

function batchName(batchId: string): string {
  return state.value.batches.find((item) => item.id === batchId)?.motherTree ?? batchId
}

function handedOut(batchId: string): number {
  return handedOutCount(state.value, batchId)
}

function suppliedOut(batchId: string): number {
  return suppliedOutCount(state.value, batchId)
}

function deliverable(batchId: string): number {
  return collectorDeliverable(state.value, batchId)
}

function attributionOf(handoverId: string) {
  return getAttribution(handoverId)
}

function submitHandover() {
  const result = createHandover({
    batchId: handoverForm.batchId,
    bagNo: handoverForm.bagNo,
    grainCount: Number(handoverForm.grainCount),
  })
  refresh()
  notify(result.ok, result.message)
}

function openAcceptance(handoverId: string) {
  acceptanceTarget.value = handoverId
  message.value = ''
}

function submitAcceptance() {
  const result = recordAcceptance({
    handoverId: acceptanceTarget.value,
    acceptedCount: Number(acceptanceForm.acceptedCount),
    isolatedCount: Number(acceptanceForm.isolatedCount),
    outbound: acceptanceForm.outbound,
  })
  refresh()
  notify(result.ok, result.message)
  if (result.ok) acceptanceTarget.value = ''
}

function postVoucher(voucherId: string) {
  const result = postAcceptance(voucherId)
  refresh()
  notify(result.ok, result.message)
}

function withdraw(handoverId: string) {
  const result = requestWithdrawal(handoverId)
  refresh()
  notify(result.ok, result.message)
}

function returnGrains(handoverId: string) {
  const result = returnIsolatedGrains(handoverId)
  refresh()
  notify(result.ok, result.message)
}

function submitSupply() {
  const result = createSupplyOrder({
    batchId: supplyForm.batchId,
    grainCount: Number(supplyForm.grainCount),
    outbound: supplyForm.outbound,
  })
  refresh()
  notify(result.ok, result.message)
}

function resetAll() {
  state.value = resetScenario()
  handoverForm.batchId = state.value.batches[0]?.id ?? ''
  handoverForm.bagNo = 'M22-袋1'
  handoverForm.grainCount = 40
  supplyForm.batchId = state.value.batches[0]?.id ?? ''
  supplyForm.grainCount = 60
  supplyForm.outbound = ''
  notify(true, 'M22 场景已重置：现场清点 100 粒，尚无交割与验收。')
}
</script>

<style scoped>
.account-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 12px;
}
.account-label { font-size: 13px; color: var(--muted); font-weight: 600; }
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 16px;
}
.panel h3 { margin: 0 0 12px; font-size: 16px; }
.card-note { font-size: 12px; color: var(--muted); margin: 6px 0 0; }
.card-note.warn { color: #b45309; }
.notice {
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin-bottom: 12px;
  border: 1px solid;
}
.notice-ok { background: #ecfdf3; border-color: #86efac; color: #166534; }
.notice-bad { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
</style>
