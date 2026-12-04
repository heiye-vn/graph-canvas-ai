/**
 * 素材卡 —— 创作页历史素材 / 素材库 / 候选页共用一份。
 *
 * 现代化视觉重构：悬停浮层操作、深邃装裱边框、精致尺寸标签。
 */

import { Popconfirm, Tag, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, ExportOutlined, LoadingOutlined } from '@ant-design/icons'

import { assetThumbSrc } from '@/api/assets'

export interface AssetCardAsset {
  id: string
  url: string
  /** 缩略图（可选）：有就用它，避免卡片直接拉原图 */
  thumb_url?: string | null
  width: number | null
  height: number | null
  /** image / export / mask —— 决定右上角的来源徽标 */
  kind?: string
}

export default function AssetCard({
  asset,
  onDelete,
  onEdit,
  editLoading = false,
  pending = false,
}: {
  asset: AssetCardAsset
  onDelete?: () => void
  onEdit?: () => void
  /** 「编辑」正在创建会话：按钮转圈并禁用，防止连点开出多个会话 */
  editLoading?: boolean
  pending?: boolean
}) {
  const dimension =
    asset.width && asset.height ? `${asset.width} × ${asset.height}` : '未知尺寸'

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-paper shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-line-strong">
      {/* 图像展示区 */}
      <div className="relative h-40 w-full overflow-hidden bg-dark/90">
        <img
          src={assetThumbSrc(asset)}
          alt=""
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
          decoding="async"
        />

        {/* 来源徽标：投放尺寸与遮罩是中间产物，不该和作品长得一模一样 */}
        {asset.kind === 'export' && (
          <span className="absolute right-2 top-2 rounded-full bg-paper/90 px-2 py-0.5 text-xs font-medium text-ink-700 shadow-sm">
            投放尺寸
          </span>
        )}
        {asset.kind === 'mask' && (
          <span className="absolute right-2 top-2 rounded-full bg-warn-100/95 px-2 py-0.5 text-xs font-medium text-warn-800 shadow-sm">
            选区遮罩
          </span>
        )}

        {/* 悬停浮层快捷操作。
            group-focus-within 是必须的：只有 group-hover 的话，按钮虽然能 Tab 到，
            但浮层是 opacity-0 —— 键盘用户看不到自己聚焦在哪个操作上。
            focus-within 覆盖「Tab 进按钮」和「聚焦后激活」两种情况。 */}
        <div className="absolute inset-0 bg-scrim/40 opacity-0 backdrop-blur-[2px] transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center justify-center gap-2">
          {onEdit && (
            <Tooltip title="进入工作台精修">
              <button
                type="button"
                onClick={onEdit}
                disabled={editLoading}
                aria-busy={editLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand text-paper text-xs font-medium shadow-md hover:bg-brand-strong cursor-pointer transition-all disabled:cursor-wait disabled:opacity-70"
              >
                {editLoading ? <LoadingOutlined /> : <EditOutlined />}
                <span>编辑</span>
              </button>
            </Tooltip>
          )}
          <Tooltip title="在新标签页看大图">
            <a
              href={asset.url}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-md bg-paper/90 text-ink-700 hover:text-scrim hover:bg-paper text-xs shadow-md transition-all"
            >
              <ExportOutlined />
            </a>
          </Tooltip>
        </div>

        {pending && (
          <div className="absolute top-2 left-2">
            <Tag variant="filled" color="processing" className="m-0 text-xs">
              刚刚生成
            </Tag>
          </div>
        )}
      </div>

      {/* 底部信息栏 */}
      <div className="flex items-center justify-between px-3 py-2 bg-paper">
        <span className="font-mono text-xs text-ink-500 tabular-nums">{dimension}</span>

        <div className="flex items-center gap-1">
          {onDelete && (
            <Popconfirm
              title="删除这张素材？"
              description="删除后将无法恢复。"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={onDelete}
            >
              <button
                type="button"
                className="p-1 text-muted hover:text-danger-600 rounded hover:bg-danger-50 transition-colors cursor-pointer"
                aria-label="删除素材"
              >
                <DeleteOutlined className="text-xs" />
              </button>
            </Popconfirm>
          )}
        </div>
      </div>
    </div>
  )
}

