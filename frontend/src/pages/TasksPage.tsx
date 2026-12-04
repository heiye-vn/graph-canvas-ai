/**
 * 全部生成任务。
 *
 * 创作页只放最近 5 条（保持首屏紧凑），想找更早的那次生成以前只能靠浏览器后退
 * 或在素材库里翻资产 —— 这里给出按时间倒序的完整任务列表，每条都能取消、删除、
 * 展开看产出、或进入候选页。
 *
 * 只列文生图任务：其他工具（去背景、超分…）挂在编辑会话上，不在这条线上。
 */

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Segmented, Skeleton } from 'antd'
import { Link } from 'react-router-dom'
import { useMemo, useState } from 'react'

import { listRuns } from '@/api/runs'
import RunHistoryItem from '@/components/RunHistoryItem'
import { isTerminalStatus } from '@/domain/events'
import type { RunStatus } from '@/domain/events'

/** 后端 limit 上限 100（routers/runs.py）；再往上得做分页，这里先按上限取 */
const PAGE_LIMIT = 100

type Filter = 'all' | 'active' | 'succeeded' | 'failed'

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '进行中' },
  { value: 'succeeded', label: '已完成' },
  { value: 'failed', label: '未成功' },
]

export default function TasksPage() {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')

  const runs = useQuery({
    queryKey: ['runs', 'text_to_image', 'all'],
    queryFn: () => listRuns({ tool: 'text_to_image', limit: PAGE_LIMIT }),
    // 有任务在跑时轮询，和创作页同一套节奏
    refetchInterval: (query) => {
      const items = query.state.data ?? []
      return items.some((run) => !isTerminalStatus(run.status)) ? 3000 : false
    },
  })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['runs'] })
    void queryClient.invalidateQueries({ queryKey: ['assets-counts'] })
  }

  const visible = useMemo(() => {
    const items = runs.data ?? []
    return items.filter((run) => {
      if (filter === 'all') return true
      if (filter === 'active') return !isTerminalStatus(run.status)
      if (filter === 'succeeded') return run.status === 'succeeded'
      // 「未成功」= 失败 + 已取消：取消是用户自己点的，但确实没产出图
      return run.status === 'failed' || run.status === 'cancelled'
    })
  }, [runs.data, filter])

  const counts = useMemo(() => {
    const items = runs.data ?? []
    const tally: Record<RunStatus | 'all', number> = {
      all: items.length,
      queued: 0,
      running: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
    }
    for (const run of items) tally[run.status] = (tally[run.status] ?? 0) + 1
    return {
      all: tally.all,
      active: tally.queued + tally.running,
      succeeded: tally.succeeded,
      failed: tally.failed + tally.cancelled,
    }
  }, [runs.data])

  return (
    <div className="wb-container-form">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="m-0 text-xl font-bold text-dark">全部任务</h1>
          <p className="m-0 mt-1 text-xs text-ink-500">
            每次文生图都留在这里，可以回到候选页重新挑选或精修。
          </p>
        </div>
        <div className="flex items-center gap-3">
          {runs.data && runs.data.length >= PAGE_LIMIT && (
            <span className="text-xs text-muted">仅显示最近 {PAGE_LIMIT} 条</span>
          )}
          <Link to="/create">
            <Button type="primary" size="small" className="h-8! px-3! text-xs!">
              去创作
            </Button>
          </Link>
        </div>
      </header>

      <div className="mb-4">
        <Segmented<Filter>
          size="small"
          value={filter}
          onChange={(value) => setFilter(value)}
          options={FILTERS.map((item) => ({
            value: item.value,
            label: `${item.label} ${counts[item.value]}`,
          }))}
        />
      </div>

      {runs.isLoading ? (
        <div className="rounded-xl border border-line/80 bg-paper p-6">
          <Skeleton active paragraph={{ rows: 6 }} />
        </div>
      ) : runs.isError ? (
        <Alert
          type="error"
          showIcon
          message="任务列表加载失败"
          description={runs.error.message}
          action={
            <Button size="small" onClick={() => void runs.refetch()}>
              重试
            </Button>
          }
        />
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-paper p-10 text-center text-xs text-muted">
          {filter === 'all'
            ? '还没有生成任务。去创作页输入描述，生成第一组画面。'
            : '这个筛选条件下没有任务。'}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((run) => (
            <RunHistoryItem
              key={run.id}
              run={run}
              onDeleted={invalidate}
              onCancelled={invalidate}
            />
          ))}
        </div>
      )}
    </div>
  )
}
