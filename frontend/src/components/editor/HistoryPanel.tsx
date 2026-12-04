/**
 * 编辑记录 —— 紧凑历史撤销时间线。
 *
 * 两端对齐排版，操作名居左，序号/状态居右。
 */

import { useQuery } from '@tanstack/react-query'
import { Button, Tooltip } from 'antd'
import { RedoOutlined, UndoOutlined } from '@ant-design/icons'

import { getHistory } from '@/api/history'

/**
 * 撤销/重做**不由本组件发起**。
 *
 * 以前这里自带一套 useMutation，和顶栏、快捷键那套互不知情：面板里点一次撤销、
 * 同时按 Ctrl+Z，两条请求一前一后飞出去 = 一次退两步。现在三处都调用父级传下来的
 * 同一份 mutation，`busy` 也来自父级的「文档写入中」判定（工具调用在飞时同样禁用）。
 */
export default function HistoryPanel({
  sessionId,
  canUndo = false,
  canRedo = false,
  busy = false,
  onUndo,
  onRedo,
}: {
  sessionId: string
  canUndo?: boolean
  canRedo?: boolean
  busy?: boolean
  onUndo?: () => void
  onRedo?: () => void
}) {
  const history = useQuery({
    queryKey: ['history', sessionId],
    queryFn: () => getHistory(sessionId),
    retry: false,
  })

  const state = history.data
  const items = state?.items ?? []

  return (
    <div className="select-none text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-ink-600 font-medium">编辑记录</span>
        <div className="flex items-center gap-1">
          <Tooltip title={canUndo ? '撤销 (Ctrl+Z)' : '无撤销项'}>
            <Button
              size="small"
              type="text"
              icon={<UndoOutlined className="text-xs" />}
              disabled={!canUndo || busy}
              loading={busy}
              onClick={() => onUndo?.()}
              className="h-6! w-6! text-ink-500 hover:text-ink-800"
              aria-label="撤销"
            />
          </Tooltip>
          <Tooltip title={canRedo ? '重做 (Ctrl+Y)' : '无重选项'}>
            <Button
              size="small"
              type="text"
              icon={<RedoOutlined className="text-xs" />}
              disabled={!canRedo || busy}
              loading={busy}
              onClick={() => onRedo?.()}
              className="h-6! w-6! text-ink-500 hover:text-ink-800"
              aria-label="重做"
            />
          </Tooltip>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-muted m-0 py-1.5 text-xs">暂无操作记录</p>
      ) : (
        <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
          {items.map((entry) => {
            const current = entry.seq === state?.seq
            const undone = entry.seq > (state?.seq ?? 0)

            return (
              <div
                key={entry.seq}
                className={`flex items-center justify-between py-1 px-1.5 rounded transition-colors ${
                  current
                    ? 'bg-brand-soft/80 text-brand-900 font-medium'
                    : undone
                      ? 'text-muted opacity-60'
                      : 'text-ink-600 hover:bg-canvas'
                }`}
              >
                <span className={`truncate text-xs ${undone ? 'line-through' : ''}`}>
                  {entry.label}
                </span>
                <span className="font-mono text-xs text-muted tabular-nums shrink-0 ml-2">
                  #{entry.seq}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

