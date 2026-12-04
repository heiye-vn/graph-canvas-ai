/**
 * 候选图页 —— 独立路由 `/candidates/:runId`。
 *
 * 为什么必须独立成一页而不是内嵌在创作页里：
 *   run id 在 URL 上 = 可刷新、可分享、可后退。内嵌方案里 run id 只活在内存，
 *   刷新一下这次生成的图就找不回来了。
 *
 * 首屏的状态来自 REST（`GET /runs/{id}` + `GET /runs/{id}/assets`），
 * SSE 只负责**还在跑的任务**的实时增量 —— 现场恢复一律走 REST，
 * 事件流从来不作为唯一数据源。
 */

import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, Popconfirm, Result, Spin } from 'antd'

import { getRun, listRunAssets } from '@/api/runs'
import type { RunOut } from '@/api/runs'
import AssetCard from '@/components/AssetCard'

import { RunProgress } from '@/components/RunProgress'
import { useCreateSessionAndEdit } from '@/hooks/useCreateSession'
import { CANCELLING_LABEL, CANCEL_LABEL, useCancelRun } from '@/hooks/useCancelRun'
import { isStreamInterrupted, useRunStream } from '@/hooks/useRunStream'
import { useTaskStore } from '@/stores/taskStore'
import { isTerminalStatus } from '@/domain/events'
import type { RunStatus } from '@/domain/events'

export default function CandidatesPage() {
  const { runId = '' } = useParams()
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const openEditor = useCreateSessionAndEdit()

  const run = useQuery({
    queryKey: ['run', runId],
    queryFn: () => getRun(runId),
    enabled: Boolean(runId),
    retry: false,
    // 事件流断掉后（SSE 熔断 / 401 / 后端 600s 断开重连失败）没有推送了，
    // 任务却可能还在跑：靠 4 秒轮询把进度和终态补回来，别让卡片冻结在最后一个进度值。
    refetchInterval: (query) => {
      const s = query.state.data?.status
      return s && !isTerminalStatus(s) ? 4000 : false
    },
  })

  const status: RunStatus | null = run.data?.status ?? null
  const stillRunning = status !== null && !isTerminalStatus(status)

  const assets = useQuery({
    queryKey: ['run-assets', runId],
    queryFn: () => listRunAssets(runId),
    enabled: Boolean(runId),
    retry: false,
    // 流断期间图片可能在继续产出，同样需要轮询兜底（条件跟 run 的状态走：
    // assets 查询自己拿不到任务状态）
    refetchInterval: () => (stillRunning ? 4000 : false),
  })

  // 只有还在跑的任务才订阅；已结束的任务开 SSE 会白等一整个心跳周期
  const stream = useRunStream(stillRunning ? runId : null)
  const interrupted = stillRunning && isStreamInterrupted(stream)

  // 取消入口：生成最长近 190s，没有取消按钮用户只能干等或刷新
  const cancel = useCancelRun({
    onCancelled: () => {
      // 取消的正是浮窗在跟的那个任务时，浮窗也要收掉
      const store = useTaskStore.getState()
      if (store.activeTask?.runId === runId) store.clearActiveTask()
      message.info('已取消本次生成')
    },
    onError: (error) => message.error(error.message || '取消失败，请稍后重试'),
  })

  useEffect(() => {
    if (!stream.closed) return
    queryClient.invalidateQueries({ queryKey: ['run', runId] })
    queryClient.invalidateQueries({ queryKey: ['run-assets', runId] })
    // 刻意**不** invalidate ['assets']：候选页自己用 run-assets 展示产出，
    // 素材库是另一份分页列表。这里顺手失效它，用户每完成一次生成，素材库
    // 就被全量重拉一遍（哪怕没打开）—— 那是素材库自己的事，等它挂载时
    // 再拉（staleTime 之内不会重复请求）。
    void queryClient.invalidateQueries({ queryKey: ['assets-counts'] })
  }, [stream.closed, queryClient, runId])

  if (run.isLoading) {
    return (
      <div className="flex justify-center py-28">
        <Spin size="large" />
      </div>
    )
  }

  if (run.isError) {
    return (
      <Result
        status="404"
        title="找不到这个任务"
        subTitle="它可能已被清理，或者不属于当前账号。"
        extra={
          <Link to="/create">
            <Button type="primary">回到创作页</Button>
          </Link>
        }
      />
    )
  }

  const data = run.data as RunOut
  const prompt = String(data.params?.prompt ?? '')
  // 终态一律以 REST 为准。
  //
  // 取消返回后 run.data 已经是 cancelled，但流那边可能还停在最后一帧 running
  // —— useRunStream 在 runId 变 null 后**不会**清空状态（故意留着，候选图的
  // 预签名 URL 还在里面）。要是直接信 stream.status，进度卡会一直显示
  // 「生成中 47%」并摆一个点了必然 409 的取消按钮，看着像界面卡死。
  const settled = isTerminalStatus(data.status)
  const shownStatus = settled ? data.status : stream.status
  const shownProgress = settled ? data.progress : stream.status ? stream.progress : data.progress
  const finished = assets.data ?? []
  const live = stream.candidates.filter(
    (candidate) => !finished.some((item) => item.id === candidate.assetId),
  )
  const total = finished.length + live.length

  return (
    <div className="wb-container-form">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-line">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-dark m-0">生成结果候选</h1>
            <span className="rounded-full bg-brand-soft text-brand px-2 py-0.5 text-xs font-semibold font-mono">
              {total} 张产出
            </span>
          </div>
          {prompt && (
            <p className="text-xs text-ink-500 m-0 mt-1 max-w-xl truncate">
              提示词：<span className="text-ink-800 font-medium">"{prompt}"</span>
            </p>
          )}
        </div>

        {isTerminalStatus(data.status) && (
          <div className="flex items-center gap-2">
            <Button
              type="primary"
              loading={openEditor.isPending}
              disabled={total === 0}
              onClick={() =>
                openEditor.mutate({
                  asset_ids: [
                    ...finished.map((asset) => asset.id),
                    ...live.map((candidate) => candidate.assetId),
                  ],
                  title: prompt ? `${prompt.slice(0, 20)}…` : undefined,
                })
              }
              className="h-8! px-4! text-xs! font-semibold rounded-lg shadow-sm"
            >
              在画布中编辑
            </Button>
            <Link to="/create">
              <Button className="h-8! text-xs! rounded-lg">再生成一组</Button>
            </Link>
          </div>
        )}
      </div>

      {/* 实时生成进度卡片 */}
      {(!settled || stream.status) && (
        <section className="mt-6 rounded-xl border border-brand-200 bg-brand-soft/30 p-5 shadow-2xs">
          <RunProgress
            status={shownStatus ?? data.status}
            progress={shownProgress}
            stage={settled ? data.stage : (stream.stage ?? data.stage)}
          />
          {/* 取消：只在任务真的还能取消时出现。终态下摆一个点不动的按钮
              只会让人以为界面卡了。 */}
          {!settled && (
            <div className="mt-3 flex justify-end">
              <Popconfirm
                title="取消这次生成？"
                description="已产出的图片会保留在候选里，未完成的不会继续生成。"
                okText="取消生成"
                cancelText="继续生成"
                okButtonProps={{ danger: true }}
                onConfirm={() => cancel.mutate(runId)}
              >
                <Button size="small" danger loading={cancel.isPending}>
                  {cancel.isPending ? CANCELLING_LABEL : CANCEL_LABEL}
                </Button>
              </Popconfirm>
            </div>
          )}
        </section>
      )}

      {/* 断流但任务还没结束：轮询在兜底，同时给一个「重新连接」——
          否则 Alert 关掉之后页面看着像卡死，用户只会刷新。 */}
      {interrupted && (
        <Alert
          className="mt-4 rounded-lg"
          type="warning"
          showIcon
          message="实时推送已中断"
          description="任务可能仍在生成，下面的进度每 4 秒自动同步一次；也可以重新连接事件流。"
          action={
            <Button size="small" onClick={stream.reconnect}>
              重新连接
            </Button>
          }
        />
      )}
      {/* 流正常结束 / 任务真失败时的错误文案（此时不是「中断」，别和上面的提示叠在一起） */}
      {stream.error && !interrupted && (
        <Alert className="mt-4 rounded-lg" type="error" showIcon message={stream.error} closable />
      )}
      {data.error?.message && (
        <Alert className="mt-4 rounded-lg" type="error" showIcon message={data.error.message} />
      )}

      {/* 候选卡片网格 */}
      <section className="mt-8">
        {total === 0 ? (
          assets.isError ? (
            // 素材列表取不到 ≠ 任务没产出图；把它误报成「未产出」会让用户以为生成白跑了
            <Alert
              type="error"
              showIcon
              message="候选图加载失败"
              description={assets.error?.message}
              action={
                <Button size="small" onClick={() => void assets.refetch()}>
                  重试
                </Button>
              }
            />
          ) : assets.isLoading ? (
            // 任务可能已结束、只是列表还没取回：此时说「生成中」是错的
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-paper p-12 text-center text-xs text-muted">
              <Spin />
              <span>正在加载候选图…</span>
            </div>
          ) : !isTerminalStatus(data.status) ? (
            // 还在生成：即使 REST 列表暂时为空，也别急着下「没产出」的结论
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-paper p-12 text-center text-xs text-muted">
              <Spin />
              <span>正在实时生成中，请稍候…</span>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-line bg-paper p-12 text-center text-xs text-muted">
              本次任务未产出图像。
            </div>
          )
        ) : (
          <div className="wb-grid-candidates">
            {finished.map((asset) => (
              <AssetCard
                key={asset.id}
                asset={asset}
                editLoading={openEditor.isPending}
                onEdit={() =>
                  openEditor.mutate({
                    asset_ids: [asset.id],
                    title: prompt ? `${prompt.slice(0, 20)}…` : undefined,
                  })
                }
              />
            ))}

            {live.map((candidate) => (
              <AssetCard
                key={candidate.assetId}
                pending
                asset={{
                  id: candidate.assetId,
                  url: candidate.url,
                  width: null,
                  height: null,
                }}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

