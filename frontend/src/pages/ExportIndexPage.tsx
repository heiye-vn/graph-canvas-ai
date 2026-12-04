/**
 * 「导出物料」的导航落点。
 *
 * 导出页需要 session id（`/editor/{id}/export`），而左侧导航只能给一个固定地址。
 * 这里按「最近更新的会话」跳转：导出物料是会话的下游动作，用户通常就是要导出
 * 刚在编辑的那个。导出页自带会话切换 Select，到了之后可以换。
 *
 * 没有会话时不跳到一个空白页，而是说明清楚并给出下一步。
 */

import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button, Result, Skeleton } from 'antd'

import { listSessions } from '@/api/sessions'

export default function ExportIndexPage() {
  const navigate = useNavigate()
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: listSessions })

  const latest = sessions.data?.[0] ?? null

  useEffect(() => {
    if (latest) navigate(`/editor/${latest.id}/export`, { replace: true })
  }, [latest, navigate])

  if (sessions.isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-8 py-10">
        <Skeleton active paragraph={{ rows: 4 }} />
      </div>
    )
  }

  if (sessions.isError) {
    return (
      <Result
        status="error"
        title="会话列表加载失败"
        subTitle={sessions.error.message}
        extra={
          <Button onClick={() => void sessions.refetch()}>重试</Button>
        }
      />
    )
  }

  return (
    <Result
      status="info"
      title="还没有可导出的画布"
      subTitle="导出物料需要一个编辑会话。先去创作或从素材库挑一张图进入编辑，再回来导出。"
      extra={
        <div className="flex items-center justify-center gap-2">
          <Link to="/create">
            <Button type="primary">去创作</Button>
          </Link>
          <Link to="/assets">
            <Button>去素材库</Button>
          </Link>
        </div>
      }
    />
  )
}
