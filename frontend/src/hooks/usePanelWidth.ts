/**
 * 编辑器侧栏拖拽调宽。
 *
 * 拖分隔条实时改宽度（min/max 夹取），松手才写 localStorage ——
 * 与「滑杆松手才提交」同一套意图采集哲学：拖动过程中的几十帧不该落存储。
 *
 * 键盘同样可调：分隔条是 role="separator" 且可聚焦，方向键按 16px 步进。
 * 只支持指针拖拽的话，键盘用户和精细调节都没有出路。
 *
 * ## 上限为什么随视口变
 *
 * 写死 440px 时，1512 宽的窗口两侧各拉到最宽，减去导航 56px 后中间画布只剩
 * 1512 − 56 − 880 = 576px（38%），违反 AGENTS.md「左右侧栏需控制合理宽度上限」。
 * 所以上限按**窗口可用宽度**算：`min(440, (innerWidth − 导航) × 0.24)`，
 * 1512 → 349px，两侧拉满画布仍有 1512 − 56 − 698 = 758px（50%）；
 * 1920 → 440px（上限不再增长），2560 同样 440px —— 多出来的宽度全部归画布。
 *
 * 用户拖出来的宽度按**比例**记进 localStorage，而不是像素值：窗口变窄时
 * 存过的 440px 会超出新上限，写死像素就得在 resize 时把它改掉（等于偷偷
 * 动用户的设置）；记比例的话按新上限换算回来，意图保留。
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const MIN_WIDTH = 264;
/** 侧栏能到的绝对上限（1920 及以上视口） */
const MAX_WIDTH = 440;
const DEFAULT_WIDTH = 304;
/** 方向键每次移动的像素；Shift 加速到 64px */
const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;
/** 工作台左侧导航栏的宽度（WorkbenchLayout 的 w-14） */
const NAV_WIDTH = 56;
/** 单侧栏最多占窗口可用宽度的比例 —— 两侧拉满时画布仍保有约一半 */
const MAX_PANEL_SHARE = 0.24;

/** 给定窗口宽度，返回单侧栏允许的最大宽度 */
export function panelMaxWidth(viewportWidth: number): number {
  const usable = viewportWidth - NAV_WIDTH;
  return Math.max(
    MIN_WIDTH,
    Math.min(MAX_WIDTH, Math.round(usable * MAX_PANEL_SHARE)),
  );
}

const clamp = (value: number, max: number) =>
  Math.min(max, Math.max(MIN_WIDTH, Math.round(value)));

function readStoredRatio(storageKey: string): number | null {
  const saved = Number(localStorage.getItem(storageKey));
  return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : null;
}

export function usePanelWidth(storageKey: string, side: "left" | "right") {
  // 窗口宽度只关心「够不够宽」，用 useSyncExternalStore 订阅 resize，
  // 首次渲染就能拿到真实值（useEffect 方案首帧是 DEFAULT_WIDTH，会闪一下）。
  const viewportWidth = useSyncExternalStore(
    subscribeToResize,
    () => window.innerWidth,
    () => DEFAULT_WIDTH + NAV_WIDTH,
  );
  const max = panelMaxWidth(viewportWidth);

  const [width, setWidth] = useState(() => {
    const ratio = readStoredRatio(storageKey);
    return ratio === null
      ? Math.min(DEFAULT_WIDTH, max)
      : clamp(ratio * max, max);
  });

  // 窗口变窄 → 上限下降 → 把宽度收回上限内。
  // 只在真的超出时收，不动上限以内的值：否则用户拖到 300px 的设置会被
  // 每一次 resize 悄悄改掉。
  useEffect(() => {
    setWidth((current) => (current > max ? max : current));
  }, [max]);

  const onHandlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const sign = side === "left" ? 1 : -1;
      let latest = startWidth;

      // 拖动期间全局接管光标与选区，路过 iframe/画布都不飘
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMove = (e: PointerEvent) => {
        latest = clamp(startWidth + sign * (e.clientX - startX), max);
        setWidth(latest);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        localStorage.setItem(storageKey, String(latest / max));
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [width, side, storageKey, max],
  );

  /**
   * 键盘调宽：←/→ 按步进改宽度，Home/End 跳到最小/最大。
   *
   * 方向与指针一致：左栏的分隔条在它右缘，往右拖是变宽，所以 → 是变宽；
   * 右栏相反。aria-valuenow 让读屏用户听到当前宽度。
   */
  const onHandleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
      const grow = side === "left" ? "ArrowRight" : "ArrowLeft";
      const shrink = side === "left" ? "ArrowLeft" : "ArrowRight";

      let next: number | null = null;
      if (event.key === grow) next = width + step;
      else if (event.key === shrink) next = width - step;
      else if (event.key === "Home") next = MIN_WIDTH;
      else if (event.key === "End") next = max;
      if (next === null) return;

      event.preventDefault();
      const clamped = clamp(next, max);
      setWidth(clamped);
      localStorage.setItem(storageKey, String(clamped / max));
    },
    [width, side, storageKey, max],
  );

  return {
    width,
    onHandlePointerDown,
    onHandleKeyDown,
    min: MIN_WIDTH,
    max,
  };
}

/** resize 的订阅函数提到模块级，保持引用稳定（useSyncExternalStore 要求） */
function subscribeToResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
