import { loadHandoverState, resetHandoverState, saveHandoverState } from '@/data/handover-store'
import {
  createHandover as domainCreateHandover,
  createSupplyOrder as domainCreateSupplyOrder,
  ledgerView,
  noteAttribution,
  postAcceptanceToLedger as domainPostAcceptance,
  recordAcceptance as domainRecordAcceptance,
  requestWithdrawal as domainRequestWithdrawal,
  returnIsolatedGrains as domainReturnIsolated,
  switchAccount as domainSwitchAccount,
} from '@/domain/seed-handover/logic'
import type {
  AcceptanceVoucher,
  HandoverNote,
  HandoverResult,
  HandoverState,
  NoteAttribution,
  SeedBatch,
  SupplyOrder,
  WithdrawalRequest,
} from '@/domain/seed-handover/types'

/** 采种交割本地服务：领域规则在 domain/seed-handover，落盘统一经过这里。 */

export function getState(): HandoverState {
  return loadHandoverState()
}

function apply(result: HandoverResult): HandoverResult {
  // 无论受理还是驳回（如撤回未受理、超份额供苗），留下的申请/状态都要落盘。
  saveHandoverState(result.state)
  return { ...result, state: loadHandoverState() }
}

export function switchAccount(accountId: string): HandoverResult {
  return apply(domainSwitchAccount(loadHandoverState(), accountId))
}

export function createHandover(input: {
  batchId: string
  bagNo: string
  grainCount: number
}): HandoverResult {
  return apply(domainCreateHandover(loadHandoverState(), input))
}

export function recordAcceptance(input: {
  handoverId: string
  acceptedCount: number
  isolatedCount: number
  outbound: string
}): HandoverResult {
  return apply(domainRecordAcceptance(loadHandoverState(), input))
}

export function postAcceptance(voucherId: string): HandoverResult {
  return apply(domainPostAcceptance(loadHandoverState(), voucherId))
}

export function requestWithdrawal(handoverId: string): HandoverResult {
  return apply(domainRequestWithdrawal(loadHandoverState(), handoverId))
}

export function createSupplyOrder(input: {
  batchId: string
  grainCount: number
  outbound: string
}): HandoverResult {
  return apply(domainCreateSupplyOrder(loadHandoverState(), input))
}

export function returnIsolatedGrains(handoverId: string): HandoverResult {
  return apply(domainReturnIsolated(loadHandoverState(), handoverId))
}

export function resetScenario(): HandoverState {
  return resetHandoverState()
}

// —— 查询辅助 ——

export function listBatches(): SeedBatch[] {
  return getState().batches
}

export function listHandovers(): HandoverNote[] {
  return getState().handovers
}

export function listVouchers(): AcceptanceVoucher[] {
  return getState().vouchers
}

export function listWithdrawals(): WithdrawalRequest[] {
  return getState().withdrawals
}

export function listSupplies(): SupplyOrder[] {
  return getState().supplies
}

export function getAttribution(handoverId: string): NoteAttribution | null {
  return noteAttribution(getState(), handoverId)
}

export function getLedger() {
  return ledgerView(getState())
}
