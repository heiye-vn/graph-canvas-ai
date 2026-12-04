/**
 * 工作台外壳：左侧导航 + 右侧 Outlet（对齐现代专业设计工具标准）。
 *
 * ## 展开为什么是「推开」而不是「盖住」
 *
 * 以前 `<nav>` 只占 `w-14`（56px），里面那块面板是 `absolute`，悬停时自己长到
 * `w-48`（192px）—— 于是它**盖在 `<main>` 上**：实测 `<main>` 的左缘仍在 x=56，
 * 页面标题在 x=168，展开后被导航面板压掉一半。收起时又会突然弹回来。
 *
 * 现在 `<nav>` 自己就是那条会变宽的轨道：展开时它的宽度从 56px 长到 192px，
 * 同一行的 `<main>` 作为 flex 兄弟被**推着走**，永远不会被盖住。
 *
 * ## 展开的触发条件
 *
 * 悬停（`hover`）**或**键盘聚焦（`focus-within`）。只写 hover 的话，键盘用户 Tab
 * 进来时导航仍是收起态，标签文字不可见，看不出自己站在哪一项。
 *
 * 展开态还带 `shadow-lg` 与 `border-r`：轨道变宽时把边界画清楚，
 * 否则展开后导航与内容之间只有一条 1px 的线，两个区域会糊在一起。
 *
 * ## 状态存在哪里
 *
 * 展开与否是**瞬时交互状态**，不落存储：刷新后回到收起态。
 * 真正值得记住的是「用户上次停在哪个页面」——那是路由自己的职责。
 */

import {
  AppstoreOutlined,
  BarChartOutlined,
  EditOutlined,
  ExportOutlined,
  HistoryOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { Avatar, Button } from 'antd'
import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'

import BrandMark from '@/components/BrandMark'
import GlobalTaskFloating from '@/components/GlobalTaskFloating'
import { useAuthStore } from '@/stores/authStore'

/**
 * 导航项。
 *
 * 「任务」和「导出」以前只有页面内的入口：刷新之后想回到上次生成只能靠浏览器后退，
 * 想导出物料得先打开某个编辑会话。这两项都设计成可独立使用的页面（候选页有
 * 完整任务流，导出页自带会话切换），所以在导航里给它们固定落点。
 */
const NAV_ITEMS: { to: string; label: string; icon: ReactNode; hint: string }[] = [
  { to: '/create', label: '创作', icon: <PlusOutlined />, hint: '文生图与上传' },
  { to: '/candidates', label: '任务', icon: <HistoryOutlined />, hint: '全部生成任务' },
  { to: '/assets', label: '素材', icon: <AppstoreOutlined />, hint: '素材库' },
  { to: '/editor', label: '编辑', icon: <EditOutlined />, hint: '多图层精修' },
  { to: '/export', label: '导出', icon: <ExportOutlined />, hint: '导出投放尺寸物料' },
  { to: '/metrics', label: '数据', icon: <BarChartOutlined />, hint: '使用概览' },
]

/** 收起态宽度。`usePanelWidth` 里的 NAV_WIDTH 必须与这里一致（见该文件注释）。 */
const NAV_COLLAPSED = 'w-14'
const NAV_EXPANDED = 'w-48'

export default function WorkbenchLayout() {
  const navigate = useNavigate()
  const { user, signOut } = useAuthStore()
  // 展开态自己存一份 state，而不是纯 CSS hover：
  // 纯 CSS 只能改样式，改不了无障碍语义（收起时标签文字是 opacity-0，读屏仍会念、
  // 键盘 Tab 仍会停在看不见的链接上）。
  //
  // 悬停与聚焦**分开记**，展开 = 两者任一成立。
  // 只用一个布尔值的话：键盘用户 Tab 进导航（聚焦展开）后手一动鼠标离开，
  // 导航就收起了 —— 焦点明明还在里面，标签文字却消失，看不出自己站在哪一项。
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const expanded = hovered || focused

  return (
    <div className="flex h-full overflow-hidden bg-soft text-dark">
      {/*
        轨道本身变宽 → <main> 被推开，而不是被盖住。

        展开时给 z-30 + shadow-lg：轨道压在内容之上只是为了让阴影落在内容上，
        几何上并不遮挡 —— <main> 的左缘始终等于 <nav> 的右缘。
      */}
      <nav
        aria-label="工作台导航"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          // 焦点还在导航内部（Tab 到下一个导航项）就不算失焦
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
        }}
        className={`group relative z-30 flex shrink-0 flex-col overflow-hidden border-r border-line bg-paper py-3.5 select-none transition-[width,box-shadow] duration-200 ${
          expanded ? `${NAV_EXPANDED} shadow-lg` : NAV_COLLAPSED
        }`}
      >
        <div className="mb-5 flex items-center px-3">
          <Link to="/create" className="flex items-center overflow-hidden" title="Graph Canvas AI">
            <BrandMark responsive />
          </Link>
        </div>

        <ul className="flex flex-1 flex-col gap-1 px-2 m-0 p-0 list-none">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                title={`${item.label} · ${item.hint}`}
                aria-label={item.label}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-soft text-brand shadow-2xs'
                      : 'text-ink-500 hover:bg-soft hover:text-dark'
                  }`
                }
              >
                <span className="flex w-5 shrink-0 justify-center text-base">{item.icon}</span>
                <span
                  className={`truncate font-medium transition-opacity duration-200 ${
                    expanded ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  {item.label}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="mt-2 border-t border-soft px-2 pt-2.5">
          <Button
            type="text"
            title={user ? `${user.email} · 退出登录` : '退出登录'}
            aria-label="退出登录"
            onClick={() => {
              signOut()
              navigate('/login', { replace: true })
            }}
            className="h-auto! w-full! gap-2.5! px-2! py-2! flex! items-center! justify-start! rounded-md!"
          >
            <Avatar
              size={22}
              className="bg-brand-100! text-brand-strong! shrink-0 text-xs font-bold"
            >
              {(user?.email ?? '?').slice(0, 1).toUpperCase()}
            </Avatar>
            <span
              className={`truncate text-xs text-ink-600 transition-opacity duration-200 ${
                expanded ? 'opacity-100' : 'opacity-0'
              }`}
            >
              退出登录
            </span>
          </Button>
        </div>
      </nav>

      <main className="min-w-0 flex-1 overflow-auto bg-soft">
        <Outlet />
        <GlobalTaskFloating />
      </main>
    </div>
  )
}
