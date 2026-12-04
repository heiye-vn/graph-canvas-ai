/**
 * 把一条 SSE 流折叠成组件可直接渲染的状态。
 *
 * 折叠规则只有一条值得强调：**结果按 asset_id 去重**。
 * 断线重连时后端会先补一帧快照，里面带着已产出的 asset_ids，
 * 不去重就会把同一张图渲染两遍。
 *
 * 另一条是**断流不等于任务结束**：熔断、401/404、后端 600s 主动断开后重连失败，
 * 只会让「推送」消失，worker 那边可能还在跑、甚至已经成功。所以 onClosed 之后
 * 用 REST 兜一次真实状态（`getRun`），消费方才能区分「真失败」和「只是断线」。
 */

import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { getRun, listRunAssets } from '@/api/runs'
import type { RunOut } from '@/api/runs'
import { isTerminalStatus, subscribeRun } from '@/domain/events'
import type { RunStatus, StreamEvent } from '@/domain/events'

export interface Candidate {
  assetId: string
  url: string
}

export interface RunStreamState {
  status: RunStatus | null
  progress: number
  stage: string | null
  candidates: Candidate[]
  error: string | null
  /** 连接已断开（正常结束或异常关闭） */
  closed: boolean
  /** 快照带回来的产物 id —— 重连或重新打开时，实时 result 帧已经错过了 */
  restored: string[]
}

export interface RunStream extends RunStreamState {
  /** 重新订阅事件流 —— 异常断流后界面上「重试 / 重新连接」按钮的落点 */
  reconnect: () => void
}

const INITIAL: RunStreamState = {
  status: null,
  progress: 0,
  stage: null,
  candidates: [],
  error: null,
  closed: false,
  restored: [],
}

export function useRunStream(runId: string | null): RunStream {
  const [state, setState] = useState<RunStreamState>(INITIAL)
  const [epoch, setEpoch] = useState(0)
  const queryClient = useQueryClient()
  const reconnect = useCallback(() => setEpoch((n) => n + 1), [])

  useEffect(() => {
    if (!runId) return
    setState(INITIAL)
    let cancelled = false

    const close = subscribeRun(runId, {
      onEvent: (event) => setState((prev) => reduceRunStream(prev, event)),
      onClosed: (reason) => {
        setState((prev) => ({ ...prev, closed: true, error: prev.error ?? reason }))
        // 兜底失败就保持原样：消费方据 isStreamInterrupted 显示「连接中断 + 重试」，
        // 而不是把「没拿到状态」当成「任务还在跑」或「任务失败了」。
        void getRun(runId)
          .then((run) => {
            if (cancelled) return
            setState((prev) => foldRestRun(prev, run))
          })
          .catch(() => undefined)
      },
    })

    return () => {
      cancelled = true
      close()
    }
  }, [runId, epoch])

  /**
   * 快照只给 asset_id（不含预签名 URL）。重连、切任务、重开页面时实时 result
   * 帧已经错过，这里按 id 把 URL 找回来 —— 否则候选图条会空着，用户以为图没了。
   * 命中 `['run-assets', runId]` 缓存时不会产生额外请求。
   */
  const restoredKey = state.restored.join(',')
  useEffect(() => {
    if (!runId || !restoredKey) return
    let cancelled = false
    void queryClient
      .fetchQuery({
        queryKey: ['run-assets', runId],
        queryFn: () => listRunAssets(runId),
        staleTime: 30_000,
      })
      .then((assets) => {
        if (cancelled) return
        setState((prev) => {
          const have = new Set(prev.candidates.map((item) => item.assetId))
          const add = assets
            .filter((asset) => prev.restored.includes(asset.id) && !have.has(asset.id))
            .map((asset) => ({ assetId: asset.id, url: asset.url }))
          return add.length
            ? { ...prev, candidates: [...prev.candidates, ...add] }
            : prev
        })
      })
      // 补图失败不影响主流程：后续实时 result 帧仍会补上
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [runId, restoredKey, queryClient])

  return { ...state, reconnect }
}

/**
 * 流已断开、但任务还没到终态 —— 熔断、401/404，或 REST 兜底也没拿到状态。
 *
 * 这是**唯一**需要界面给出「连接中断 + 重试」的状态：正常关闭一定带着终态帧
 * （done/error），断流后 REST 兜底拿到终态也会落到这里之外。
 */
export function isStreamInterrupted(state: RunStreamState): boolean {
  return state.closed && (state.status === null || !isTerminalStatus(state.status))
}

/** 折叠单帧事件 —— 纯函数，测试直接断言它，不用起 DOM 或 EventSource。 */
export function reduceRunStream(
  prev: RunStreamState,
  event: StreamEvent,
): RunStreamState {
  switch (event.type) {
    case 'snapshot':
      return {
        ...prev,
        status: event.status,
        progress: event.progress,
        stage: event.stage,
        error: event.error,
        // 快照是重连/重开后唯一能拿到「已经产出了哪些图」的地方
        restored: event.result?.asset_ids?.length
          ? Array.from(new Set([...prev.restored, ...event.result.asset_ids]))
          : prev.restored,
      }

    case 'progress':
      return {
        ...prev,
        status: prev.status === 'queued' ? 'running' : prev.status,
        progress: event.progress,
        stage: event.stage,
      }

    case 'result': {
      if (!event.asset_id || !event.url) return prev
      if (prev.candidates.some((c) => c.assetId === event.asset_id)) return prev
      return {
        ...prev,
        candidates: [
          ...prev.candidates,
          { assetId: event.asset_id as string, url: event.url as string },
        ],
      }
    }

    case 'error':
      // 后端的 fail() 一定已把任务落成 failed，error 帧就是终态；
      // 不同步 status 的话进度卡片会一直停在「生成中」（done 帧也可能已被关掉）。
      return { ...prev, status: 'failed', error: event.message, closed: true }

    case 'done':
      return { ...prev, status: event.status, progress: 100, closed: true }

    case 'ping':
    case 'cot':
    case 'step':
    case 'plan':
      // 任务流不发这几类；对话轮（cot/step/plan）由 useCotStream 消费
      return prev
  }
}

/** 断流后把 REST 查回来的真实状态并进流状态 —— 纯函数，测试直接断言。 */
export function foldRestRun(prev: RunStreamState, run: RunOut): RunStreamState {
  // 终态帧（done/error）比 REST 更即时，已经拿到就别覆盖
  if (prev.status !== null && isTerminalStatus(prev.status)) return prev
  const ids = run.result?.asset_ids ?? []
  return {
    ...prev,
    status: run.status,
    progress: run.progress,
    stage: run.stage,
    // REST 说任务真失败了，就显示任务的失败原因，而不是「事件流连接不稳定」
    error: run.error?.message ?? prev.error,
    // 断流期间产出的图：走 restored → 补 URL 的那条 effect
    restored: ids.length
      ? Array.from(new Set([...prev.restored, ...ids]))
      : prev.restored,
  }
}
