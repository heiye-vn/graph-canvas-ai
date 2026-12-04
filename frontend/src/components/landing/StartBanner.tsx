import { Link } from 'react-router-dom'
import { Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'

import { APP_TAGLINE } from '@/lib/brand'
import { useAuthStore } from '@/stores/authStore'

export default function StartBanner() {
  const { user } = useAuthStore()

  return (
    <section className="mx-auto max-w-6xl px-8 py-14">
      <div className="rounded-card bg-dark relative overflow-hidden px-8 py-10 shadow-card">
        <span className="bg-accent absolute -right-8 -top-8 size-32 rounded-full opacity-20" />

        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <h2 className="text-xl font-medium text-paper">现在就把那句话变成图</h2>
            <p className="mt-1.5 text-sm text-paper/70">{APP_TAGLINE}</p>
          </div>

          {/* 深色区块上的 CTA 仍用品牌蓝。
              以前这里套 accentTheme 换成粉色，但白字在 #ec4899 上只有 3.53:1（AA 要 4.5），
              而且粉色是点缀色 —— 全站唯一的主 CTA 换成粉色会让落地页和登录页像两个产品。
              蓝色 #2563eb 对白字是 5.17:1，在深色底上也够跳。 */}
          <Link to={user ? '/create' : '/login'}>
            <Button type="primary">
              {user ? '打开工作台' : '免费开始'}
              <ArrowRightOutlined />
            </Button>
          </Link>
        </div>
      </div>
    </section>
  )
}
