/**
 * 图层面板 —— 图层堆栈 + 拆层选项。
 *
 * 这里只保留**真的会生效**的选项：拆层在顶栏，勾上「同时拆出文字」后
 * 顶栏那一下就会带上 include_text。成层（合并图层）后端还没有对应工具，
 * 所以不摆那个按钮 —— 点了没反应的开关比没有更糟。
 */

import { useState } from 'react'
import { Button, Checkbox, Tooltip } from 'antd'
import {
  BorderOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileImageOutlined,
  FontSizeOutlined,
  StarOutlined,
} from '@ant-design/icons'

import type { Layer, LayerDocument } from '@/domain/layerDoc'
import { topDown } from '@/domain/layerDoc'

const TYPE_ICON: Record<Layer['type'], React.ReactNode> = {
  image: <FileImageOutlined />,
  text: <FontSizeOutlined />,
  shape: <BorderOutlined />,
}

export default function LayerPanel({
  doc,
  selectedId,
  onSelect,
  onToggleVisible,
  onSwitchCurrent,
  onEditText,
  onDelete,
  onRename,
  busy = false,
  splitIncludeText = false,
  onSplitIncludeTextChange,
}: {
  doc: LayerDocument
  selectedId?: string | null
  onSelect?: (layerId: string) => void
  onToggleVisible: (layerId: string, visible: boolean) => void
  onSwitchCurrent: (layerId: string) => void
  onEditText?: (layerId: string) => void
  onDelete?: (layerId: string) => void
  onRename?: (layerId: string, name: string) => void
  busy?: boolean
  /** 顶栏「拆层」是否同时拆出文字层 */
  splitIncludeText?: boolean
  onSplitIncludeTextChange?: (next: boolean) => void
}) {
  const layers = topDown(doc)
  const canDelete = doc.layers.length > 1
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')

  function startRename(layer: Layer) {
    if (busy || !onRename) return
    setEditingId(layer.id)
    setDraftName(layer.name)
  }

  function commitRename(layer: Layer) {
    const next = draftName.trim()
    setEditingId(null)
    if (!next || next === layer.name || busy) return
    onRename?.(layer.id, next.slice(0, 64))
  }

  return (
    <div className="space-y-2.5 select-none">
      {/* 拆层选项：勾选后顶栏那一下会带上 include_text */}
      <div className="flex items-center justify-between border-b border-soft pb-1.5">
        <span className="text-xs text-muted">拆层选项</span>
        <Checkbox
          checked={splitIncludeText}
          onChange={(event) => onSplitIncludeTextChange?.(event.target.checked)}
          className="text-xs text-ink-600"
        >
          同时拆出文字
        </Checkbox>
      </div>

      {/* 图层列表卡片 */}
      {layers.length === 0 ? (
        <p className="text-muted m-0 text-xs py-2 text-center">暂无图层</p>
      ) : (
        <div className="space-y-1">
          {layers.map((layer) => {
            const active = layer.id === doc.active_layer_id
            const selected = layer.id === selectedId
            const editing = editingId === layer.id

            return (
              /* 外层是普通 div，不是 role="button"：
                 button 角色的子元素是 presentational —— 读屏会吞掉里面动作按钮。 */
              <div
                key={layer.id}
                className={`group flex h-11 items-center gap-1.5 rounded-lg border px-2 transition-all duration-150 ${
                  selected
                    ? 'border-brand-400 bg-brand-soft/70 shadow-2xs'
                    : active
                      ? 'border-brand-200 bg-brand-soft/30'
                      : 'border-line/80 bg-paper hover:border-line-strong hover:bg-canvas/80'
                }`}
              >
                {editing ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="h-7 w-7 rounded bg-dark border border-ink-800 flex items-center justify-center shrink-0 text-ink-300 text-xs">
                      {TYPE_ICON[layer.type]}
                    </span>
                    <input
                      autoFocus
                      value={draftName}
                      maxLength={64}
                      aria-label="重命名图层"
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={() => commitRename(layer)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') setEditingId(null)
                      }}
                      className="min-w-0 flex-1 rounded border border-brand-400 bg-paper px-1.5 py-0.5 text-xs text-ink-800 outline-none select-text"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelect?.(layer.id)}
                    onDoubleClick={() => startRename(layer)}
                    aria-pressed={selected}
                    aria-label={`选中图层 ${layer.name}${active ? '（当前图）' : ''}`}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 bg-transparent text-left"
                  >
                    {/* 图层微缩图/图标占位 */}
                    <span className="h-7 w-7 rounded bg-dark border border-ink-800 flex items-center justify-center shrink-0 text-ink-300 text-xs">
                      {TYPE_ICON[layer.type]}
                    </span>

                    <span className="flex min-w-0 flex-1 flex-col justify-center">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-medium ${layer.visible ? 'text-ink-800' : 'text-muted line-through'}`}
                          title={`${layer.name}（双击可改名）`}
                        >
                          {layer.name}
                        </span>
                        {layer.locked && (
                          <span className="font-mono text-xs text-muted">已锁定</span>
                        )}
                      </span>
                      {layer.crop && (
                        <span className="text-muted text-xs leading-tight">已裁剪</span>
                      )}
                    </span>

                    <span className="text-muted w-8 shrink-0 text-right text-xs tabular-nums font-mono">
                      {Math.round(layer.opacity * 100)}%
                    </span>
                  </button>
                )}

                {layer.type === 'text' && onEditText && !editing && (
                  <Tooltip title="编辑文字">
                    <Button
                      size="small"
                      type="text"
                      icon={<EditOutlined />}
                      disabled={busy}
                      aria-label={`编辑文字 ${layer.name}`}
                      className="h-6! w-6! shrink-0 text-ink-500 hover:text-ink-800"
                      onClick={(event) => {
                        event.stopPropagation()
                        onEditText(layer.id)
                      }}
                    />
                  </Tooltip>
                )}

                {layer.type === 'image' && !layer.visible && !editing && (
                  <Tooltip title="设为当前图">
                    <Button
                      size="small"
                      type="text"
                      icon={<StarOutlined />}
                      disabled={busy}
                      aria-label={`将 ${layer.name} 设为当前图`}
                      className="h-6! w-6! shrink-0 text-warn-500"
                      onClick={(event) => {
                        event.stopPropagation()
                        onSwitchCurrent(layer.id)
                      }}
                    />
                  </Tooltip>
                )}

                {!editing && (
                  <Tooltip title={layer.visible ? '隐藏' : '显示'}>
                    <Button
                      size="small"
                      type="text"
                      icon={layer.visible ? <EyeOutlined className="text-ink-500" /> : <EyeInvisibleOutlined className="text-ink-300" />}
                      disabled={busy}
                      aria-label={`${layer.visible ? '隐藏' : '显示'} ${layer.name}`}
                      className="h-6! w-6! shrink-0"
                      onClick={(event) => {
                        event.stopPropagation()
                        onToggleVisible(layer.id, !layer.visible)
                      }}
                    />
                  </Tooltip>
                )}

                {onDelete && !editing && (
                  <Tooltip title={canDelete ? '删除图层 (Delete)' : '至少保留一个图层'}>
                    <Button
                      size="small"
                      type="text"
                      icon={<DeleteOutlined />}
                      disabled={busy || !canDelete}
                      aria-label={`删除图层 ${layer.name}`}
                      className="h-6! w-6! shrink-0 text-ink-400 hover:text-danger-600! disabled:opacity-30"
                      onClick={(event) => {
                        event.stopPropagation()
                        onDelete(layer.id)
                      }}
                    />
                  </Tooltip>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

