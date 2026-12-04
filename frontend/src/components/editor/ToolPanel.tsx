/**
 * 工具面板 —— 动态参数表单卡片。
 *
 * 当顶栏或外部选中工具时自适应展示表单，未选中时保持克制，避免破坏工作台的信息层级。
 */

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, ColorPicker, Input, InputNumber, Select, Switch, Tooltip } from 'antd'
import { CloseOutlined, LockOutlined, ThunderboltOutlined, ToolOutlined } from '@ant-design/icons'

import { listTools } from '@/api/tools'
import type { ToolParamMeta } from '@/api/tools'
import type { Layer } from '@/domain/layerDoc'

/**
 * 不在这里出现的手势工具与顶栏重复项。
 *
 * 两类都过滤掉：
 *   1. 画布手势的落点（move/resize/rotate/transform）—— 拖一下就有了
 *   2. 顶栏已经有按钮的（裁剪/翻转/调色/拆层/去背景/换背景/扩图/超分/局部编辑）
 *      —— 同一个动作两个入口，用户只会怀疑哪个才算数
 *
 * 剩下的才是「顶栏未覆盖」的补充能力：加文字 / 改文字 / 画布背景 / 删图层 / 改名。
 */
const HIDDEN_IN_ADVANCED = new Set([
  // 画布手势
  'move_layer',
  'resize_layer',
  'rotate_layer',
  'transform_layer',
  // 顶栏已有
  'crop_layer',
  'crop_canvas',
  'flip_layer',
  'adjust_color',
  'split_layers',
  'remove_background',
  'replace_background',
  'expand_canvas',
  'upscale_image',
  'erase_region',
  'replace_region',
  // 右栏/候选条已有入口
  'set_opacity',
  'set_layer_visible',
  'reorder_layer',
  'reset_crop',
  'switch_current_image',
  // asset_id 由界面注入，这个表单填不出来
  'add_image_layer',
])

export default function ToolPanel({
  selected,
  selectedLayer = null,
  onSelect,
  onInvoke,
  busy = false,
  result = null,
  error = null,
}: {
  selected?: string | null
  selectedLayer?: Layer | null
  onSelect?: (name: string) => void
  /**
   * 执行当前工具。**必须由父级提供**，不能用面板自己的一套 mutation：
   * 自己那套不会让父级的 runTool.isPending 变 true，顶栏和画布都以为「空闲」，
   * 于是这里执行的同时还能拖图层、按撤销 —— 两笔写谁先落库全看网络。
   */
  onInvoke?: (name: string, params: Record<string, unknown>) => void
  /** 文档写入进行中（工具调用 / 撤销 / 重做任一在飞） */
  busy?: boolean
  /** 本面板上一次执行的结果说明 / 错误。父级按「来自这个面板」过滤后传进来 */
  result?: string | null
  error?: string | null
}) {
  const { data, isLoading } = useQuery({ queryKey: ['tools'], queryFn: listTools })

  const [localName, setLocalName] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, unknown>>({})

  const toolName = selected === undefined ? localName : selected

  const tool = useMemo(
    () => data?.items.find((item) => item.name === toolName) ?? null,
    [data, toolName],
  )

  const visibleParams = useMemo(
    () => (tool?.params ?? []).filter((param) => !param.agent_hidden && param.name !== 'layer'),
    [tool],
  )

  /** 下拉里只出现「顶栏没有入口」的工具，见文件头注释。 */
  const selectableTools = useMemo(
    () =>
      (data?.items ?? []).filter(
        (item) => !HIDDEN_IN_ADVANCED.has(item.name),
      ),
    [data],
  )

  const targetsLayer = tool?.params.some((param) => param.name === 'layer') ?? false
  const invalidTarget = targetsLayer && (!selectedLayer || (tool?.name === 'set_layer_text' && selectedLayer.type !== 'text'))
  function run() {
    if (!tool || invalidTarget || busy) return
    onInvoke?.(tool.name, {
      ...values,
      ...(targetsLayer ? { layer: selectedLayer!.id } : {}),
    })
  }

  /**
   * 换工具 = 换表单：上一个工具填过的参数不能带过来。
   *
   * 这个面板是常驻组件（只有 selected 变化，不会重挂载），草稿留在 state 里 ——
   * 不清掉的话，上一个工具填了一半的值会直接套在新工具上。
   */
  useEffect(() => {
    setValues(tool?.name === 'set_layer_text' && selectedLayer?.type === 'text'
      ? { text: selectedLayer.text?.text ?? '' }
      : {})
    // 同一工具切换目标也必须丢弃上一层草稿。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool?.name, selectedLayer?.id, selectedLayer?.text?.text])

  if (isLoading) return null
  if (!data || data.items.length === 0) return null

  if (!tool) {
    return (
      <div className="rounded-md border border-line/80 bg-canvas/50 p-2 text-xs text-ink-500 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-ink-500">
          <ToolOutlined />
          <span>高级工具</span>
        </span>
        <Select<string>
          size="small"
          className="w-32"
          placeholder="选择工具…"
          value={undefined}
          onChange={(value: string) => {
            setLocalName(value)
            onSelect?.(value)
          }}
          options={selectableTools.map((item) => ({
            value: item.name,
            label: item.label,
          }))}
        />

      </div>
    )
  }

  return (
    <div className="rounded-lg border border-brand-200 bg-brand-soft/20 p-2.5 text-xs shadow-2xs space-y-2.5">
      <div className="flex items-center justify-between border-b border-brand-100 pb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-ink-800">{tool.label}</span>
          <span className="text-xs text-muted font-mono">({tool.name})</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setLocalName(null)
            onSelect?.('')
          }}
          className="text-muted hover:text-ink-600 cursor-pointer"
        >
          <CloseOutlined className="text-[10px]" />
        </button>
      </div>

      {targetsLayer && (
        <p className="m-0 text-xs text-ink-500">
          {invalidTarget ? (tool.name === 'set_layer_text' ? '请先选择文字图层' : '请先选择目标图层') : `目标图层：${selectedLayer!.name}`}
        </p>
      )}

      {visibleParams.length === 0 ? (
        <p className="text-muted m-0 text-xs leading-relaxed">
          该工具无需输入参数
          {tool.name.startsWith('erase_') || tool.name === 'replace_region'
            ? '，执行时将直接作用于当前选区。'
            : '，点击执行即可。'}
        </p>
      ) : (
        visibleParams.map((param) => (
          <ParamField
            key={param.name}
            param={param}
            value={values[param.name] ?? param.default ?? undefined}
            onChange={(value) => setValues((prev) => ({ ...prev, [param.name]: value }))}
          />
        ))
      )}

      <Button
        block
        type="primary"
        size="small"
        icon={<ThunderboltOutlined />}
        loading={busy}
        disabled={invalidTarget || !onInvoke}
        onClick={run}
        className="h-7! text-xs! font-medium rounded!"
      >
        执行 {tool.label}
      </Button>

      {busy && (
        <p className="text-muted text-xs m-0">正在写入画布，完成后才能执行下一个工具。</p>
      )}
      {result && <p className="text-success-600 text-xs m-0">{result}</p>}
      {error && <p className="text-danger-600 text-xs m-0">{error}</p>}
    </div>
  )
}

function ParamField({
  param,
  value,
  onChange,
}: {
  param: ToolParamMeta
  value: unknown
  onChange: (value: unknown) => void
}) {
  return (
    <label className="block">
      <span className="text-ink-600 mb-1 flex items-center gap-1 text-xs font-medium">
        {param.label}
        {param.required && <span className="text-danger">*</span>}
        {param.agent_hidden && (
          <Tooltip title="模型不可见的内部字段">
            <LockOutlined className="text-muted text-[10px]" />
          </Tooltip>
        )}
      </span>

      <FieldControl param={param} value={value} onChange={onChange} />

      {param.description && (
        <span className="text-muted mt-0.5 block text-xs leading-tight">
          {param.description}
        </span>
      )}
    </label>
  )
}

function FieldControl({
  param,
  value,
  onChange,
}: {
  param: ToolParamMeta
  value: unknown
  onChange: (value: unknown) => void
}) {
  if (param.type === 'boolean') {
    return <Switch size="small" checked={Boolean(value)} onChange={onChange} />
  }

  if (param.type === 'enum' && param.enum) {
    return (
      <Select
        size="small"
        className="w-full"
        value={value as string}
        onChange={onChange}
        options={param.enum.map((option) => ({ value: option, label: String(option) }))}
      />
    )
  }

  if (param.type === 'number' || param.type === 'integer') {
    return (
      <InputNumber
        size="small"
        className="w-full"
        value={value as number | undefined}
        onChange={(next) => onChange(next)}
        min={param.min ?? undefined}
        max={param.max ?? undefined}
        precision={param.type === 'integer' ? 0 : undefined}
      />
    )
  }

  if (param.name === 'fill' || param.name === 'color') {
    const hex = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#ffffff'
    return (
      <div className="flex items-center gap-2">
        <ColorPicker
          size="small"
          disabledAlpha
          value={hex}
          onChangeComplete={(color) => onChange(color.toHexString())}
        />
        <Input
          size="small"
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#ffffff"
          className="flex-1 font-mono"
        />
      </div>
    )
  }

  return (
    <Input
      size="small"
      value={(value as string) ?? ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={param.required ? '必填' : '可留空'}
    />
  )
}


