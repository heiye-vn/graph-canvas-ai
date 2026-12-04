/**
 * 任务进度展示。创作页与候选页共用一份，避免「两处的进度条长得不一样」。
 *
 * 两个不变量：
 *   1. 宽度一律 clamp 到 0~100 —— 后端保证不了，但进度条溢出容器很难看
 *   2. 状态未知时显示「准备中」而不是空白 —— 空白会让用户以为卡死了
 */

import { Progress } from 'antd'

import { STATUS_LABEL } from '@/domain/events'
import type { RunStatus } from '@/domain/events'

export function RunProgress({
  status,
  progress,
  stage,
}: {
  status: RunStatus | null
  progress: number
  stage?: string | null
}) {
  const percent = Math.min(100, Math.max(0, Math.round(progress)))
  // antd 的语义化状态：失败变红、成功变绿、进行中有动效
  const progressStatus =
    status === 'failed' ? 'exception' : status === 'succeeded' ? 'success' : 'active'

  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <StatusBadge status={status} />
        <span className="text-muted font-mono text-xs">{percent}%</span>
      </div>
      <Progress
        className="mt-2"
        percent={percent}
        status={progressStatus}
        showInfo={false}
        size="small"
      />
      {stage && <p className="text-muted mt-1.5 text-xs">{stage}</p>}
    </div>
  )
}

export function StatusBadge({ status }: { status: RunStatus | null }) {
  const failed = status === 'failed'
  return (
    <span
      className={`text-sm ${failed ? 'text-danger-600' : status === 'cancelled' ? 'text-muted' : 'text-ink'}`}
    >
      {status ? STATUS_LABEL[status] : '准备中'}
    </span>
  )
}
