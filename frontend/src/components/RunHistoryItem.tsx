/**
 * 单条生图任务卡片 —— 创作页「最近生成」与「全部任务」页共用。
 *
 * 从 CreatePage 抽出来的原因：两个页面要展示的是同一种东西（封面、提示词、
 * 状态、产出缩略图、取消 / 删除 / 进入候选页），各写一份必然走样。
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, Popconfirm, Spin } from 'antd'
import {
  DeleteOutlined,
  DownOutlined,
  LoadingOutlined,
  PictureOutlined,
  RightOutlined,
  UpOutlined,
} from '@ant-design/icons'

import { deleteRun, listRunAssets } from '@/api/runs'
import type { RunOut } from '@/api/runs'
import { useCreateSessionAndEdit } from '@/hooks/useCreateSession'
import { CANCELLING_LABEL, CANCEL_LABEL, useCancelRun } from '@/hooks/useCancelRun'
import { useTaskStore } from '@/stores/taskStore'

/** 时间显示成「MM/DD HH:mm」；没有或解析不了就留空 */
function formatRunTime(isoString?: string) {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (isNaN(date.getTime())) return ''
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  return `${mm}/${dd} ${hh}:${min}`
}

export default function RunHistoryItem({
  run,
  onDeleted,
  onCancelled,
}: {
  run: RunOut
  onDeleted: () => void
  onCancelled: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const navigate = useNavigate()
  const openEditor = useCreateSessionAndEdit()
  const { message } = AntdApp.useApp()

  const isActive = run.status === 'queued' || run.status === 'running'
  const isFailed = run.status === 'failed' || run.status === 'cancelled'
  const isCancelled = run.status === 'cancelled'

  // 排队/生成中也能直接取消：以前这张卡片只有「查看进度」，
  // 想停掉任务得先跳到候选页，绕了一圈。
  const cancel = useCancelRun({
    onCancelled: () => {
      // 取消的正是浮窗在跟的那个任务时，浮窗也要收掉，不然它会一直转到轮询发现终态
      const store = useTaskStore.getState()
      if (store.activeTask?.runId === run.id) store.clearActiveTask()
      message.info('已取消本次生成')
      onCancelled()
    },
    onError: (error) => message.error(error.message || '取消失败，请稍后重试'),
  })

  // 展开时才拉取该任务产出的候选图片列表（仅已完成的任务需要）
  const assetsQuery = useQuery({
    queryKey: ['run-assets', run.id],
    queryFn: () => listRunAssets(run.id),
    enabled: expanded && !isActive,
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteRun(run.id),
    onSuccess: onDeleted,
  })

  const promptText = (run.params?.prompt as string) || '无提示词描述'
  const count =
    (run.result?.asset_ids as string[])?.length ||
    (run.params?.n as number) ||
    1
  const timeStr = formatRunTime(run.created_at)

  const handleCardClick = () => {
    if (isActive) {
      navigate(`/candidates/${run.id}`)
    } else {
      setExpanded(!expanded)
    }
  }

  return (
    <div
      className={`rounded-xl border bg-paper transition-all overflow-hidden ${
        isActive
          ? 'border-brand-300 shadow-xs ring-1 ring-brand-100 hover:border-brand-400'
          : 'border-line/90 hover:border-line-strong hover:shadow-2xs'
      }`}
    >
      <div className="flex items-center justify-between p-3.5 gap-4 select-none">
        {/* 左侧可点击区域：封面、提示词与信息。
            用 button 而不是 div + onClick：div 不可聚焦、Enter/Space 也不触发，
            键盘用户只能靠右侧那个「展开/查看进度」按钮才碰得到这张卡片。
            它和右侧按钮组是兄弟节点（不是嵌套），所以不构成非法 button 嵌套。 */}
        <button
          type="button"
          onClick={handleCardClick}
          aria-expanded={isActive ? undefined : expanded}
          className="flex items-center gap-3.5 min-w-0 flex-1 cursor-pointer text-left bg-transparent border-0 p-0 rounded-md"
        >
          {/* 封面缩略图 */}
          <div
            className={`size-12 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center ${
              isActive
                ? 'bg-brand-soft/80 border-brand-200'
                : 'bg-soft border-line/60'
            }`}
          >
            {isActive ? (
              <LoadingOutlined className="text-brand text-lg" />
            ) : run.cover_url ? (
              <img src={run.cover_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            ) : (
              <PictureOutlined className="text-muted text-lg" />
            )}
          </div>
          {/* 提示词标题与元信息 */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-dark truncate m-0 leading-snug">
                {promptText}
              </h3>
              {isActive && (
                <span className="rounded bg-brand-100/80 text-brand-strong px-1.5 py-0.5 text-xs font-semibold shrink-0 animate-pulse">
                  {run.status === 'queued' ? '排队中' : `生成中 ${run.progress}%`}
                </span>
              )}
              {isFailed && (
                // 取消不是失败：用户自己点的「取消」却被标成「生成失败」，
                // 会让人以为模型出了问题（下次就不敢用了）。
                <span
                  className={`rounded px-1.5 py-0.5 text-xs font-semibold shrink-0 ${
                    isCancelled
                      ? 'bg-soft text-ink-600'
                      : 'bg-danger-100/80 text-danger-700'
                  }`}
                >
                  {isCancelled ? '已取消' : '生成失败'}
                </span>
              )}
            </div>
            <p className="text-xs text-muted m-0 mt-1 flex items-center gap-1.5">
              <span>{count} 张</span>
              {timeStr && (
                <>
                  <span>·</span>
                  <span>{timeStr}</span>
                </>
              )}
              {isActive && (
                <>
                  <span>·</span>
                  <span className="text-brand font-medium">点击返回实时进度</span>
                </>
              )}
            </p>
          </div>
        </button>

        {/* 右侧操作按钮组：和左侧 button 是兄弟节点，点击不会冒泡到展开逻辑 */}
        <div className="flex items-center gap-2 shrink-0">
          <Popconfirm
            title="删除历史任务"
            description="确定要删除这条生成历史记录吗？"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true, size: 'small' }}
            cancelButtonProps={{ size: 'small' }}
            onConfirm={(e) => {
              e?.stopPropagation()
              deleteMutation.mutate()
            }}
            onCancel={(e) => {
              e?.stopPropagation()
            }}
          >
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              title="删除任务记录"
              className="text-muted hover:text-danger-600 p-1.5 rounded hover:bg-danger-50 transition-colors cursor-pointer"
            >
              <DeleteOutlined className="text-xs" />
            </button>
          </Popconfirm>

          {isActive && (
            <Popconfirm
              title="取消这次生成？"
              description="任务会立即停止，已产出的图片保留在候选里。"
              okText="取消生成"
              cancelText="继续生成"
              okButtonProps={{ danger: true, size: 'small' }}
              cancelButtonProps={{ size: 'small' }}
              onConfirm={(e) => {
                e?.stopPropagation()
                cancel.mutate(run.id)
              }}
              onCancel={(e) => {
                e?.stopPropagation()
              }}
            >
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                disabled={cancel.isPending}
                className="text-xs text-danger-600 hover:text-danger-700 font-medium px-2 py-1 rounded hover:bg-danger-50 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {cancel.isPending ? CANCELLING_LABEL : CANCEL_LABEL}
              </button>
            </Popconfirm>
          )}

          {isActive ? (
            <button
              type="button"
              onClick={() => navigate(`/candidates/${run.id}`)}
              className="flex items-center gap-1 text-xs text-brand hover:text-brand-strong font-medium px-2 py-1 rounded bg-brand-soft/60 hover:bg-brand-100/60 transition-colors cursor-pointer"
            >
              <span>查看进度</span>
              <RightOutlined className="text-[9px]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setExpanded(!expanded)
              }}
              className="flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800 font-medium px-2 py-1 rounded hover:bg-soft transition-colors cursor-pointer"
            >
              {expanded ? (
                <>
                  <span>收起</span>
                  <UpOutlined className="text-[10px]" />
                </>
              ) : (
                <>
                  <span>展开</span>
                  <DownOutlined className="text-[10px]" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 展开的候选图片网格 */}
      {expanded && (
        <div className="border-t border-soft bg-canvas/60 p-4 pt-3.5">
          {assetsQuery.isLoading ? (
            <div className="flex justify-center py-4">
              <Spin size="small" />
            </div>
          ) : assetsQuery.isError ? (
            <Alert type="error" showIcon message="任务素材加载失败"
              description={assetsQuery.error.message}
              action={<Button size="small" onClick={() => void assetsQuery.refetch()}>重试</Button>}
            />
          ) : assetsQuery.data && assetsQuery.data.length > 0 ? (
            <div>
              <div className="wb-grid-candidates">
                {assetsQuery.data.map((asset) => (
                  <div
                    key={asset.id}
                    className="group relative rounded-lg border border-line bg-paper overflow-hidden shadow-2xs"
                  >
                    <img src={asset.url} alt="" loading="lazy" decoding="async" className="w-full aspect-square object-cover" />
                    <div className="absolute inset-0 bg-dark/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center p-2">
                      <Button
                        size="small"
                        type="primary"
                        loading={openEditor.isPending}
                        onClick={(e) => {
                          e.stopPropagation()
                          openEditor.mutate({
                            asset_ids: [asset.id],
                            title: `编辑 · ${promptText.slice(0, 15)}...`,
                          })
                        }}
                        className="text-xs!"
                      >
                        编辑图层
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <Button
                  size="small"
                  type="link"
                  onClick={() => navigate(`/candidates/${run.id}`)}
                  className="text-xs text-brand p-0 font-medium hover:text-brand-strong"
                >
                  进入候选页全部精修 →
                </Button>
              </div>
            </div>
          ) : (
            <div className="py-2.5 text-center">
              <p className="text-xs text-muted m-0">该任务生成的图片此前已在素材库中被删除</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

