import { DELIVERY_STEPS } from '@/lib/marketing'

/** 四步交付：横向轻盈步进流，去掉厚重灰盒，突出从构想到上架的清晰节奏。 */
export default function DeliverySteps() {
  return (
    <section
      id="workflow"
      className="border-line bg-paper scroll-mt-20 border-y py-16 lg:py-20"
    >
      <div className="mx-auto max-w-[1340px] px-6 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-brand text-xs font-semibold tracking-wider uppercase">
              交付流程
            </p>
            <h2 className="text-ink mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              四步交付，直接上店
            </h2>
          </div>
          <p className="text-muted max-w-md text-sm">
            从输入一句自然语言到拿到全套投放尺寸，每一步都在同一画布内顺畅衔接。
          </p>
        </div>

        <ol className="relative mt-12 grid list-none gap-8 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {/* 桌面端贯穿四步的微细连接线 */}
          <div
            aria-hidden="true"
            className="bg-line pointer-events-none absolute top-4 right-12 left-12 hidden h-px lg:block"
          />

          {DELIVERY_STEPS.map((step) => (
            <li key={step.index} className="relative flex flex-col">
              <div className="flex items-center gap-3">
                <span className="border-brand-200 bg-brand-soft text-brand-strong relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-semibold">
                  {step.index}
                </span>
                <span className="bg-line h-px flex-1 lg:hidden" aria-hidden="true" />
              </div>

              <h3 className="text-ink mt-4 text-base font-semibold tracking-tight">
                {step.title}
              </h3>
              <p className="text-muted mt-1.5 text-sm leading-relaxed">
                {step.hint}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
