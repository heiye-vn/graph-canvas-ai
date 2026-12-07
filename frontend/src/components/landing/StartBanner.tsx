import { Link } from 'react-router-dom'
import { Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'

import { APP_TAGLINE } from '@/lib/brand'
import { useAuthStore } from '@/stores/authStore'

const BANNER_THUMBS = [
  { src: '/landing/hero-serum.webp', alt: '美妆精华瓶成品预览' },
  { src: '/landing/edit-after.webp', alt: '暖沙洞石棚拍成品预览' },
  { src: '/landing/hero-breakfast.webp', alt: '中式早餐氛围图预览' },
]

export default function StartBanner() {
  const { user } = useAuthStore()

  return (
    <section className="bg-canvas py-16 lg:py-20">
      <div className="mx-auto max-w-[1340px] px-6 lg:px-10">
        <div className="landing-stage-dots border-stage-border relative overflow-hidden rounded-2xl border px-8 py-12 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.5)] sm:px-12 lg:py-14">
          {/* 克制的品牌蓝柔光 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 -left-20 size-[360px] rounded-full opacity-25"
            style={{ background: 'radial-gradient(circle, #2563eb 0%, transparent 70%)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -bottom-32 size-[380px] rounded-full opacity-20"
            style={{ background: 'radial-gradient(circle, #6366f1 0%, transparent 70%)' }}
          />

          <div className="relative flex flex-wrap items-center justify-between gap-8">
            <div className="max-w-xl">
              <p className="text-brand-300 text-xs font-medium tracking-wider uppercase">
                立即体验画布工作台
              </p>
              <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                现在就把那句话变成可上架的大片
              </h2>
              <p className="text-stage-muted mt-2 text-sm sm:text-[15px]">
                {APP_TAGLINE}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link to={user ? '/create' : '/login'}>
                  <Button
                    type="primary"
                    size="large"
                    icon={<ArrowRightOutlined />}
                    iconPosition="end"
                  >
                    {user ? '打开工作台' : '免费开始创作'}
                  </Button>
                </Link>
              </div>
            </div>

            {/* 右侧克制的商业成品缩略叠片装饰 */}
            <div
              aria-hidden="true"
              className="hidden items-center gap-3 md:flex"
            >
              {BANNER_THUMBS.map((thumb, idx) => (
                <div
                  key={thumb.src}
                  className={`overflow-hidden rounded-xl border border-white/15 bg-black/30 shadow-lg ${
                    idx === 1 ? 'size-28 -translate-y-2' : 'size-24 opacity-90'
                  }`}
                >
                  <img
                    src={thumb.src}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
