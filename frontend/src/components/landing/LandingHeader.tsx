import { Link } from 'react-router-dom'
import { Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'

import BrandMark from '@/components/BrandMark'
import { useAuthStore } from '@/stores/authStore'

const NAV_ANCHORS = [
  { href: '#capabilities', label: '核心能力' },
  { href: '#workflow', label: '交付流程' },
]

/** 落地页顶栏：左品牌、中轻量锚点导航、右登录态入口（已登录直接进工作台）。 */
export default function LandingHeader() {
  const { user } = useAuthStore()

  return (
    <header className="bg-paper/85 border-line/80 sticky top-0 z-40 border-b backdrop-blur-md">
      <div className="mx-auto flex max-w-[1340px] items-center justify-between px-6 py-3 lg:px-10">
        <Link to="/" aria-label="回到首页" className="shrink-0">
          <BrandMark />
        </Link>

        <nav className="hidden items-center gap-7 md:flex" aria-label="页面导航">
          {NAV_ANCHORS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-muted hover:text-ink text-sm font-medium transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          {user ? (
            <Link to="/create">
              <Button type="primary" icon={<ArrowRightOutlined />} iconPosition="end">
                进入工作台
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login">
                <Button type="text" className="text-ink!">
                  登录
                </Button>
              </Link>
              <Link to="/login">
                <Button type="primary">免费开始</Button>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
