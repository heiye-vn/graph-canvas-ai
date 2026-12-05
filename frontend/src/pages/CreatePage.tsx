/**
 * 创作页：生成 + 上传 + 素材一屏，尽量少的跳转。
 * 包含：多比例/多数量文生图、商业灵感推荐、极简原生拖拽上传、生图历史任务卡片流（带删除与全量资产库链接）。
 */

import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spin } from 'antd'
import { InboxOutlined, ThunderboltOutlined } from '@ant-design/icons'

import { SIZE_PRESETS, createTextToImage, listRuns } from '@/api/runs'
import type { RunOut } from '@/api/runs'
import { useCreateSessionAndEdit } from '@/hooks/useCreateSession'
import RunHistoryItem from '@/components/RunHistoryItem'
import { uploadAsset } from '@/domain/upload'
import { useTaskStore } from '@/stores/taskStore'

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp']

/** 详尽高质量商业灵感提示词（包含景深、光影、材质、构图等电商/商业宣传关键词） */
const INSPIRATION_PRESETS = [
  {
    category: '3C 数码',
    tag: '科技降噪耳机',
    ratio: '1:1',
    size: '1024x1024',
    prompt:
      '未来科技感无线降噪耳机，黑色阳极氧化铝合金耳壳与哑光亲肤硅胶耳罩，悬浮在深色极简展台中央，深蓝色与冷紫色渐变科技氛围背光，侧面轮廓高光，超精细金属拉丝与微孔网格细节，商业广告静物摄影，8k 分辨率，大师级光影渲染',
  },
  {
    category: '轻奢美妆',
    tag: '透明精华安瓶',
    ratio: '4:5',
    size: '816x1020',
    prompt:
      '高端轻奢透明玻璃精华液安瓶，淡粉色微凝胶质地，瓶身折射晨光水波倒影，浅米白色大理石托盘，背景点缀柔和飞溅的水滴与湿润白色山茶花瓣，纯净透亮，柔光漫反射，高端时尚杂志大片，超微距特写',
  },
  {
    category: '北欧家居',
    tag: '白瓷香薰蜡烛',
    ratio: '3:4',
    size: '768x1024',
    prompt:
      '极简主义白瓷香薰蜡烛与木质扩香石，置于浅原木纹理长桌，左侧落地窗斜洒晨间温暖逆光，丁达尔漫射光束，背景微模糊米白色亚麻窗帘，温馨惬意静谧氛围，MUJI 侘寂美学摄影，胶片柔焦景深',
  },
  {
    category: '商业特调',
    tag: '拉花拿铁咖啡',
    ratio: '1:1',
    size: '1024x1024',
    prompt:
      '手工拉花拿铁咖啡，深烘焙细腻油脂泡沫与郁金香拉花，装在哑光墨绿色粗陶马克杯中，杯旁散落深褐色烘焙咖啡豆与肉桂棒，深木质复古桌面，侧面柔光摄影箱棚拍，热气升腾微烟雾感，暖调电影质感',
  },
  {
    category: '精密机械',
    tag: '陀飞轮镂空腕表',
    ratio: '16:9',
    size: '1024x576',
    prompt:
      '瑞士精密机械镂空腕表，蓝宝石镜面与精钢表壳，内部金色陀飞轮与齿轮运转微距特写，深色碳纤维纹理斜切背景，边缘带有锐利冷调切光，高反光金属折射，高端奢侈品海报级商业渲染',
  },
]

/** 格式化日期：例如 08/31 14:18 */

/** 现代原生受控拖拽上传区域，消除任何第三方封装层级带来的样式错乱 */
function ImageDropzone({
  onFileSelected,
  isUploading,
}: {
  onFileSelected: (file: File) => void
  isUploading: boolean
}) {
  const [isDragOver, setIsDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onFileSelected(e.dataTransfer.files[0])
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      className={`relative rounded-2xl border-2 border-dashed p-7 text-center transition-all cursor-pointer select-none ${
        isDragOver
          ? 'border-brand-500 bg-brand-soft/40 shadow-xs'
          : 'border-line bg-paper hover:border-line-strong hover:bg-canvas/40'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED.join(',')}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            onFileSelected(e.target.files[0])
          }
        }}
      />
      <div className="flex flex-col items-center justify-center">
        {isUploading ? (
          <Spin size="small" />
        ) : (
          <InboxOutlined className="text-2xl text-muted mb-1" />
        )}
        <p className="text-ink-800 text-sm font-medium m-0 mt-1">
          拖入图片，或点击选择
        </p>
        <p className="text-muted mt-1 text-xs m-0">
          JPG / PNG / WebP，单张不超过 20 MB
        </p>
      </div>
    </div>
  )
}

export default function CreatePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState<string>(SIZE_PRESETS[0].value)
  const [count, setCount] = useState(1)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const state = location.state as { prompt?: unknown; [key: string]: unknown } | null
    if (typeof state?.prompt !== 'string') return
    setPrompt(state.prompt)
    const { prompt: _prompt, ...rest } = state
    navigate(location.pathname + location.search + location.hash, {
      replace: true,
      state: Object.keys(rest).length ? rest : null,
    })
  }, [location, navigate])

  // 历史任务列表：只查询文生图任务，且只取最近 5 条展示，保证页面紧凑利落。
  // 若存在排队/生成中的活跃任务，开启 3 秒轮询，实时同步生成进度
  const runs = useQuery({
    queryKey: ['runs', 'text_to_image'],
    queryFn: () => listRuns({ tool: 'text_to_image', limit: 5 }),
    refetchInterval: (query) => {
      const items = query.state.data ?? []
      const hasActive = items.some(
        (r) => r.status === 'queued' || r.status === 'running',
      )
      return hasActive ? 3000 : false
    },
  })
  const invalidateRuns = () => {
    queryClient.invalidateQueries({ queryKey: ['runs'] })
    // 同 CandidatesPage：素材库是分页列表，删除一条历史不该让它全量重拉。
    // 计数要更新（少了一张），所以只失效计数查询。
    void queryClient.invalidateQueries({ queryKey: ['assets-counts'] })
  }

  const openEditor = useCreateSessionAndEdit()

  const generate = useMutation({
    mutationFn: () => createTextToImage({ prompt: prompt.trim(), size, n: count }),
    onSuccess: (run: RunOut) => {
      setError(null)
      const currentPrompt = prompt.trim()
      setPrompt('')
      invalidateRuns()
      useTaskStore.getState().setActiveTask({ runId: run.id, prompt: currentPrompt })
      navigate(`/candidates/${run.id}`)
    },
    onError: (err: Error) => setError(err.message),
  })

  const upload = useMutation({
    mutationFn: (file: File) => uploadAsset(file),
    onSuccess: (asset) => {
      setError(null)
      invalidateRuns()
      // 上传成功后直接开启多图层精修会话
      openEditor.mutate({
        asset_ids: [asset.id],
        title: `编辑 · 上传素材`,
      })
    },
    onError: (err: Error) => setError(err.message),
  })

  const handleFileSelected = (file: File) => {
    if (!ACCEPTED.includes(file.type)) {
      setError('只支持 PNG / JPEG / WebP 格式图片')
      return
    }
    upload.mutate(file)
  }

  // 回车快捷键生成
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (prompt.trim().length > 0 && !generate.isPending) {
        generate.mutate()
      }
    }
  }

  return (
    <div className="wb-container-form">
      {/* 极简大标题 */}
      <h1 className="text-2xl font-bold tracking-tight text-dark mb-6 m-0">
        创作
      </h1>

      {/* 核心文生图卡片 */}
      <section className="rounded-2xl border border-line/90 bg-paper p-5 shadow-xs transition-all focus-within:border-line-strong focus-within:shadow-sm">
        {/* 视觉上不显示标签（大标题已经说明了这是什么），但读屏用户必须有：
            只有 placeholder 的话，读屏只念占位文案，聚焦后念不出「这是画面描述」。 */}
        <label htmlFor="prompt" className="sr-only">
          画面描述
        </label>
        <textarea
          id="prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          placeholder="描述你想要的画面，例如：白色陶瓷马克杯放在浅木色桌面，晨光从左侧照入。回车生成，Shift+Enter 换行"
          className="textarea-auto-grow min-h-[3lh] max-h-[10lh] w-full resize-none border-none bg-transparent p-0 text-sm text-ink-800 placeholder-ink-400 outline-none leading-relaxed"
        />

        {/* 商业灵感推荐栏 */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 pt-2.5 border-t border-soft scrollbar-none scroll-fade-x">
          <span className="flex items-center gap-1 text-xs font-semibold text-brand bg-brand-soft px-2 py-0.5 rounded shrink-0">
            <ThunderboltOutlined className="text-xs" />
            灵感推荐
          </span>
          {INSPIRATION_PRESETS.map((item) => (
            <button
              key={item.tag}
              type="button"
              onClick={() => {
                setPrompt(item.prompt)
                setSize(item.size)
              }}
              title={`点击填入提示词并自选比例 ${item.ratio}:\n${item.prompt}`}
              className="shrink-0 flex items-center gap-1.5 text-xs text-ink-600 hover:text-brand bg-canvas hover:bg-brand-soft/60 border border-line/80 hover:border-brand-200 px-2.5 py-1 rounded-md transition-all cursor-pointer group"
            >
              <span className="text-xs text-muted group-hover:text-brand font-mono">
                [{item.category}]
              </span>
              <span className="font-medium">{item.tag}</span>
              <span className="text-xs text-muted font-mono bg-paper px-1 rounded border border-line/60">
                {item.ratio}
              </span>
            </button>
          ))}
        </div>

        {/* 底部内嵌设置工具栏 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-soft">
          <div className="flex flex-wrap items-center gap-4">
            {/* 比例选择 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted font-medium mr-1">比例</span>
              {SIZE_PRESETS.map((preset) => {
                const active = size === preset.value
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setSize(preset.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-all cursor-pointer ${
                      active
                        ? 'bg-dark text-paper font-semibold shadow-2xs'
                        : 'text-ink-600 hover:text-dark hover:bg-soft'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>

            {/* 数量选择 */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted font-medium mr-1">数量</span>
              {[1, 2, 4].map((n) => {
                const active = count === n
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`px-2 py-1 text-xs font-medium rounded text-center transition-all cursor-pointer min-w-6 ${
                      active
                        ? 'bg-dark text-paper font-semibold shadow-2xs'
                        : 'text-ink-600 hover:text-dark hover:bg-soft'
                    }`}
                  >
                    {n}
                  </button>
                )
              })}
            </div>

            {/* 快捷键提示 */}
            <span className="text-xs text-muted hidden sm:inline">
              回车生成 · Shift+Enter 换行
            </span>
          </div>

          {/* 生成按钮 */}
          <Button
            type="primary"
            size="middle"
            loading={generate.isPending}
            disabled={prompt.trim().length === 0}
            onClick={() => generate.mutate()}
            className="px-6! text-sm! font-medium rounded-lg bg-ink-800! hover:bg-dark! text-paper! border-none! shadow-xs"
          >
            生成
          </Button>
        </div>
      </section>

      {error && (
        <Alert
          className="mt-4 rounded-lg"
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError(null)}
        />
      )}

      {/* 上传区域：纯净原生拖拽与受控卡片，彻底避免任何样式遮挡 */}
      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ink-800 m-0">
          上传已有图片
        </h2>
        <ImageDropzone
          onFileSelected={handleFileSelected}
          // 上传成功后会自动开编辑会话，那一步也在跑：整个链路上都显示忙碌，
          // 否则上传完了会话还没建好，界面看着像卡住
          isUploading={upload.isPending || openEditor.isPending}
        />
      </section>

      {/* 最近生成的任务（只取最近 5 条，完整列表在「全部任务」页） */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* 标题叫「历史素材」但列表里是任务、链接又指向素材库（列的是资产）：
                三者对不上。改成「最近生成」并写明只显示 5 条。 */}
            <h2 className="text-sm font-semibold text-ink-800 m-0">
              最近生成
            </h2>
            <span className="text-xs text-muted font-normal">
              （仅显示最近 5 条任务）
            </span>
          </div>
          <div className="flex items-center gap-4">
            <Link
              to="/candidates"
              className="text-xs text-brand hover:text-brand-strong font-medium transition-colors"
            >
              查看全部任务 →
            </Link>
            <Link
              to="/assets"
              className="text-xs text-ink-500 hover:text-ink-700 font-medium transition-colors"
            >
              素材库
            </Link>
          </div>
        </div>

        {runs.isLoading ? (
          <div className="flex justify-center py-10">
            <Spin />
          </div>
        ) : runs.isError ? (
          <Alert type="error" showIcon message="最近生成加载失败"
            description={runs.error.message}
            action={<Button size="small" onClick={() => void runs.refetch()}>重试</Button>}
          />
        ) : runs.data && runs.data.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-paper p-8 text-center text-xs text-muted">
            暂无文生图历史，在上方输入描述并生成第一组画面。
          </div>
        ) : (
          <div className="space-y-3">
            {runs.data?.map((run) => (
              <RunHistoryItem
                key={run.id}
                run={run}
                onDeleted={invalidateRuns}
                onCancelled={invalidateRuns}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}


