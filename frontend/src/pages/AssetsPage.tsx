/**
 * 素材库：生成结果与编辑产物的管理页。
 *
 * 素材表里其实混着三类东西：作品（image）、投放尺寸（export）、选区遮罩（mask）。
 * 后两者是**中间产物** —— 默认只看作品，需要时再切 Tab。否则一次导出物料就塞三张
 * 1080 系列、一次选区再多一张遮罩，找原图只能靠翻。
 *
 * 历史数据说明：本改动之前生成的投放尺寸都记成了 image，无法回溯区分，
 * 会继续留在「作品」里。
 */

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, Spin } from 'antd'
import { PlusOutlined } from '@ant-design/icons'

import { deleteAsset, listAssets } from '@/api/assets'
import type { AssetOut } from '@/api/assets'
import AssetCard from '@/components/AssetCard'
import EmptyIllustration from '@/components/EmptyIllustration'
import { APP_TAGLINE } from '@/lib/brand'
import { useCreateSessionAndEdit } from '@/hooks/useCreateSession'

const FILTERS = [
  { key: 'image', label: '作品' },
  { key: 'export', label: '投放尺寸' },
  { key: 'mask', label: '选区遮罩' },
  { key: 'all', label: '全部' },
] as const

type FilterKey = (typeof FILTERS)[number]['key']

/** 只有 export / mask 是独立类型，其余一律算作品（含历史上写成 image 的导出图） */
function kindOf(asset: AssetOut): 'image' | 'export' | 'mask' {
  return asset.kind === 'export' || asset.kind === 'mask' ? asset.kind : 'image'
}

/** 每页条数：2560 宽的 8 列网格铺满一屏半，「加载更多」比无限滚动更好控 */
const PAGE_SIZE = 48

export default function AssetsPage() {
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const openEditor = useCreateSessionAndEdit()
  const [filter, setFilter] = useState<FilterKey>('image')

  /**
   * 分页拉取，按 kind 交给后端过滤。
   *
   * 原来一次拉全量（含 export / mask 中间产物），生成一多就越来越慢；
   * 而且每次生成结束都会 invalidateQueries(['assets']) 把全量重拉一遍 ——
   * 即使用户根本没打开素材库（未挂载的 query 默认不重拉，但只要开过一次
   * 就再也躲不掉）。现在切 Tab 只拉该类的前 48 条。
   *
   * Tab 上的计数：当前 Tab 用后端返回的 total；其余 Tab 另发一次 limit=1 的
   * 轻量查询取 total —— 比拉全量再数省得多。
   */
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['assets', filter],
    queryFn: ({ pageParam }) =>
      listAssets({ limit: PAGE_SIZE, offset: pageParam, kind: filter }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const loaded = lastPage.offset + lastPage.items.length
      return loaded < lastPage.total ? loaded : undefined
    },
  })

  const countsQuery = useQuery({
    queryKey: ['assets-counts'],
    queryFn: async () => {
      const [image, exportKind, mask, all] = await Promise.all(
        (['image', 'export', 'mask', 'all'] as const).map((kind) =>
          listAssets({ limit: 1, kind }),
        ),
      )
      return {
        image: image.total,
        export: exportKind.total,
        mask: mask.total,
        all: all.total,
      }
    },
  })
  const counts = countsQuery.data ?? { image: 0, export: 0, mask: 0, all: 0 }

  const remove = useMutation({
    mutationFn: (id: string) => deleteAsset(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assets'] })
      void queryClient.invalidateQueries({ queryKey: ['assets-counts'] })
    },
    // 仍被会话或历史引用的素材，后端返回 409 + 中文原因。
    // 不提示的话用户只会看到「点了删除，列表没变」—— 静默失败比报错更糟。
    onError: (error: Error) => message.error(error.message || '删除失败，请稍后重试'),
  })

  const visible = useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data],
  )
  const total = data?.pages[0]?.total ?? 0

  const emptyHint =
    filter === 'export'
      ? '还没有导出过投放尺寸，去编辑器顶栏「导出 → 导出物料」生成。'
      : filter === 'mask'
        ? '还没有选区遮罩，在画布上用点选或笔刷选中区域后会自动保存。'
        : '去创作中心生成或上传一张图片开启您的首个会话。'

  return (
    <div className="wb-container">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-line">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-dark m-0">素材库</h1>
            <span className="rounded-full bg-brand-soft text-brand px-2 py-0.5 text-xs font-semibold font-mono">
              {total}
            </span>
          </div>
          <p className="text-xs text-ink-500 m-0 mt-1">
            浏览已生成的全量历史版本及上传素材，支持直接加载进多图层画布精修。
          </p>
        </div>

        <Link to="/create">
          <Button type="primary" icon={<PlusOutlined />} className="rounded-lg! h-8! text-xs! font-medium">
            创作新图像
          </Button>
        </Link>
      </div>

      {/* 来源筛选：默认「作品」，投放尺寸与遮罩收起来 */}
      <div className="mt-4 flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-line bg-paper p-1">
        {FILTERS.map((item) => {
          const active = filter === item.key
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(item.key)}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors ${
                active
                  ? 'bg-dark font-medium text-paper'
                  : 'text-ink-500 hover:bg-soft hover:text-ink-800'
              }`}
            >
              {item.label}
              <span
                className={`font-mono text-xs tabular-nums ${
                  active ? 'text-paper/70' : 'text-muted'
                }`}
              >
                {counts[item.key]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="mt-5">
        {isLoading ? (
          <div className="flex justify-center py-24">
            <Spin size="large" />
          </div>
        ) : isError ? (
          <Alert type="error" showIcon message="素材库加载失败"
            description={error.message}
            action={<Button size="small" onClick={() => void refetch()}>重试</Button>}
          />
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-paper p-12 text-center">
            <EmptyIllustration className="mx-auto mb-3 h-20" />
            <p className="text-sm font-medium text-ink-700 m-0">暂无素材资源</p>
            <p className="text-xs text-muted m-0 mt-1 mb-4">{emptyHint}</p>
            {filter === 'image' && (
              <Link to="/create">
                <Button type="primary" size="small" className="rounded-md!">
                  去创作中心
                </Button>
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="wb-grid">
              {visible.map((asset) => (
                <AssetCard
                  key={asset.id}
                  asset={asset}
                  onDelete={() => remove.mutate(asset.id)}
                  // 遮罩不是图片，进不了画布
                  onEdit={
                    kindOf(asset) === 'mask'
                      ? undefined
                      : () => openEditor.mutate({ asset_ids: [asset.id] })
                  }
                  editLoading={openEditor.isPending}
                />
              ))}
            </div>
            {/* 加载更多：显式按钮而不是自动无限滚动 —— 无限滚动会把页面
                拉到很长，用户回不到顶部的 Tab 筛选；按钮也让「还有多少」可见。 */}
            {hasNextPage && (
              <div className="mt-6 flex flex-col items-center gap-1.5">
                <Button
                  onClick={() => void fetchNextPage()}
                  loading={isFetchingNextPage}
                  className="h-8! px-6! text-xs!"
                >
                  加载更多
                </Button>
                <span className="text-muted text-xs tabular-nums">
                  已显示 {visible.length} / {total}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <footer className="text-muted mt-16 text-center text-xs font-mono">{APP_TAGLINE}</footer>
    </div>
  )
}
