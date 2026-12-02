/** 采种交割领域：账号、母树批次、交割单、验收凭据、供苗单与撤回申请。 */

/** 角色账号：原采集人、接班人、验收人各自使用自己的账号。 */
export type Account = {
  id: string
  name: string
  role: '采集人' | '接班人' | '验收人'
}

/** 母树批次：一次现场清点得到的一批种子。 */
export type SeedBatch = {
  id: string
  /** 母树编号，例如 M22。 */
  motherTree: string
  /** 现场清点的总颗粒数。 */
  totalCount: number
  /** 登记该批次的采集人账号。 */
  collector: string
  createdAt: string
  note: string
}

/** 交割单状态。 */
export type HandoverStatus = '已实交' | '撤回申请中' | '已撤回'

/**
 * 母树批次交割单：采集人把一包种子实交接班人，
 * 写清实际颗粒数和现在由谁保管，双方各持一份凭据。
 */
export type HandoverNote = {
  id: string
  batchId: string
  /** 袋号：分袋手机交割时识别是哪一包。 */
  bagNo: string
  /** 本袋实际交割颗粒数。 */
  grainCount: number
  /** 原采集人账号。 */
  collector: string
  /** 接班人账号（现在保管人）。 */
  receiver: string
  /** 办理时在任的验收人账号（仅可查、无权改动数量）。 */
  inspector: string
  status: HandoverStatus
  handedAt: string
}

/** 验收凭据：供苗端凭交割单做实物验收后留下的双方签认凭据。 */
export type AcceptanceVoucher = {
  id: string
  /** 关联的交割单。 */
  handoverId: string
  batchId: string
  /** 持单送验人（接班人）。 */
  presentedBy: string
  /** 登记验收的验收人账号。 */
  inspector: string
  /** 已点收（下发育苗）粒数。 */
  acceptedCount: number
  /** 隔离退回粒数。 */
  isolatedCount: number
  /** 出库去向（发给谁、发到哪）。 */
  outbound: string
  acceptedAt: string
  /** 验收联是否已回写到采种交割台账。 */
  postedToLedger: boolean
  postedAt: string | null
}

/** 撤回申请：原采集人从台账重开旧交割、申请撤回整袋。 */
export type WithdrawalRequest = {
  id: string
  handoverId: string
  applicant: string
  requestedAt: string
  /** 申请撤回的整袋粒数。 */
  requestedCount: number
  /** 申请是否被受理。 */
  approved: boolean
  /** 驳回/受理说明：此刻另办供苗能领几粒、隔离粒由谁保管等。 */
  decision: string
}

/** 供苗单：另办供苗时登记的实收/出库去向。 */
export type SupplyOrder = {
  id: string
  batchId: string
  applicant: string
  grainCount: number
  outbound: string
  createdAt: string
}

/** 采种交割台账的整体状态（整体持久化到 localStorage）。 */
export type HandoverState = {
  currentAccountId: string
  accounts: Account[]
  batches: SeedBatch[]
  handovers: HandoverNote[]
  vouchers: AcceptanceVoucher[]
  withdrawals: WithdrawalRequest[]
  supplies: SupplyOrder[]
  /** 已回写台账的凭据 id，用于重复回传只入账一次。 */
  postedVoucherIds: string[]
  seq: { handover: number; voucher: number; withdrawal: number; supply: number }
}

/** 动作回执：沿用本地服务 ok/message 的约定，附带最新状态。 */
export type HandoverResult<T = HandoverState> = {
  ok: boolean
  message: string
  state: T
}

/** 一张交割单当前的归属（颗粒数落在谁手里、处于什么形态）。 */
export type NoteAttribution = {
  handoverId: string
  batchId: string
  bagNo: string
  total: number
  /** 已点收下发育苗、不再回到采集人份额的粒数。 */
  issued: number
  /** 隔离中、未实际回交前由接班人保管的粒数。 */
  isolated: number
  /** 仍由接班人持单保管、尚未验收的粒数。 */
  withReceiver: number
  custodianOfIsolated: string
  postedToLedger: boolean
  status: HandoverStatus
}
