import { Link } from 'react-router-dom'
import { Button } from 'antd'

import BrandMark from '@/components/BrandMark'
import { APP_NAME } from '@/lib/brand'
import { useAuthStore } from '@/stores/authStore'

/**
 * 页脚导航跟随登录态：已登录显示工作台入口，未登录显示创作/登录。
 */
export default function LandingFooter() {
  const { user } = useAuthStore()

  const links = user
    ? [
        { to: '/create', label: '创作' },
        { to: '/assets', label: '素材' },
        { to: '/editor', label: '编辑' },
      ]
    : [
        { to: '/create', label: '创作' },
        { to: '/login', label: '登录' },
      ]

  return (
    <footer className="border-line bg-paper border-t py-7">
      <div className="mx-auto flex max-w-[1340px] flex-wrap items-center justify-between gap-4 px-6 lg:px-10">
        <BrandMark />
        <p className="text-muted m-0 text-xs">
          © {new Date().getFullYear()} {APP_NAME} AI
        </p>
        <nav className="flex items-center gap-1" aria-label="页脚导航">
          {links.map((link) => (
            <Link key={link.to} to={link.to}>
              <Button type="link" size="small">
                {link.label}
              </Button>
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}
