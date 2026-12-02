import type {
  AcceptanceVoucher,
  Account,
  HandoverNote,
  HandoverResult,
  HandoverState,
  NoteAttribution,
  SeedBatch,
  SupplyOrder,
  WithdrawalRequest,
} from './types'

/**
 * 采种交割领域规则（纯函数、不碰 localStorage）：
 * - 采集人用母树批次交割单把一包种子实交接班人，双方各持凭据；
 * - 供苗端凭交割单做实物验收，点收粒下发育苗、隔离粒退回接班人；
 * - 验收联回写采种交割台账，同一凭据重复回传只入账一次；
 * - 原采集人可查旧交割但无权改动验收数量，撤回不得锁走袋外颗粒；
 * - 已下发育苗的颗粒不再回到采集人可交割份额，隔离粒未实际回交前仍由接班人保管。
 */

export const ACCOUNT_COLLECTOR = 'acc-collector'
export const ACCOUNT_RECEIVER = 'acc-receiver'
export const ACCOUNT_INSPECTOR = 'acc-inspector'

export const M22_BATCH_ID = 'batch-M22'

/** 初始账号：原采集人、接班人、验收人。 */
export function defaultAccounts(): Account[] {
  return [
    { id: ACCOUNT_COLLECTOR, name: '原采集人', role: '采集人' },
    { id: ACCOUNT_RECEIVER, name: '接班人', role: '接班人' },
    { id: ACCOUNT_INSPECTOR, name: '验收人', role: '验收人' },
  ]
}

/** 初始场景：M22 现场清点共 100 粒，由原采集人登记并经手。 */
export function initialState(): HandoverState {
  const accounts = defaultAccounts()
  const m22: SeedBatch = {
    id: M22_BATCH_ID,
    motherTree: 'M22',
    totalCount: 100,
    collector: ACCOUNT_COLLECTOR,
    createdAt: '2026-11-20',
    note: 'M22 现场清点共 100 粒',
  }
  return {
    currentAccountId: ACCOUNT_COLLECTOR,
    accounts,
    batches: [m22],
    handovers: [],
    vouchers: [],
    withdrawals: [],
    supplies: [],
    postedVoucherIds: [],
    seq: { handover: 0, voucher: 0, withdrawal: 0, supply: 0 },
  }
}

function clone(state: HandoverState): HandoverState {
  return JSON.parse(JSON.stringify(state)) as HandoverState
}

function fail(state: HandoverState, message: string): HandoverResult {
  return { ok: false, message, state }
}

function ok(state: HandoverState, message: string): HandoverResult {
  return { ok: true, message, state }
}

export function currentAccount(state: HandoverState): Account {
  const account = state.accounts.find((item) => item.id === state.currentAccountId)
  if (!account) throw new Error('当前登录账号不存在')
  return account
}

export function switchAccount(state: HandoverState, accountId: string): HandoverResult {
  if (!state.accounts.some((item) => item.id === accountId)) {
    return fail(state, '账号不存在，无法切换')
  }
  const next = clone(state)
  next.currentAccountId = accountId
  const account = next.accounts.find((item) => item.id === accountId)!
  return ok(next, `当前操作账号已切换为「${account.name}」`)
}

export function getBatch(state: HandoverState, batchId: string): SeedBatch | undefined {
  return state.batches.find((item) => item.id === batchId)
}

export function getHandover(state: HandoverState, handoverId: string): HandoverNote | undefined {
  return state.handovers.find((item) => item.id === handoverId)
}

export function getVoucher(state: HandoverState, voucherId: string): AcceptanceVoucher | undefined {
  return state.vouchers.find((item) => item.id === voucherId)
}

/**
 * 该批次仍在接班人一侧、没有实际回到采集人手里的颗粒数。
 * - 未撤回的交割单按整袋实交粒数计（持单、点收下发、隔离都不在采集人手里）；
 * - 已撤回（隔离粒已实际回交）的交割单，只剩已点收下发育苗的颗粒永久在外。
 */
export function handedOutCount(state: HandoverState, batchId: string): number {
  return state.handovers
    .filter((item) => item.batchId === batchId)
    .reduce((sum, item) => {
      if (item.status !== '已撤回') {
        return sum + item.grainCount
      }
      const voucher = state.vouchers.find((entry) => entry.handoverId === item.id)
      return sum + (voucher?.acceptedCount ?? 0)
    }, 0)
}

/** 该批次已经通过供苗单实际出库、不再留在采集人手里的颗粒数。 */
export function suppliedOutCount(state: HandoverState, batchId: string): number {
  return state.supplies
    .filter((item) => item.batchId === batchId)
    .reduce((sum, item) => sum + item.grainCount, 0)
}

/**
 * 原采集人此刻可用于另办供苗/继续交割的颗粒数：
 * 现场清点总数 − 仍在接班人一侧（持单、点收下发、隔离）的颗粒 − 已另办供苗出库的颗粒。
 * 已撤回且整袋实际回到采集人手里的交割单不再占用；袋外颗粒始终单独计算、不被撤回锁定。
 */
export function collectorDeliverable(state: HandoverState, batchId: string): number {
  const batch = getBatch(state, batchId)
  if (!batch) return 0
  return (
    batch.totalCount -
    handedOutCount(state, batchId) -
    suppliedOutCount(state, batchId)
  )
}

/**
 * 办理采种移交（分袋手机交割）：
 * 只能由原采集人发起，实交粒数不得超过其仍可支配的颗粒数。
 */
export function createHandover(
  state: HandoverState,
  input: { batchId: string; bagNo: string; grainCount: number },
): HandoverResult {
  const account = currentAccount(state)
  if (account.role !== '采集人') {
    return fail(state, '只有原采集人可以办理采种移交')
  }
  const batch = getBatch(state, input.batchId)
  if (!batch) {
    return fail(state, '母树批次不存在，无法办理交割')
  }
  if (!Number.isInteger(input.grainCount) || input.grainCount <= 0) {
    return fail(state, '交割颗粒数必须是正整数')
  }
  const bagNo = input.bagNo.trim()
  if (!bagNo) {
    return fail(state, '缺少袋号，无法分袋交割')
  }
  const available = collectorDeliverable(state, input.batchId)
  if (input.grainCount > available) {
    return fail(
      state,
      `可交割颗粒不足：M22 现场清点 ${batch.totalCount} 粒，原采集人此刻可支配 ${available} 粒，不能实交 ${input.grainCount} 粒`,
    )
  }
  const next = clone(state)
  next.seq.handover += 1
  const note: HandoverNote = {
    id: `HO-${String(next.seq.handover).padStart(4, '0')}`,
    batchId: input.batchId,
    bagNo,
    grainCount: input.grainCount,
    collector: ACCOUNT_COLLECTOR,
    receiver: ACCOUNT_RECEIVER,
    inspector: ACCOUNT_INSPECTOR,
    status: '已实交',
    handedAt: '2026-11-21',
  }
  next.handovers.push(note)
  return ok(
    next,
    `交割单 ${note.id} 已开立：${batch.motherTree} ${bagNo} 实交 ${input.grainCount} 粒，现由接班人保管，双方各持交割凭据`,
  )
}

/**
 * 供苗端实物验收：
 * - 只有接班人能持单送验，只有验收人能登记实收与出库去向；
 * - 点收粒 + 隔离粒必须等于交割单实交粒数；
 * - 验收先独立完成，是否回写采种台账由补传动作单独控制。
 */
export function recordAcceptance(
  state: HandoverState,
  input: {
    handoverId: string
    acceptedCount: number
    isolatedCount: number
    outbound: string
    presentedBy?: string
  },
): HandoverResult {
  const account = currentAccount(state)
  if (account.role !== '验收人') {
    return fail(state, '供苗端验收权限只给验收人，当前账号无权登记实收')
  }
  const note = getHandover(state, input.handoverId)
  if (!note) {
    return fail(state, '交割单不存在，无法凭单验收')
  }
  if (note.status === '已撤回') {
    return fail(state, '交割单已撤回，不能再办实物验收')
  }
  if (state.vouchers.some((item) => item.handoverId === note.id)) {
    return fail(state, `交割单 ${note.id} 已办过实物验收，验收数量不得重复登记或改动`)
  }
  const presentedBy = input.presentedBy ?? note.receiver
  if (presentedBy !== note.receiver) {
    return fail(state, '只有持单的接班人可以送验，已转交颗粒他人无权持单')
  }
  if (!Number.isInteger(input.acceptedCount) || input.acceptedCount < 0) {
    return fail(state, '点收粒数必须是非负整数')
  }
  if (!Number.isInteger(input.isolatedCount) || input.isolatedCount < 0) {
    return fail(state, '隔离粒数必须是非负整数')
  }
  if (input.acceptedCount + input.isolatedCount !== note.grainCount) {
    return fail(
      state,
      `验收粒数对不平：点收 ${input.acceptedCount} 粒 + 隔离 ${input.isolatedCount} 粒 ≠ 交割实交 ${note.grainCount} 粒`,
    )
  }
  const outbound = input.outbound.trim()
  if (!outbound) {
    return fail(state, '缺少出库去向，验收人必须登记实收和出库去向')
  }
  const next = clone(state)
  next.seq.voucher += 1
  const voucher: AcceptanceVoucher = {
    id: `AV-${String(next.seq.voucher).padStart(4, '0')}`,
    handoverId: note.id,
    batchId: note.batchId,
    presentedBy,
    inspector: ACCOUNT_INSPECTOR,
    acceptedCount: input.acceptedCount,
    isolatedCount: input.isolatedCount,
    outbound,
    acceptedAt: '2026-11-22',
    postedToLedger: false,
    postedAt: null,
  }
  next.vouchers.push(voucher)
  return ok(
    next,
    `验收凭据 ${voucher.id} 已由验收人登记：点收 ${voucher.acceptedCount} 粒发往「${outbound}」，隔离退回 ${voucher.isolatedCount} 粒由接班人保管；采种台账尚未收到此验收联`,
  )
}

/**
 * 补传验收联、回写采种交割台账：
 * 同一张双方签认的实收凭据重复回传只入账一次。
 */
export function postAcceptanceToLedger(state: HandoverState, voucherId: string): HandoverResult {
  const voucher = getVoucher(state, voucherId)
  if (!voucher) {
    return fail(state, '验收凭据不存在，无法回写台账')
  }
  if (state.postedVoucherIds.includes(voucherId) || voucher.postedToLedger) {
    return fail(state, `验收凭据 ${voucherId} 已入账，重复回传不再重复记账（只入账一次）`)
  }
  const next = clone(state)
  const target = next.vouchers.find((item) => item.id === voucherId)!
  target.postedToLedger = true
  target.postedAt = '2026-11-23'
  next.postedVoucherIds.push(voucherId)
  return ok(
    next,
    `验收联 ${voucherId} 已回写采种交割台账：点收 ${voucher.acceptedCount} 粒、隔离 ${voucher.isolatedCount} 粒`,
  )
}

/**
 * 原采集人从台账重开旧交割、申请撤回整袋：
 * - 只有原采集人能申请；
 * - 已点收下发育苗的颗粒不能重新回到采集人可交割份额；
 * - 隔离粒未办实际回交前仍由接班人保管；
 * - 撤回不得锁住、转走或改记袋外颗粒；
 * - 原采集人可查旧交割，但无权改动验收数量。
 */
export function requestWithdrawal(state: HandoverState, handoverId: string): HandoverResult {
  const account = currentAccount(state)
  if (account.role !== '采集人') {
    return fail(state, '只有原采集人可以申请撤回采种移交')
  }
  const note = getHandover(state, handoverId)
  if (!note) {
    return fail(state, '旧交割不存在，无法重开申请撤回')
  }
  if (note.status === '已撤回') {
    return fail(state, `交割单 ${handoverId} 已整袋实际回交并撤回，不能重复申请`)
  }
  const voucher = state.vouchers.find((item) => item.handoverId === handoverId)
  const next = clone(state)
  next.seq.withdrawal += 1
  const batch = getBatch(state, note.batchId)!
  const deliverable = collectorDeliverable(next, note.batchId)
  const issued = voucher?.acceptedCount ?? 0
  const isolated = voucher?.isolatedCount ?? 0

  let request: WithdrawalRequest
  if (!voucher || !voucher.postedToLedger) {
    // 验收联迟到、采种台账尚未收到验收：颗粒实物还在接班人手里，采集人不能单方撤回。
    const target = next.handovers.find((item) => item.id === handoverId)!
    target.status = '撤回申请中'
    request = {
      id: `WD-${String(next.seq.withdrawal).padStart(4, '0')}`,
      handoverId,
      applicant: ACCOUNT_COLLECTOR,
      requestedAt: '2026-11-23',
      requestedCount: note.grainCount,
      approved: false,
      decision:
        `整袋 ${note.grainCount} 粒现由接班人持单保管、采种台账尚未收到验收联，原采集人不能单方撤回；` +
        `此刻另办供苗可领 ${deliverable} 粒（${batch.motherTree} 袋外颗粒，撤回不锁定、不转走、不改记）；` +
        `${voucher ? `供苗端已有点收联（点收 ${voucher.acceptedCount} 粒、隔离 ${voucher.isolatedCount} 粒），隔离粒未实际回交前仍由接班人保管；` : '颗粒未实际回交前仍由接班人保管；'}` +
        `原采集人可查旧交割但无权改动验收数量`,
    }
  } else {
    request = {
      id: `WD-${String(next.seq.withdrawal).padStart(4, '0')}`,
      handoverId,
      applicant: ACCOUNT_COLLECTOR,
      requestedAt: '2026-11-23',
      requestedCount: note.grainCount,
      approved: false,
      decision:
        `整袋 ${note.grainCount} 粒不能整袋撤回：已点收下发育苗 ${issued} 粒不得重新计入原采集人可交割份额；` +
        `隔离 ${isolated} 粒未办实际回交前仍由接班人保管；` +
        `此刻另办供苗可领 ${deliverable} 粒（袋外颗粒）；原采集人可查旧交割但无权改动验收数量`,
    }
  }
  next.withdrawals.push(request)
  return fail(
    next,
    `撤回申请 ${request.id} 已登记但未受理：${request.decision}`,
  )
}

/**
 * 另办供苗：只能由原采集人发起，粒数受当前可交割份额约束。
 */
export function createSupplyOrder(
  state: HandoverState,
  input: { batchId: string; grainCount: number; outbound: string },
): HandoverResult {
  const account = currentAccount(state)
  if (account.role !== '采集人') {
    return fail(state, '只有原采集人可以另办供苗')
  }
  const batch = getBatch(state, input.batchId)
  if (!batch) {
    return fail(state, '母树批次不存在，无法另办供苗')
  }
  if (!Number.isInteger(input.grainCount) || input.grainCount <= 0) {
    return fail(state, '供苗颗粒数必须是正整数')
  }
  const outbound = input.outbound.trim()
  if (!outbound) {
    return fail(state, '缺少出库去向，供苗单必须登记去向')
  }
  const deliverable = collectorDeliverable(state, input.batchId)
  if (input.grainCount > deliverable) {
    const voucher = state.vouchers.find((item) => item.batchId === input.batchId)
    const hint = voucher
      ? `已下发 ${voucher.acceptedCount} 粒不得重新计入、隔离 ${voucher.isolatedCount} 粒未回交仍由接班人保管`
      : '已转交颗粒由接班人持单保管'
    return fail(
      state,
      `供苗 ${input.grainCount} 粒超出原采集人可交割份额 ${deliverable} 粒：${hint}；袋外颗粒不受撤回影响，但也只有 ${deliverable} 粒可领`,
    )
  }
  const next = clone(state)
  next.seq.supply += 1
  const order: SupplyOrder = {
    id: `SO-${String(next.seq.supply).padStart(4, '0')}`,
    batchId: input.batchId,
    applicant: ACCOUNT_COLLECTOR,
    grainCount: input.grainCount,
    outbound,
    createdAt: '2026-11-23',
  }
  next.supplies.push(order)
  // 供苗出库由 suppliedOutCount 单独记账，现场清点总数 100 粒这一事实不改记。
  return ok(
    next,
    `供苗单 ${order.id} 已办理：${batch.motherTree} 出库 ${input.grainCount} 粒发往「${outbound}」，剩余可交割 ${collectorDeliverable(next, input.batchId)} 粒`,
  )
}

/**
 * 隔离粒实际回交：接班人把隔离颗粒实物交还原采集人后，
 * 相应颗粒才回到采集人可交割份额（场景中 4 粒尚未回交，故默认不发生）。
 */
export function returnIsolatedGrains(state: HandoverState, handoverId: string): HandoverResult {
  const account = currentAccount(state)
  if (account.role !== '接班人') {
    return fail(state, '只有接班人可以办理隔离粒实际回交')
  }
  const note = getHandover(state, handoverId)
  if (!note) {
    return fail(state, '交割单不存在，无法回交')
  }
  const voucher = state.vouchers.find((item) => item.handoverId === handoverId)
  if (!voucher || voucher.isolatedCount <= 0) {
    return fail(state, '该交割单没有隔离颗粒需要回交')
  }
  const next = clone(state)
  const targetNote = next.handovers.find((item) => item.id === handoverId)!
  targetNote.status = '已撤回'
  const targetVoucher = next.vouchers.find((item) => item.handoverId === handoverId)!
  const returned = targetVoucher.isolatedCount
  targetVoucher.isolatedCount = 0
  return ok(
    next,
    `隔离的 ${returned} 粒已由接班人实际回交原采集人，交割单 ${handoverId} 标记为已撤回，该部分颗粒恢复为采集人可交割份额`,
  )
}

/** 一张交割单当前的颗粒归属：36 下发 / 4 隔离 / 其余持单。 */
export function noteAttribution(state: HandoverState, handoverId: string): NoteAttribution | null {
  const note = getHandover(state, handoverId)
  if (!note) return null
  const voucher = state.vouchers.find((item) => item.handoverId === handoverId)
  const issued = voucher?.acceptedCount ?? 0
  const isolated = voucher?.isolatedCount ?? 0
  const withReceiver =
    note.status === '已撤回' ? 0 : note.grainCount - issued - isolated
  return {
    handoverId: note.id,
    batchId: note.batchId,
    bagNo: note.bagNo,
    total: note.grainCount,
    issued,
    isolated,
    withReceiver,
    custodianOfIsolated: ACCOUNT_RECEIVER,
    postedToLedger: voucher?.postedToLedger ?? false,
    status: note.status,
  }
}

/** 共享交割单可查的双方凭据：采集联（交割单）与点收联（验收凭据）。 */
export function credentialsForHandover(
  state: HandoverState,
  handoverId: string,
): { handover: HandoverNote | undefined; voucher: AcceptanceVoucher | undefined } {
  return {
    handover: getHandover(state, handoverId),
    voucher: state.vouchers.find((item) => item.handoverId === handoverId),
  }
}

/** 采种交割台账视图：只统计已回写的验收联。 */
export function ledgerView(state: HandoverState) {
  return state.handovers.map((note) => {
    const voucher = state.vouchers.find((item) => item.handoverId === note.id)
    return {
      handoverId: note.id,
      batchId: note.batchId,
      bagNo: note.bagNo,
      handedCount: note.grainCount,
      status: note.status,
      posted: voucher?.postedToLedger ?? false,
      acceptedCount: voucher?.postedToLedger ? voucher.acceptedCount : 0,
      isolatedCount: voucher?.postedToLedger ? voucher.isolatedCount : 0,
    }
  })
}
