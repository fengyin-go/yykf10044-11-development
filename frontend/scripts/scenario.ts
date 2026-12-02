/**
 * M22 采种交割端到端场景验证（纯领域层，不依赖浏览器）。
 * 运行：node --import 注册 esbuild 后直接执行本脚本，见 package.json 的 scenario 脚本。
 */
import assert from 'node:assert/strict'

import {
  ACCOUNT_COLLECTOR,
  ACCOUNT_INSPECTOR,
  ACCOUNT_RECEIVER,
  M22_BATCH_ID,
  collectorDeliverable,
  createHandover,
  createSupplyOrder,
  credentialsForHandover,
  initialState,
  ledgerView,
  noteAttribution,
  postAcceptanceToLedger,
  recordAcceptance,
  requestWithdrawal,
  returnIsolatedGrains,
  switchAccount,
} from '../src/domain/seed-handover/logic'

let state = initialState()
const step = (title: string) => console.log(`\n— ${title}`)
const check = (label: string, condition: boolean, extra = '') => {
  assert.ok(condition, `${label} 断言失败 ${extra}`)
  console.log(`  ✓ ${label}${extra ? `（${extra}）` : ''}`)
}

// 0. 初始场景
step('初始：M22 现场清点 100 粒，原采集人在岗')
check('M22 总数 100', state.batches[0].totalCount === 100)
check('初始可交割 100 粒', collectorDeliverable(state, M22_BATCH_ID) === 100)

// 1. 采集人把一袋 40 粒实交接班人
step('① 原采集人办理 M22-袋1 实交 40 粒')
let r = createHandover(state, { batchId: M22_BATCH_ID, bagNo: 'M22-袋1', grainCount: 40 })
check('交割成功', r.ok, r.message)
state = r.state
const handoverId = state.handovers[0].id
check('交割单号生成', handoverId === 'HO-0001')
check('交割单状态已实交', state.handovers[0].status === '已实交')
check('采集人联与接班人联齐全', state.handovers[0].collector === ACCOUNT_COLLECTOR && state.handovers[0].receiver === ACCOUNT_RECEIVER)
check('交割后可交割剩 60 粒（袋外）', collectorDeliverable(state, M22_BATCH_ID) === 60)

// 权限：接班人/验收人不能办交割
r = switchAccount(state, ACCOUNT_RECEIVER)
state = r.state
r = createHandover(state, { batchId: M22_BATCH_ID, bagNo: 'X', grainCount: 1 })
check('接班人不能办采种移交', !r.ok)
r = switchAccount(state, ACCOUNT_COLLECTOR)
state = r.state
// 超量交割被拒
r = createHandover(state, { batchId: M22_BATCH_ID, bagNo: 'M22-袋2', grainCount: 61 })
check('实交 61 粒超可支配被拒', !r.ok, r.message)

// 2. 验收人在独立终端凭接班人交割单点收 36、隔离 4，台账未收到
step('② 验收人凭单验收：点收 36 下发，隔离 4 退接班人，台账未收到')
r = switchAccount(state, ACCOUNT_INSPECTOR)
state = r.state
// 权限：已转交的 40 粒只有接班人可持单送验
r = recordAcceptance(state, {
  handoverId,
  acceptedCount: 40,
  isolatedCount: 0,
  outbound: '冒名送验',
  presentedBy: ACCOUNT_COLLECTOR,
})
check('原采集人不能持单送验', !r.ok, r.message)
r = recordAcceptance(state, { handoverId, acceptedCount: 36, isolatedCount: 4, outbound: '育苗工-3号棚' })
check('验收成功', r.ok, r.message)
state = r.state
const voucherId = state.vouchers[0].id
check('验收凭据未回写台账', state.vouchers[0].postedToLedger === false)
check('点收 36、隔离 4', state.vouchers[0].acceptedCount === 36 && state.vouchers[0].isolatedCount === 4)
check('持单送验人是接班人', state.vouchers[0].presentedBy === ACCOUNT_RECEIVER)
// 共享交割单：三个账号都可查双方凭据
for (const accountId of [ACCOUNT_COLLECTOR, ACCOUNT_RECEIVER, ACCOUNT_INSPECTOR]) {
  const view = switchAccount(state, accountId).state
  const creds = credentialsForHandover(view, handoverId)
  check(`账号 ${accountId} 可查共享交割单的双方凭据`, !!creds.handover && !!creds.voucher)
}
r = switchAccount(state, ACCOUNT_INSPECTOR)
state = r.state

// 权限：采集人不能登记验收
r = switchAccount(state, ACCOUNT_COLLECTOR)
state = r.state
r = recordAcceptance(state, { handoverId, acceptedCount: 1, isolatedCount: 39, outbound: 'x' })
check('原采集人无验收权限', !r.ok)
// 验收数量对不平被拒
r = switchAccount(state, ACCOUNT_INSPECTOR)
state = r.state
r = recordAcceptance(state, { handoverId: 'HO-9999', acceptedCount: 1, isolatedCount: 1, outbound: 'x' })
check('不存在的交割单不能验收', !r.ok)

// 台账尚未收到验收：台账行点收/隔离都是 0
const ledgerBeforePost = ledgerView(state)[0]
check('台账未收到时点收入账 0', ledgerBeforePost.acceptedCount === 0)
check('台账未收到时隔离入账 0', ledgerBeforePost.isolatedCount === 0)
check('台账标记未收到', ledgerBeforePost.posted === false)

// 3. 验收联迟到：原采集人从台账重开旧交割，申请撤回整袋 40
step('③ 验收联迟到：原采集人申请撤回整袋 40 粒')
r = switchAccount(state, ACCOUNT_COLLECTOR)
state = r.state
const deliverableAtWithdraw = collectorDeliverable(state, M22_BATCH_ID)
check('撤回申请前可交割仍是 60', deliverableAtWithdraw === 60)
r = requestWithdrawal(state, handoverId)
check('整袋撤回不被受理', !r.ok, r.message)
state = r.state
check('撤回申请已留痕', state.withdrawals.length === 1 && state.withdrawals[0].approved === false)
check('说明里指明另办供苗可领 60 粒', r.message.includes('可领 60 粒'))
check('说明里指明隔离 4 粒由接班人保管', r.message.includes('接班人保管'))
check('交割单转为撤回申请中但未撤回', state.handovers[0].status === '撤回申请中')
check('撤回不改变可交割份额（仍 60）', collectorDeliverable(state, M22_BATCH_ID) === 60)
check('袋外 60 粒未被锁定/转走/改记', state.batches[0].totalCount === 100 && collectorDeliverable(state, M22_BATCH_ID) === 60)

// 4. 原采集人另办供苗：先试 61 粒（应失败），再试 60 粒（应成功）
step('④ 原采集人另办供苗：61 粒被拒，60 粒成功')
r = createSupplyOrder(state, { batchId: M22_BATCH_ID, grainCount: 61, outbound: '另办供苗-东区苗床' })
check('61 粒供苗超出份额被拒', !r.ok, r.message)
check('被拒不产生供苗单', state.supplies.length === 0)
r = createSupplyOrder(state, { batchId: M22_BATCH_ID, grainCount: 60, outbound: '另办供苗-东区苗床' })
check('60 粒供苗成功', r.ok, r.message)
state = r.state
check('生成一张 60 粒供苗单', state.supplies.length === 1 && state.supplies[0].grainCount === 60)
check('供苗后可交割为 0', collectorDeliverable(state, M22_BATCH_ID) === 0)
// 再发任何一单都不行
r = createSupplyOrder(state, { batchId: M22_BATCH_ID, grainCount: 1, outbound: 'x' })
check('份额用尽后再发 1 粒也被拒', !r.ok)

// 5. 补传原验收联两遍：第一遍入账，第二遍幂等拒绝
step('⑤ 补传验收联两遍：只入账一次')
r = postAcceptanceToLedger(state, voucherId)
check('第一遍回写成功', r.ok, r.message)
state = r.state
check('凭据标记已回写', state.vouchers[0].postedToLedger === true)
check('台账已记账点收 36', ledgerView(state)[0].acceptedCount === 36)
check('台账已记账隔离 4', ledgerView(state)[0].isolatedCount === 4)
r = postAcceptanceToLedger(state, voucherId)
check('第二遍重复回传被拒（只入账一次）', !r.ok, r.message)
check('台账仍只有一条入账', state.postedVoucherIds.length === 1)

// 6. 最终逐项核对
step('⑥ 终态逐项核对')
const attr = noteAttribution(state, handoverId)!
check('交割单 40 粒拆为 36 下发 + 4 隔离 + 0 持单', attr.issued === 36 && attr.isolated === 4 && attr.withReceiver === 0)
check('36 粒已下发育苗', state.vouchers[0].acceptedCount === 36 && state.vouchers[0].outbound === '育苗工-3号棚')
check('4 粒仍隔离在接班人', attr.isolated === 4 && attr.custodianOfIsolated === ACCOUNT_RECEIVER)
check('袋外 60 粒只计入实际另办的一单', state.supplies.length === 1 && state.supplies[0].grainCount === 60)
check('36 粒不回到采集人可交割份额', collectorDeliverable(state, M22_BATCH_ID) === 0)
check('原采集人仍可查旧交割', state.handovers.some((h) => h.id === handoverId))

// 验收迟到场景下再撤回一次：已回写，说明按 36/4 拆分
r = requestWithdrawal(state, handoverId)
check('回写后再撤回仍不受理', !r.ok)
check('回写后撤回说明 36 不得重新计入', r.message.includes('36 粒不得重新计入'))
check('回写后撤回说明 4 粒仍接班人保管', r.message.includes('仍由接班人保管'))
state = r.state

// 权限：接班人不能撤回；验收人不能改验收数量（重复登记被拒）
r = switchAccount(state, ACCOUNT_RECEIVER)
state = r.state
r = requestWithdrawal(state, handoverId)
check('接班人不能申请撤回', !r.ok)
r = switchAccount(state, ACCOUNT_INSPECTOR)
state = r.state
r = recordAcceptance(state, { handoverId, acceptedCount: 40, isolatedCount: 0, outbound: '篡改' })
check('验收人不能重复/改动验收数量', !r.ok)

// 7. 隔离粒未实际回交前：接班人不操作，4 粒不回采集人；实际回交后才恢复
step('⑦ 隔离 4 粒实际回交规则')
check('回交前交割单非已撤回', state.handovers[0].status !== '已撤回')
r = switchAccount(state, ACCOUNT_RECEIVER)
state = r.state
r = returnIsolatedGrains(state, handoverId)
check('接班人办理实际回交成功', r.ok, r.message)
state = r.state
check('回交后交割单已撤回', state.handovers[0].status === '已撤回')
check('回交后隔离粒清零', noteAttribution(state, handoverId)!.isolated === 0)
check('4 粒恢复为采集人可交割', collectorDeliverable(state, M22_BATCH_ID) === 4)

// 重置后的初始不变量
const fresh = initialState()
check('重置后回到 M22 100 粒、无交割', fresh.handovers.length === 0 && collectorDeliverable(fresh, M22_BATCH_ID) === 100)

console.log('\n全部场景断言通过 ✅')
