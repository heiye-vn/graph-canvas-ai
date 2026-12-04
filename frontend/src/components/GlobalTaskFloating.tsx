/**
 * 全局后台生成任务悬浮挂件。
 *
 * 当用户在后台有正在进行的文生图任务、并切换到了其他页面（如素材库、编辑工作台或创作页输入区）时，
 * 此组件在屏幕右下角保持常驻，提供实时进度、阶段提示与一键切回候选页能力。
 */

import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  CloseOutlined,
  DownOutlined,
  LoadingOutlined,
  UpOutlined,
} from '@ant-design/icons'
import { App as AntdApp, Button, Popconfirm, Progress } from 'antd'

import { useTaskStore } from '@/stores/taskStore'
import { isStreamInterrupted, useRunStream } from '@/hooks/useRunStream'
import { CANCELLING_LABEL, CANCEL_LABEL, useCancelRun } from '@/hooks/useCancelRun'
import { isTerminalStatus, STATUS_LABEL } from '@/domain/events'

export default function GlobalTaskFloating() {
  const navigate = useNavigate()
  const location = useLocation()
  const { message } = AntdApp.useApp()
  const { activeTask, minimized, setMinimized, clearActiveTask } = useTaskStore()

  // 处于当前任务的候选页面时隐藏浮窗，避免与页面主体进度卡片重叠
  const isOnCandidatePage =
    Boolean(activeTask?.runId) &&
    location.pathname === `/candidates/${activeTask?.runId}`

  const stream = useRunStream(activeTask?.runId ?? null)
  const prevStatusRef = useRef<string | null>(null)

  // 取消：以前浮窗只有「关闭」，那只是把挂件收起来 —— 任务在服务端继续跑、
  // 产物照样落进素材库，用户以为取消了。
  const cancel = useCancelRun({
    onCancelled: () => {
      message.info('已取消本次生成')
      clearActiveTask()
    },
    onError: (error) => message.error(error.message || '取消失败，请稍后重试'),
  })

  useEffect(() => {
    if (!activeTask?.runId) return

    // 当任务从进行中变为成功时，发出全局轻量提醒
    if (
      stream.status === 'succeeded' &&
      prevStatusRef.current &&
      prevStatusRef.current !== 'succeeded'
    ) {
      message.success('AI 图像生成已完成！点击浮窗即可查看结果')
    }
    prevStatusRef.current = stream.status
  }, [stream.status, activeTask?.runId])

  if (!activeTask || isOnCandidatePage) {
    return null
  }

  const status = stream.status ?? 'queued'
  const isFinished = isTerminalStatus(status)
  const isSuccess = status === 'succeeded'
  const isFailed = status === 'failed' || status === 'cancelled'
  // 流断了但任务还没到终态：以前 status 兜底成 queued，浮窗会永远转圈。
  // 候选页有 4 秒轮询兜底，所以这里可以直接把用户引过去，而不是假装还在推。
  const interrupted = isStreamInterrupted(stream)
  const progressPercent = Math.min(100, Math.max(stream.progress, status === 'queued' ? 5 : 10))

  const handleOpenCandidates = () => {
    navigate(`/candidates/${activeTask.runId}`)
  }

  // 最小化胶囊状态
  if (minimized) {
    // 入场动效用 index.css 里定义的 animate-float-in ——
    // 原先写的 `animate-in fade-in slide-in-from-bottom-2` 来自 tailwindcss-animate 插件，
    // 项目里没有装，那两组类从来就没生效过。
    return (
      <div className="fixed bottom-6 right-6 z-50 animate-float-in">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2.5 rounded-full border border-brand-200/80 bg-paper/95 px-3.5 py-2 text-xs font-medium text-ink-700 shadow-lg backdrop-blur-md transition-all hover:border-brand-400 hover:shadow-xl cursor-pointer"
        >
          {isSuccess ? (
            <CheckCircleFilled className="text-success text-sm" />
          ) : isFailed ? (
            <span className="inline-block size-2 rounded-full bg-danger" />
          ) : (
            <LoadingOutlined className="text-brand text-sm" />
          )}
          <span className="max-w-30 truncate">{activeTask.prompt || '生成任务'}</span>
          <span className="font-semibold text-brand">
            {isSuccess ? '已完成' : `${progressPercent}%`}
          </span>
          <UpOutlined className="text-xs text-muted" />
        </button>
      </div>
    )
  }

  // 展开的现代任务卡片
  return (
    <div className="fixed bottom-6 right-6 z-50 w-80 animate-float-in rounded-xl border border-line/90 bg-paper/95 p-4 shadow-xl backdrop-blur-md">
      {/* 头部标题与控制栏 */}
      <div className="flex items-center justify-between pb-2 border-b border-soft">
        <div className="flex items-center gap-2">
          {isSuccess ? (
            <CheckCircleFilled className="text-success text-sm" />
          ) : isFailed ? (
            <span className="size-2 rounded-full bg-danger" />
          ) : (
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-brand" />
            </span>
          )}
          <span className="text-xs font-semibold text-ink-800">
            {isSuccess
              ? '生成完成'
              : isFailed
                ? '生成未成功'
                : interrupted
                  ? '进度连接已中断'
                  : '后台生成中'}
          </span>
          <span className="rounded bg-soft px-1.5 py-0.5 text-xs text-ink-600 font-mono">
            {STATUS_LABEL[status] ?? status}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            title="最小化"
            className="rounded p-1 text-muted hover:bg-soft hover:text-ink-600 transition-colors cursor-pointer"
          >
            <DownOutlined className="text-[10px]" />
          </button>
          <button
            type="button"
            onClick={clearActiveTask}
            // 任务还在跑时不能叫「关闭」：用户会以为任务停了。文案直接说清后果。
            title={isFinished ? '关闭浮窗' : '隐藏浮窗（任务继续在后台生成）'}
            aria-label={isFinished ? '关闭浮窗' : '隐藏浮窗，任务继续在后台生成'}
            className="rounded p-1 text-muted hover:bg-soft hover:text-ink-600 transition-colors cursor-pointer"
          >
            <CloseOutlined className="text-[10px]" />
          </button>
        </div>
      </div>

      {/* 任务内容与进度 */}
      <div className="pt-3">
        <p className="text-xs text-ink-600 line-clamp-2 m-0 mb-2 leading-relaxed">
          {activeTask.prompt}
        </p>

        <div className="mb-2">
          <div className="flex items-center justify-between text-xs text-muted mb-1">
            <span>
              {interrupted
                ? '任务可能仍在生成，打开候选页查看最新进度'
                : stream.stage || (status === 'queued' ? '排队分配资源中…' : '正在渲染画面…')}
            </span>
            <span className="font-semibold text-ink-700">{progressPercent}%</span>
          </div>
          <Progress
            percent={progressPercent}
            showInfo={false}
            status={isFailed ? 'exception' : isSuccess ? 'success' : 'active'}
            strokeColor={isSuccess ? '#10b981' : isFailed ? '#ef4444' : '#2563eb'}
            className="m-0! p-0!"
            size={['100%', 5]}
          />
        </div>

        {/* 候选图片略缩预览（产出时立即展示） */}
        {stream.candidates.length > 0 && (
          <div className="flex items-center gap-1.5 py-1.5 overflow-x-auto">
            {stream.candidates.map((c) => (
              <img
                key={c.assetId}
                src={c.url}
                alt=""
                className="size-8 rounded object-cover border border-line"
              />
            ))}
          </div>
        )}

        {/* 底部前往操作 */}
        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-soft">
          <span className="text-xs text-muted">
            {isFinished ? '产物已就绪' : interrupted ? '已停止实时推送' : '切页面不影响进度'}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {!isFinished && (
              <Popconfirm
                title="取消这次生成？"
                description="任务会立即停止，已产出的图片保留。"
                okText="取消生成"
                cancelText="继续生成"
                okButtonProps={{ danger: true }}
                onConfirm={() => cancel.mutate(activeTask.runId)}
              >
                <Button size="small" danger loading={cancel.isPending} className="h-7! text-xs!">
                  {cancel.isPending ? CANCELLING_LABEL : CANCEL_LABEL}
                </Button>
              </Popconfirm>
            )}
            <Button
              size="small"
              type="primary"
              onClick={handleOpenCandidates}
              className="h-7! text-xs! rounded-md shadow-xs flex items-center gap-1"
            >
              <span>{isSuccess ? '查看候选图' : '查看实时进度'}</span>
              <ArrowRightOutlined className="text-[10px]" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
