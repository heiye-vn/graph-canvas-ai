/**
 * 取消一个正在跑的生成任务。
 *
 * 三个入口共用一份（候选页进度卡、全局任务浮窗、编辑器排队卡），避免三处各写
 * 一遍 mutation + 各自的错误文案。
 *
 * 为什么需要它：Provider 最慢近 190s，用户等不住时会点浮窗的「关闭」——
 * 以前那只是 `clearActiveTask`，任务在服务端继续跑、产物照样落进素材库，
 * 用户以为取消了。
 */

import { useMutation, useQueryClient } from '@tanstack/react-query'

import { cancelRun } from '@/api/runs'
import type { RunOut } from '@/api/runs'

export function useCancelRun({
  onCancelled,
  onError,
}: {
  /** 取消请求成功返回后调用（HTTP 响应到了，不等 SSE 的 cancelled 帧） */
  onCancelled?: (run: RunOut) => void
  onError?: (error: Error) => void
} = {}) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => cancelRun(id),
    onSuccess: (run) => {
      // 服务端已落终态：直接写进缓存，别等 4 秒轮询或 SSE 帧
      queryClient.setQueryData(['run', run.id], run)
      onCancelled?.(run)
    },
    onError: (error: Error) => onError?.(error),
  })
}

/** 取消按钮上显示的文案：请求飞行中要让人知道「点到了」 */
export const CANCEL_LABEL = '取消'
export const CANCELLING_LABEL = '取消中…'
