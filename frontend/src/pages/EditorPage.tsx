/**
 * 编辑工作台（M5.5 起为三栏外壳，M11 起工具条按能力驱动渲染）。
 *
 *   顶栏：标题 / 主工具条 / 撤销重做 / 对比 / 缩放 / 导出 / 图层
 *   左：对话面板        中：画布 + 候选图条        右：图层 / 变换 / 工具 / 属性 / 编辑记录
 *
 * 五条原则在这里落地：
 *   1. **session id 在 URL 上** —— 刷新重建、分享直达都靠它
 *   2. **文档是唯一真相源** —— 画布和所有面板都只是它的投影
 *   3. **所有改动都走工具入口** —— 直接改文档的那条路径不写历史，
 *      用户会发现「有些操作退不回去」
 *   4. **改动一律用服务端返回的 session 覆盖缓存** —— 新图层 id、服务端补的
 *      默认值都在那份响应里，本地推导迟早漏点什么
 *   5. **视图状态（缩放 / 选中 / 裁剪框 / 调色预览）不进文档** ——
 *      它们不该产生撤销记录
 *
 * 画布上的手势（拖动 / 缩放 / 旋转 / 裁剪框）只是**采集意图**：
 * 松手后统一走 `transform_layer` / `crop_layer` 写文档，一次手势一条历史。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Button,
  Popover,
  Result,
  Skeleton,
  Slider,
} from "antd";
import { ClearOutlined } from "@ant-design/icons";

import {
  clearSelection,
  createSelection,
  getSession,
  getSelection,
} from "@/api/sessions";
import type { SessionOut } from "@/api/sessions";
import { ApiError } from "@/api/client";
import { invokeTool, listTools } from "@/api/tools";
import { getHistory, redoStep, undoStep } from "@/api/history";
import { cancelRun } from "@/api/runs";
import AdjustPanel from "@/components/editor/AdjustPanel";
import CandidateStrip from "@/components/editor/CandidateStrip";
import CanvasStage, { exportDocumentPng } from "@/components/editor/CanvasStage";
import type {
  CropBox,
  SelectionMode,
  TransformPatch,
} from "@/components/editor/CanvasStage";
import ChatPanel from "@/components/editor/ChatPanel";
import EditorToolbar from "@/components/editor/EditorToolbar";
import type { CropRatio, ToolbarAction } from "@/components/editor/EditorToolbar";
import HistoryPanel from "@/components/editor/HistoryPanel";
import LayerPanel from "@/components/editor/LayerPanel";
import TextStylePanel from "@/components/editor/TextStylePanel";
import ToolPanel from "@/components/editor/ToolPanel";
import TransformPanel from "@/components/editor/TransformPanel";
import { RunProgress } from "@/components/RunProgress";
import { useLoadedImages } from "@/components/editor/useLoadedImages";
import { usePanelWidth } from "@/hooks/usePanelWidth";
import { isStreamInterrupted, useRunStream } from "@/hooks/useRunStream";
import type { Adjustments, Layer } from "@/domain/layerDoc";
import {
  referencedAssetIds,
  topmostVisibleImageLayer,
} from "@/domain/layerDoc";

const ZOOM_STEP = 0.1;
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;

/** 比例 → 宽高比。null = 自由。 */
const CROP_RATIOS: Record<CropRatio, number | null> = {
  free: null,
  "1:1": 1,
  "4:5": 4 / 5,
  "9:16": 9 / 16,
  "16:9": 16 / 9,
};

/**
 * 这些排队工具在 worker 里**自己改文档**并落撤销栈
 * （拆层、去背景、换背景、扩图、超分），完成后前端只需重新拉会话 ——
 * 再走 add_image_layer 会把结果又叠一层。
 */
const DOCUMENT_QUEUED_TOOLS = new Set([
  "split_layers",
  "remove_background",
  "replace_background",
  "expand_canvas",
  "upscale_image",
  "edit_image",
  "erase_region",
  "replace_region",
]);

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/** 画布舞台低于这个宽度就提示用户腾空间（AGENTS.md：1512 下画布可见区要充足） */
const STAGE_MIN_WIDTH = 520;

export default function EditorPage() {
  const { sessionId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  /**
   * 会话加载失败要分两类：
   *   · 404（会话不存在 / 不属于当前账号）—— 重试多少次都一样，直接告诉用户
   *   · 5xx / 网络断开 —— 多数是后端重启或抖动，值得重试 2 次
   *
   * 以前写死 `retry: false` 且不管什么错都渲染成「找不到这个编辑会话」：
   * 后端重启时用户被告知工程不存在，可能误以为丢了而去删会话。
   * 401 不重试：令牌失效时 client 已经清了 token，再打一次只会再 401。
   */
  const session = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => getSession(sessionId),
    enabled: Boolean(sessionId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status < 500) return false;
      return failureCount < 2;
    },
  });
  const tools = useQuery({ queryKey: ["tools"], queryFn: listTools });
  const history = useQuery({
    queryKey: ["history", sessionId],
    queryFn: () => getHistory(sessionId),
    enabled: Boolean(sessionId),
    retry: false,
  });

  /**
   * 文档写入进行中：任何工具调用或撤销/重做在飞都算。
   *
   * 后端用 `SELECT … FOR UPDATE` 把并发写串行化了，所以并发不会写坏数据；
   * 坏的是**顺序** —— 拖完图层立刻按 Ctrl+Z，撤销的是「上一步」，拖动结果随后
   * 才落库，用户看到的是「撤销没反应，再按一次又跳两步」。所以前端必须在
   * 同一份状态上把住入口，而不是让三处各自的 isPending 互不知情。
   */
  const [historyBusy, setHistoryBusy] = useState(false);

  /**
   * 面板上任何改动都从这里走。
   *
   * 成功后用服务端返回的 session 覆盖缓存（而不是本地算一份）：
   * 图层的新 id、服务端补的默认值都在那份响应里，本地推导迟早漏点什么。
   */
  const runTool = useMutation({
    mutationFn: ({
      name,
      params,
    }: {
      name: string;
      params: Record<string, unknown>;
    }) => invokeTool(name, sessionId, params),
    onSuccess: (result) => {
      queryClient.setQueryData(["session", sessionId], result.session);
      void queryClient.invalidateQueries({ queryKey: ["history", sessionId] });
      // 新增文字层后自动选中该层，方便立即在画布拖动或于右侧改文案/颜色
      if (result.tool === "add_text_layer" && result.session.doc.active_layer_id) {
        setSelectedLayerId(result.session.doc.active_layer_id);
        setLayersOpen(true);
        setPanel(null);
      }
      // 排队型工具：立即切到进度流，生成完自动采用
      if (result.run_id) setActiveRun({ id: result.run_id, tool: result.tool });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
    },
  });

  // ---- 视图状态（刻意不进文档：它们不产生撤销记录） ----
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [toolName, setToolName] = useState<string | null>(null);
  const [panel, setPanel] = useState<"adjust" | "tool" | null>(null);
  const [layersOpen, setLayersOpen] = useState(true);
  const [zoom, setZoom] = useState<number | null>(null); // null = 适应容器
  const [currentScale, setCurrentScale] = useState(0);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("off");
  const [brushRadius, setBrushRadius] = useState(0.03);
  const [activeRun, setActiveRun] = useState<{
    id: string;
    tool: string;
  } | null>(null);
  // 对比模式：临时隐藏最上层的图像层，看编辑前的样子（视图状态，不进文档）
  const [compare, setCompare] = useState(false);
  // 裁剪模式：画布上拉框，确定后才写文档
  const [cropping, setCropping] = useState(false);
  const [cropBox, setCropBox] = useState<CropBox | null>(null);
  const [cropRatio, setCropRatio] = useState<CropRatio>("free");
  // 调色预览：只改画布渲染，应用才落文档
  const [adjustPreview, setAdjustPreview] = useState<{
    layerId: string;
    persistedKey: string;
    adjustments: Adjustments;
  } | null>(null);
  // 拆层选项：勾上后顶栏那一下会带上 include_text
  const [splitIncludeText, setSplitIncludeText] = useState(false);
  // 排队任务浮层：默认展开，可收成一个小胶囊（不挡画面）
  const [runCardOpen, setRunCardOpen] = useState(true);
  // 用户主动取消的标记：同一终态要区分「失败」和「我点的取消」
  const manualCancel = useRef(false);
  // 左右栏拖拽/键盘调宽（松手或按键才写 localStorage）。
  // 上限随窗口宽度变（见 usePanelWidth），所以 max 要从 hook 取，不能写死 440。
  const {
    width: leftPanelWidth,
    onHandlePointerDown: onLeftPanelDrag,
    onHandleKeyDown: onLeftPanelKey,
    min: leftPanelMin,
    max: leftPanelMax,
  } = usePanelWidth("editor:leftPanelWidth", "left");
  const {
    width: rightPanelWidth,
    onHandlePointerDown: onRightPanelDrag,
    onHandleKeyDown: onRightPanelKey,
    min: rightPanelMin,
    max: rightPanelMax,
  } = usePanelWidth("editor:rightPanelWidth", "right");
  /**
   * 窄屏兜底：看**画布舞台实际剩多宽**，而不是 window.innerWidth。
   *
   * 两者不等价：用户把侧栏拖到最宽、或窗口缩到一半以下时，窗口宽度可能还
   * 远大于阈值，画布却已经被挤没了。ResizeObserver 直接量舞台容器，量到的
   * 就是用户眼睛看到的那个宽度。
   */
  const [stageWidth, setStageWidth] = useState<number | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setStageWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const narrowScreen = stageWidth !== null && stageWidth < STAGE_MIN_WIDTH;
  // 关闭后不永久失效：宽度回到够用就重新武装，下次再变窄还会提示
  const [narrowDismissedAt, setNarrowDismissedAt] = useState<number | null>(
    null,
  );
  const narrowDismissed =
    narrowDismissedAt !== null && stageWidth === narrowDismissedAt;

  const data = session.data as SessionOut | undefined;
  const revision = data?.revision ?? null;

  /**
   * 当前选区。queryKey 带 revision：文档一变（工具/撤销/重做）整个查询
   * 自动失效重取，过期选区后端返回 null，overlay 无感消失 ——
   * 「改图后旧选区自动失效」（DoD ③）在前端的表现就是这个键。
   */
  const selection = useQuery({
    queryKey: ["selection", sessionId, revision],
    queryFn: () => getSelection(sessionId),
    enabled: Boolean(sessionId) && revision !== null,
  });

  const updateSelection = useMutation({
    mutationFn: (payload: Parameters<typeof createSelection>[1]) =>
      createSelection(sessionId, payload),
    onSuccess: (result) => {
      queryClient.setQueryData(["selection", sessionId, revision], result);
    },
    onError: () => {
      // 409 = 画布已变：丢本地状态，让用户重新选
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      void queryClient.invalidateQueries({
        queryKey: ["selection", sessionId],
      });
    },
  });

  const removeSelection = useMutation({
    mutationFn: () => clearSelection(sessionId),
    onSuccess: () => {
      queryClient.setQueryData(["selection", sessionId, revision], null);
    },
  });

  // ---- 撤销 / 重做（顶栏与编辑记录面板共用同一份缓存） ----
  function adoptHistory(result: {
    session: SessionOut;
    can_undo: boolean;
    can_redo: boolean;
    seq: number;
  }) {
    queryClient.setQueryData(["session", sessionId], result.session);
    void queryClient.invalidateQueries({ queryKey: ["history", sessionId] });
    void queryClient.invalidateQueries({ queryKey: ["selection", sessionId] });
  }

  /**
   * 撤销/重做：顶栏、编辑记录面板、快捷键**共用这一份** mutation。
   *
   * 以前 HistoryPanel 自带一套独立的 useMutation：两处的 isPending 互不可见，
   * 面板里点一次撤销、同时按 Ctrl+Z，两条请求一前一后飞出去 = 一次退两步。
   */
  const timeTravel = useMutation({
    mutationFn: (back: boolean) => (back ? undoStep(sessionId) : redoStep(sessionId)),
    onMutate: () => setHistoryBusy(true),
    onSuccess: adoptHistory,
    onSettled: () => setHistoryBusy(false),
  });
  const docBusy = runTool.isPending || historyBusy;

  /**
   * 撤销/重做快捷键：Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y ——
   * 顶栏 Tooltip 已经把它们标出去了，这里把承诺兑现。
   *
   * 输入框/文本域/contentEditable 聚焦时豁免：别把用户正在打的字撤了。
   * 裁剪/选区模式下同样生效（它们只动预览框，文档没动，可安全撤销）。
   */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        if (!history.data?.can_undo || docBusy) return;
        event.preventDefault();
        timeTravel.mutate(true);
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        if (!history.data?.can_redo || docBusy) return;
        event.preventDefault();
        timeTravel.mutate(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.data, docBusy]);

  // ---- 排队任务的进度流与自动采用 ----
  const runStream = useRunStream(activeRun?.id ?? null);
  /**
   * 流断了但任务还没到终态（熔断 / 401 / 后端 600s 断开重连失败）。
   *
   * 以前这里是个死路：status 停在 null，两个 effect 都不匹配，进度卡因为
   * `!runStream.closed` 消失得无影无踪 —— 用户以为图已经改好了，其实 worker
   * 可能还在跑。useRunStream 断流后已用 REST 兜过一次真实状态，这里只在
   * 「兜底也没拿到终态」时给出提示与重连入口。
   */
  const runInterrupted = Boolean(activeRun) && isStreamInterrupted(runStream);

  useEffect(() => {
    if (!activeRun || !runStream.closed || runStream.status !== "succeeded")
      return;

    // worker 已改文档的排队工具：重新拉会话/历史即可，绝不 add_image_layer
    if (DOCUMENT_QUEUED_TOOLS.has(activeRun.tool)) {
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      void queryClient.invalidateQueries({ queryKey: ["history", sessionId] });
      void queryClient.invalidateQueries({
        queryKey: ["selection", sessionId],
      });
      message.success(
        activeRun.tool === "split_layers"
          ? "拆层完成，画布已重建为 背景/主体/文字 三层"
          : "处理完成，画布已更新（可撤销）",
      );
      setActiveRun(null);
      return;
    }

    // 其他任务只生成候选，不在前端猜测采用规则。
    setActiveRun(null);
  }, [activeRun, runStream, queryClient, sessionId]);

  /** 排队任务失败时别让卡片「默默消失」—— 用户会以为图已经改好了。 */
  useEffect(() => {
    if (!activeRun || !runStream.closed) return;
    if (runStream.status === "failed" || runStream.status === "cancelled") {
      // 用户自己点的取消不该报「处理失败」——两者都走 cancelled 终态
      if (manualCancel.current) {
        manualCancel.current = false;
        message.info("已取消，画布没有改动");
      } else {
        message.error(
          runStream.error
            ? `处理失败：${runStream.error}`
            : "处理失败或已取消，画布没有改动",
        );
      }
      setActiveRun(null);
    }
  }, [activeRun, runStream]);

  const queueRun = (runId: string, tool: string) => {
    setActiveRun({ id: runId, tool });
    setRunCardOpen(true);
  };

  /** 排队任务可能跑几分钟（Provider 最慢近 190s），必须给一个退出的口子。 */
  const cancelQueuedRun = useMutation({
    mutationFn: (id: string) => cancelRun(id),
    onError: (error: Error) => {
      manualCancel.current = false;
      message.error(error.message || "取消失败，请稍后重试");
    },
  });

  function cancelActiveRun() {
    if (!activeRun) return;
    // 先置标记再发请求：cancelled 帧可能比 HTTP 响应先到，反了就误报「处理失败」
    manualCancel.current = true;
    cancelQueuedRun.mutate(activeRun.id);
  }

  /** 进度卡标题：用工具的中文名，别只显示一个百分比 */
  const activeToolLabel = useMemo(
    () =>
      tools.data?.items.find((item) => item.name === activeRun?.tool)?.label ??
      null,
    [tools.data, activeRun?.tool],
  );

  /** 计划卡片里任何步骤落地后：文档/历史/选区都可能变了 */
  const onPlanChanged = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
    void queryClient.invalidateQueries({ queryKey: ["history", sessionId] });
    void queryClient.invalidateQueries({ queryKey: ["selection", sessionId] });
  }, [queryClient, sessionId]);

  // asset_id -> 预签名地址。必须 useMemo：useLoadedImages 靠引用变化去重
  const urlMap = useMemo(() => {
    if (!data) return {};
    const wanted = referencedAssetIds(data.doc);
    const map: Record<string, string> = {};
    for (const asset of data.assets) {
      if (wanted.includes(asset.id)) map[asset.id] = asset.url;
    }
    return map;
  }, [data]);

  const { images, pending, failed, reload } = useLoadedImages(urlMap);

  /**
   * 画布上「有图层但没有像素」的素材集合。
   *
   * 两种都要算：加载失败的，以及**文档引用了、服务端却没下发 URL 的**
   * （数据不一致时 `failed` 是空数组，光看它会让这层继续静默消失）。
   */
  const failedAssetIds = useMemo(() => {
    const ids = new Set(failed);
    if (data) {
      for (const assetId of referencedAssetIds(data.doc)) {
        if (!urlMap[assetId]) ids.add(assetId);
      }
    }
    return [...ids];
  }, [data, failed, urlMap]);

  /**
   * 素材图加载失败时自动换一批预签名重拉一次。
   *
   * 常见触发：会话闲置超过签名有效期、或对象存储瞬时 5xx。旧行为是失败即丢弃，
   * 画布上那层直接消失（拆层后「主体」不见就是这个表现）。以失败集合为 key，
   * 同一批失败只自愈一次，避免「失败 → invalidate → 还是失败」的死循环。
   */
  const healedFailures = useRef<string | null>(null);
  useEffect(() => {
    if (failed.length === 0) return;
    const key = [...failed].sort().join(",");
    if (healedFailures.current === key) return;
    healedFailures.current = key;
    void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
  }, [failed, queryClient, sessionId]);


  /**
   * 变换面板的作用对象。
   *
   * 用户没点过图层时默认跟「当前图」走（与工具的默认目标一致）；
   * 选中的图层被删掉后回落到当前图 —— 选中一个不存在的图层只会让面板全部失灵。
   */
  const selectedLayer: Layer | null = useMemo(() => {
    if (!data) return null;
    if (selectedLayerId) {
      const found = data.doc.layers.find(
        (layer) => layer.id === selectedLayerId,
      );
      if (found) return found;
    }
    return topmostVisibleImageLayer(data.doc) ?? null;
  }, [data, selectedLayerId]);

  const selectedAdjustmentsKey = JSON.stringify(selectedLayer?.adjustments);
  const previewAdjustments = panel === "adjust" && adjustPreview
    && adjustPreview.layerId === selectedLayer?.id
    && adjustPreview.persistedKey === selectedAdjustmentsKey
    ? adjustPreview : null;
  const onAdjustPreview = useCallback((adjustments: Adjustments | null) => {
    setAdjustPreview(adjustments && selectedLayer
      ? { layerId: selectedLayer.id, persistedKey: selectedAdjustmentsKey, adjustments }
      : null);
  }, [selectedLayer?.id, selectedAdjustmentsKey]);

  /** 画布上的变换框只认「真的点过」的图层，不回落到当前图。 */
  const transformLayerId = useMemo(() => {
    if (!data || !selectedLayerId) return null;
    return data.doc.layers.some((layer) => layer.id === selectedLayerId)
      ? selectedLayerId
      : null;
  }, [data, selectedLayerId]);

  /**
   * 对比模式的作用对象：最上层的可见图像层（通常是最近一次编辑的结果）。
   * ⚠️ 必须留在早退 return 之前的 hooks 区 —— hook 顺序在两次渲染之间
   * 不允许变化（React 会直接抛 Fatal Error）。
   */
  const topImageLayerId = useMemo(() => {
    const layers = data?.doc.layers;
    if (!layers) return null;
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.visible && layer.type === "image") return layer.id;
    }
    return null;
  }, [data]);
  // 对比的前提是「藏起最上层还能看到别的东西」：可见图像层 < 2 时无从比起
  const visibleImageLayerCount = useMemo(
    () =>
      (data?.doc.layers ?? []).filter((l) => l.visible && l.type === "image")
        .length,
    [data],
  );
  const canCompare = visibleImageLayerCount >= 2;
  useEffect(() => {
    if (compare && !canCompare) setCompare(false);
  }, [compare, canCompare]);
  const hiddenLayerIds = compare && topImageLayerId ? [topImageLayerId] : null;

  /**
   * 删除选中图层（统一走 remove_layer 进撤销栈），保护最后唯一图层不可删空画布。
   */
  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      if (!data || docBusy) return;
      if (data.doc.layers.length <= 1) {
        message.info("至少保留一个图层，无法删空画布");
        return;
      }
      const target = data.doc.layers.find((item) => item.id === layerId);
      runTool.mutate(
        { name: "remove_layer", params: { layer: layerId } },
        {
          onSuccess: () => {
            if (selectedLayerId === layerId) setSelectedLayerId(null);
            message.success(`已删除「${target?.name ?? "图层"}」，可按 Ctrl+Z 撤销`);
          },
        },
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, docBusy, selectedLayerId],
  );

  /**
   * 键盘 Delete / Backspace 删除当前明确选中的图层。
   * 聚焦输入框/文本域/下拉框或裁剪模式下豁免，防止打字按退格误删图层。
   */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (cropping || !transformLayerId || docBusy) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!data || data.doc.layers.length <= 1) return;
      event.preventDefault();
      handleDeleteLayer(transformLayerId);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [cropping, transformLayerId, docBusy, data, handleDeleteLayer]);

  /**
   * 裁剪模式的键盘：Esc 取消、Enter 确定。
   *
   * 目标豁免与撤销快捷键同款（INPUT / TEXTAREA / contentEditable 直接 return）：
   * 监听挂在 window 上，不豁免的话，用户在左栏对话框敲回车发消息会**同时**把画布裁掉
   * —— 一次写文档、落撤销栈的静默误操作。也不接 Shift+Enter：那是「换行」的肌肉记忆。
   *
   * 依赖里带上 cropBox / data：effect 闭包捕获的是本次渲染的 confirmCrop，
   * 不重建就会拿旧框去裁。
   */
  useEffect(() => {
    if (!cropping) return;
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Escape") {
        setCropping(false);
        setCropBox(null);
      } else if (event.key === "Enter" && !event.shiftKey && cropBox) {
        event.preventDefault();
        confirmCrop();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cropping, cropBox, data]);

  const availableTools = useMemo(
    () => new Set((tools.data?.items ?? []).map((item) => item.name)),
    [tools.data],
  );

  /**
   * 所有工具调用的唯一入口。写入进行中**直接丢弃**，而不是排队：
   * 排队会让「我按的撤销」在「我刚拖的图层」之后才执行，顺序还是反的；
   * 丢弃最坏只是这一步没生效，用户会再点一次。
   */
  const invoke = useCallback(
    (name: string, params: Record<string, unknown>) => {
      if (docBusy) return;
      runTool.mutate({ name, params });
    },
    // runTool.mutate 的引用在 react-query v5 里是稳定的；docBusy 必须是最新的
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docBusy],
  );

  /**
   * 高级工具面板的入口：多记一笔「这次是谁发起的」，好把结果说明/错误只回给那个面板。
   * 面板本身不再持有 mutation（理由见 ToolPanel 的 onInvoke 注释）。
   */
  const [panelFeedback, setPanelFeedback] = useState<{
    message: string | null;
    error: string | null;
  }>({ message: null, error: null });
  const invokeFromPanel = useCallback(
    (name: string, params: Record<string, unknown>) => {
      if (docBusy) return;
      setPanelFeedback({ message: null, error: null });
      runTool.mutate(
        { name, params },
        {
          onSuccess: (result) =>
            setPanelFeedback({ message: result.message, error: null }),
          onError: (error: Error) =>
            setPanelFeedback({ message: null, error: error.message }),
        },
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docBusy],
  );

  /** 只导出持久文档，编辑视图状态不参与 PNG。 */
  function exportPng() {
    if (!data) return;
    try {
      const link = document.createElement("a");
      link.href = exportDocumentPng(data.doc, images);
      link.download = `${data.title || "画布"}.png`;
      link.click();
    } catch (error) {
      message.error(`PNG 导出失败：${error instanceof Error ? error.message : "请重试"}`);
    }
  }

  function stepZoom(direction: 1 | -1) {
    const base = zoom ?? currentScale;
    if (!base) return;
    setZoom(
      Math.min(
        ZOOM_MAX,
        Math.max(
          ZOOM_MIN,
          Math.round((base + direction * ZOOM_STEP) * 100) / 100,
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- 画布手势

  /**
   * 拖动/缩放/旋转松手：一次手势 = 一条历史。
   *
   * 必须 useCallback：它作为 onTransform 传给 memo 过的 LayerNode。
   * 每次渲染新建函数的话 memo 的浅比较必然失败，笔刷涂抹时每个 mousemove
   * 都会让所有图层重渲染（#11）。
   */
  /** 选中图层：同样要稳定引用，理由见 handleTransform */
  const handleSelectLayer = useCallback((layerId: string | null) => {
    setSelectedLayerId(layerId);
  }, []);

  const handleTransform = useCallback(
    (layerId: string, patch: TransformPatch) => {
      invoke("transform_layer", { layer: layerId, ...patch });
    },
    [invoke],
  );

  /**
   * 进入裁剪：裁的是**画布**，不是某个图层。
   *
   * 初始框内缩 8%：贴着边缘起框的话，四个手柄里有两个在画布外，
   * 用户第一步就得先猜「能往里拖」。
   */
  function startCrop() {
    if (!data) return;
    const { width: W, height: H } = data.doc.canvas;
    const inset = Math.round(Math.min(W, H) * 0.08);
    setCropBox({
      x: inset,
      y: inset,
      width: Math.max(16, W - inset * 2),
      height: Math.max(16, H - inset * 2),
    });
    setCropRatio("free");
    setCropping(true);
    setSelectionMode("off");
    setPanel(null);
  }

  /** 切比例：以画布中心生成最大的内接矩形（比「保留当前框」更可预期）。 */
  function changeCropRatio(ratio: CropRatio) {
    setCropRatio(ratio);
    if (!data) return;
    const r = CROP_RATIOS[ratio];
    const { width: W, height: H } = data.doc.canvas;
    if (!r) {
      const inset = Math.round(Math.min(W, H) * 0.08);
      setCropBox({
        x: inset,
        y: inset,
        width: Math.max(16, W - inset * 2),
        height: Math.max(16, H - inset * 2),
      });
      return;
    }
    let width = W;
    let height = width / r;
    if (height > H) {
      height = H;
      width = height * r;
    }
    setCropBox({
      x: Math.round((W - width) / 2),
      y: Math.round((H - height) / 2),
      width: Math.round(width),
      height: Math.round(height),
    });
  }

  /**
   * 确定裁剪：画布坐标 → 归一化，交给 crop_canvas。
   *
   * 归一化的原因：后端只关心「裁掉哪一块比例」，它自己乘画布尺寸。
   * 传像素的话，前端 Stage 的缩放、图层是否超出画布都会让这个数失去基准。
   */
  function confirmCrop() {
    if (!data || !cropBox) return;
    const { width: W, height: H } = data.doc.canvas;
    invoke("crop_canvas", {
      x: clamp(cropBox.x / W, 0, 1),
      y: clamp(cropBox.y / H, 0, 1),
      width: clamp(cropBox.width / W, 0.001, 1),
      height: clamp(cropBox.height / H, 0.001, 1),
    });
    setCropping(false);
    setCropBox(null);
  }

  function cancelCrop() {
    setCropping(false);
    setCropBox(null);
  }

  function handleToolbarAction(action: ToolbarAction) {
    const layerId = selectedLayer?.type === "image" ? selectedLayer.id : undefined;
    switch (action) {
      case "crop":
        startCrop();
        break;
      case "flip_h":
        invoke("flip_layer", { layer: layerId, direction: "horizontal" });
        break;
      case "flip_v":
        invoke("flip_layer", { layer: layerId, direction: "vertical" });
        break;
      case "remove_background":
        if (layerId) invoke("remove_background", { layer: layerId });
        break;
      case "replace_background":
        setToolName("replace_background");
        setPanel("tool");
        setLayersOpen(true);
        break;
      case "expand_canvas":
        setToolName("expand_canvas");
        setPanel("tool");
        setLayersOpen(true);
        break;
      case "upscale_image":
        invoke("upscale_image", { scale: 2 });
        break;
      case "adjust_color":
        setAdjustPreview(null);
        setPanel(panel === "adjust" ? null : "adjust");
        setLayersOpen(true);
        setToolName(null);
        break;
      case "split_layers":
        invoke("split_layers", { include_text: splitIncludeText });
        break;
      case "add_text": {
        if (!data) break;
        const autoFontSize = Math.max(
          24,
          Math.min(72, Math.round(data.doc.canvas.width * 0.045)),
        );
        invoke("add_text_layer", {
          text: "输入文字内容",
          font_size: autoFontSize,
          fill: "#ffffff",
        });
        break;
      }
      default:
        break;
    }
  }

  if (session.isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-8 py-10">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  // 只有真的 404 才说「找不到」。其他任何失败（5xx、网络断开、网关超时）
  // 都是「暂时取不到」—— 说成「不存在」会让人以为工程丢了。
  if (session.isError) {
    const notFound = session.error instanceof ApiError && session.error.status === 404;
    if (!notFound) {
      return (
        <Result
          status="error"
          title="编辑会话加载失败"
          subTitle={
            session.error instanceof Error && session.error.message
              ? `${session.error.message}。会话本身没有受影响，可以重试。`
              : "网络或服务暂时不可用，会话本身没有受影响，可以重试。"
          }
          extra={
            <div className="flex items-center justify-center gap-2">
              <Button
                type="primary"
                loading={session.isFetching}
                onClick={() => void session.refetch()}
              >
                重试
              </Button>
              <Link to="/assets">
                <Button>去素材库</Button>
              </Link>
            </div>
          }
        />
      );
    }
  }

  if (!data) {
    return (
      <Result
        status="404"
        title="找不到这个编辑会话"
        subTitle="它可能已被删除，或者不属于当前账号。"
        extra={
          <Link to="/assets">
            <Button type="primary">去素材库</Button>
          </Link>
        }
      />
    );
  }

  const doc = data.doc;
  const selectionData = selection.data ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-soft text-dark">
      <EditorToolbar
        title={data.title || "图像编辑会话"}
        width={doc.canvas.width}
        height={doc.canvas.height}
        available={availableTools}
        busy={runTool.isPending}
        hasLayer={selectedLayer?.type === "image"}
        selectionMode={selectionMode}
        onSelectionMode={(mode) => {
          setSelectionMode(mode);
          if (mode !== "off") {
            setCropping(false);
            setCropBox(null);
          }
        }}
        compare={compare}
        canCompare={canCompare}
        onToggleCompare={() => setCompare((prev) => !prev)}
        zoom={zoom}
        currentScale={currentScale}
        onZoomStep={stepZoom}
        onFit={() => setZoom(null)}
        onExport={exportPng}
        onExportMaterials={() => navigate(`/editor/${sessionId}/export`)}
        onAction={handleToolbarAction}
        canUndo={Boolean(history.data?.can_undo)}
        canRedo={Boolean(history.data?.can_redo)}
        // 写入进行中一律禁用：工具请求在飞时撤销，撤的是上一步（见 docBusy 注释）
        undoBusy={docBusy}
        redoBusy={docBusy}
        onUndo={() => timeTravel.mutate(true)}
        onRedo={() => timeTravel.mutate(false)}
        layersOpen={layersOpen}
        onToggleLayers={() => {
          // 「图层」按钮的语义是「回到图层面板」：面板收着就打开并退出工具面板，
          // 已经停在工具/调色面板上就退回图层，只有本来就停在图层时才收起。
          if (!layersOpen) {
            setLayersOpen(true);
            setPanel(null);
          } else if (panel !== null) {
            setPanel(null);
          } else {
            setLayersOpen(false);
          }
        }}
        cropping={cropping}
        cropRatio={cropRatio}
        onCropRatio={changeCropRatio}
        onConfirmCrop={confirmCrop}
        onCancelCrop={cancelCrop}
      />

      {failedAssetIds.length > 0 && (
        <Alert
          className="m-2 mb-0"
          type="warning"
          showIcon
          message={`有 ${failedAssetIds.length} 张图层图片没取到，画布上显示为橙色占位。这通常是一次请求失败，不是图层丢了。`}
          action={
            <button
              type="button"
              onClick={async () => {
                try {
                  const result = await session.refetch();
                  reload();
                  if (result.isError) message.error("素材地址刷新失败，已尝试重新加载图片，请稍后重试");
                } catch {
                  reload();
                  message.error("重新加载失败，请稍后重试");
                }
              }}
              className="cursor-pointer rounded border border-warn-400 px-2 py-0.5 text-xs text-warn-700 hover:bg-warn-50"
            >
              重新加载
            </button>
          }
        />
      )}
      {runTool.isError && (
        <Alert
          className="m-2 mb-0"
          type="error"
          showIcon
          closable
          message="这次改动没能保存到服务端，画布已回滚到上一次成功的状态。"
        />
      )}
      {updateSelection.isError && (
        <Alert
          className="m-2 mb-0"
          type="warning"
          showIcon
          closable
          message="选区没能保存（画布可能刚变过），请重新点选或涂抹。"
        />
      )}
      {narrowScreen && !narrowDismissed && (
        <Alert
          className="m-2 mb-0"
          type="info"
          showIcon
          closable
          onClose={() => setNarrowDismissedAt(stageWidth)}
          message="当前窗口较窄，画布会被左右面板挤压。建议加宽窗口，或点顶栏「图层」收起右侧面板腾空间。"
        />
      )}

      {/* ---- 三栏核心工作台 ---- */}
      <div className="flex min-h-0 flex-1">
        {/* 左栏：对话与 Agent 计划（可拖右缘分隔条调宽） */}
        <section
          className="relative shrink-0 border-r border-line bg-paper flex flex-col"
          style={{ width: leftPanelWidth }}
        >
          <ChatPanel
            sessionId={sessionId}
            onQueuedRun={queueRun}
            onChanged={onPlanChanged}
          />
          {/* 分隔条：可拖拽，也可 Tab 聚焦后用 ←/→ 调宽（Shift 加速，Home/End 到两端）。
              tabIndex 是必须的 —— 否则键盘用户连聚焦都做不到。 */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="调整对话面板宽度"
            aria-valuemin={leftPanelMin}
            aria-valuemax={leftPanelMax}
            aria-valuenow={leftPanelWidth}
            onPointerDown={onLeftPanelDrag}
            onKeyDown={onLeftPanelKey}
            className="absolute inset-y-0 -right-[3px] z-20 w-1.5 cursor-col-resize rounded transition-colors hover:bg-brand-400/50 focus-visible:bg-brand-400/70"
          />
        </section>

        {/* 中栏：沉浸式深色画布舞台 + 底部版本胶卷条。
            overflow-hidden 是最后一道闸：任何子元素意外溢出都到此为止，
            绝不让横向滚动条冒到窗口底部。 */}
        <section
          ref={stageRef}
          className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-stage"
        >
          {(selectionMode !== "off" || cropping || selectionData) && (
            <div className="mx-4 mt-2 flex shrink-0 items-center justify-between gap-3 rounded-md border border-brand-500/20 bg-brand-500/10 px-3 py-1.5 text-xs text-brand-300 backdrop-blur-sm">
              <span>
                {cropping
                  ? "✦ 裁剪模式：拖动框或四角调整范围，顶栏「确定」应用裁剪（可撤销）。"
                  : selectionMode === "point"
                    ? "✦ 点选模式：在画面上点击选中物体，然后执行消除或替换。"
                    : selectionMode === "brush"
                      ? "✦ 笔刷模式：在画面上涂抹选中区域，然后执行消除或替换。"
                      : "✦ 已有选区：可执行消除或替换。"}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {selectionMode === "brush" && (
                  <Popover
                    placement="bottomRight"
                    content={
                      <div className="w-44 px-1 pt-1">
                        <p className="m-0 mb-2 text-xs text-ink-500">笔刷粗细</p>
                        <Slider
                          min={0.005}
                          max={0.12}
                          step={0.005}
                          value={brushRadius}
                          onChange={setBrushRadius}
                          tooltip={{
                            open: false,
                            formatter: (value) =>
                              `${Math.round((value ?? 0) * 1000)}‰`,
                          }}
                        />
                      </div>
                    }
                    trigger="click"
                  >
                    <button
                      type="button"
                      className="cursor-pointer rounded border border-brand-400/40 px-2 py-0.5 text-xs text-brand-200 hover:bg-brand-500/20"
                    >
                      粗细
                    </button>
                  </Popover>
                )}
                {selectionData && (
                  <>
                    <button
                      type="button"
                      disabled={runTool.isPending}
                      onClick={() => invoke("erase_region", {})}
                      className="cursor-pointer rounded border border-brand-400/40 px-2 py-0.5 text-xs text-brand-200 hover:bg-brand-500/20 disabled:opacity-40"
                    >
                      消除
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolName("replace_region");
                        setPanel("tool");
                        setLayersOpen(true);
                      }}
                      className="cursor-pointer rounded border border-brand-400/40 px-2 py-0.5 text-xs text-brand-200 hover:bg-brand-500/20"
                    >
                      替换
                    </button>
                    <button
                      type="button"
                      disabled={removeSelection.isPending}
                      onClick={() => removeSelection.mutate()}
                      className="flex cursor-pointer items-center gap-1 rounded border border-brand-400/40 px-2 py-0.5 text-xs text-brand-200 hover:bg-brand-500/20 disabled:opacity-40"
                    >
                      <ClearOutlined className="text-[10px]" />
                      清除选区
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 画布中央区域：CanvasStage 自己吃满宽高做 fit（宽高都要算） */}
          <div className="relative min-h-0 flex-1 overflow-hidden p-3">
            {cropping && (
              <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-stage-900/85 px-3 py-1 text-xs text-stage-100 shadow-lg backdrop-blur-sm">
                拖动裁剪框，点「确定」应用 · Esc 取消
              </div>
            )}
            <CanvasStage
                doc={doc}
                images={images}
                loading={pending}
                zoom={zoom}
                onZoomStep={stepZoom}
                onScaleChange={setCurrentScale}
                selectionMode={selectionMode}
                brushRadius={brushRadius}
                maskUrl={selectionData?.mask.url ?? null}
                markers={selectionData?.markers ?? []}
                selectionBusy={updateSelection.isPending}
                hiddenLayerIds={hiddenLayerIds}
                failedAssetIds={failedAssetIds}
                selectedLayerId={transformLayerId}
                previewAdjustments={previewAdjustments}
                onSelectLayer={handleSelectLayer}
                onTransform={handleTransform}
                commitDisabled={docBusy}
                cropMode={cropping}
                cropBox={cropBox}
                cropRatio={CROP_RATIOS[cropRatio]}
                onCropBoxChange={setCropBox}
                onPointClick={(point) =>
                  updateSelection.mutate({
                    revision: data.revision,
                    points: [point],
                    append: true,
                  })
                }
                onStrokeEnd={(points) =>
                  updateSelection.mutate({
                    revision: data.revision,
                    strokes: [points],
                    radius: brushRadius,
                    append: true,
                  })
                }
              />

            {/* 排队任务进度卡：右下角、可收成胶囊。
                深色卡片里 RunProgress 的浅色文字类要一起翻过来，否则「准备中」几乎看不见。
                流中断时卡片不能消失 —— 换成「连接中断 + 重试」，用户才知道图还没改完。 */}
            {activeRun && (!runStream.closed || runInterrupted) && (
              <div className="absolute bottom-4 right-4 z-30">
                {runCardOpen ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="w-64 rounded-lg border border-stage-700/80 bg-stage-900/95 p-3 shadow-2xl backdrop-blur-md [&_.text-ink]:text-stage-200 [&_.text-muted]:text-stage-muted"
                  >
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-stage-300">
                        {activeToolLabel ? `${activeToolLabel}处理中` : "AI 处理中"}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={cancelActiveRun}
                          disabled={cancelQueuedRun.isPending}
                          className="cursor-pointer text-xs text-stage-muted transition-colors hover:text-danger-300 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {cancelQueuedRun.isPending ? "取消中…" : "取消"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRunCardOpen(false)}
                          className="cursor-pointer text-xs text-stage-muted transition-colors hover:text-stage-200"
                        >
                          收起
                        </button>
                      </div>
                    </div>
                    {runInterrupted ? (
                      <>
                        <p className="m-0 text-xs leading-relaxed text-warn-300">
                          进度连接已中断，任务可能仍在处理。画布尚未改动。
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={runStream.reconnect}
                            className="cursor-pointer rounded bg-stage-800 px-2 py-1 text-xs text-stage-200 transition-colors hover:bg-stage-700"
                          >
                            重新连接
                          </button>
                        </div>
                      </>
                    ) : (
                      <RunProgress
                        status={runStream.status}
                        progress={runStream.progress}
                        stage={runStream.stage}
                      />
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRunCardOpen(true)}
                    className="flex cursor-pointer items-center gap-2 rounded-full border border-stage-700/80 bg-stage-900/95 px-3 py-1.5 text-xs text-stage-300 shadow-lg backdrop-blur-md transition-colors hover:text-paper"
                  >
                    <span
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        runInterrupted ? "bg-warn-400" : "animate-pulse bg-brand-400"
                      }`}
                    />
                    {activeToolLabel ?? "AI 处理中"} ·{" "}
                    {runInterrupted
                      ? "连接中断"
                      : `${Math.round(runStream.progress)}%`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 底部历史/候选图胶卷条（常驻锚点） */}
          <CandidateStrip
            doc={doc}
            urls={urlMap}
            busy={runTool.isPending}
            onSwitch={(layerId) =>
              invoke("switch_current_image", { layer: layerId })
            }
          />

          {/* 右栏收起后，画布右缘留一个竖向把手 —— 比顶栏那颗「图层」按钮好找 */}
          {!layersOpen && (
            <button
              type="button"
              onClick={() => setLayersOpen(true)}
              title="展开图层面板"
              className="absolute right-0 top-1/2 z-30 -translate-y-1/2 cursor-pointer rounded-l-md border border-r-0 border-line bg-paper py-3 pl-1.5 pr-1 text-xs text-ink-500 shadow-md transition-colors hover:text-dark [writing-mode:vertical-rl]"
            >
              图层
            </button>
          )}
        </section>

        {/* 右栏：检查器面板（图层 / 变换 / 工具 / 属性 / 编辑记录，可拖左缘分隔条调宽） */}
        {layersOpen && (
          <aside
            className="relative shrink-0 border-l border-line bg-paper space-y-4 overflow-y-auto p-3.5"
            style={{ width: rightPanelWidth }}
          >
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="调整检查器面板宽度"
              aria-valuemin={rightPanelMin}
              aria-valuemax={rightPanelMax}
              aria-valuenow={rightPanelWidth}
              onPointerDown={onRightPanelDrag}
              onKeyDown={onRightPanelKey}
              className="absolute inset-y-0 -left-[3px] z-20 w-1.5 cursor-col-resize rounded transition-colors hover:bg-brand-400/50 focus-visible:bg-brand-400/70"
            />
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-muted">
                检查器
              </span>
              <button
                type="button"
                onClick={() => setLayersOpen(false)}
                title="收起面板（右侧留出画布空间）"
                aria-label="收起面板"
                className="h-6 w-6 cursor-pointer rounded text-sm leading-none text-muted transition-colors hover:bg-soft hover:text-ink-700"
              >
                »
              </button>
            </div>
            {panel === "adjust" && selectedLayer && selectedLayer.type === "image" ? (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="m-0 text-xs font-semibold text-ink-800">
                    调色 · {selectedLayer.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setPanel(null);
                      setAdjustPreview(null);
                    }}
                    className="cursor-pointer text-xs text-muted hover:text-ink-700"
                  >
                    收起
                  </button>
                </div>
                <AdjustPanel
                  key={selectedLayer.id}
                  layer={selectedLayer}
                  onPreview={onAdjustPreview}
                  applying={runTool.isPending}
                  onApply={(adjustments) => {
                    invoke("adjust_color", {
                      layer: selectedLayer.id,
                      ...adjustments,
                    });
                    setAdjustPreview(null);
                  }}
                />
              </section>
            ) : (
              <>
                <section>
                  <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted">
                    图层
                  </h2>
                  <LayerPanel
                    doc={doc}
                    selectedId={selectedLayer?.id ?? null}
                    onSelect={setSelectedLayerId}
                    busy={docBusy}
                    onToggleVisible={(layerId, visible) =>
                      invoke("set_layer_visible", { layer: layerId, visible })
                    }
                    onSwitchCurrent={(layerId) =>
                      invoke("switch_current_image", { layer: layerId })
                    }
                    onEditText={(layerId) => {
                      setSelectedLayerId(layerId);
                      setPanel(null);
                    }}
                    onDelete={handleDeleteLayer}
                    onRename={(layerId, name) =>
                      invoke("rename_layer", { layer: layerId, name })
                    }
                    splitIncludeText={splitIncludeText}
                    onSplitIncludeTextChange={setSplitIncludeText}
                  />
                </section>

                {selectedLayer?.type === "text" && (
                  <section>
                    <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted">
                      文字样式
                    </h2>
                    <TextStylePanel
                      layer={selectedLayer}
                      onInvoke={invoke}
                      busy={docBusy}
                    />
                  </section>
                )}

                <section>
                  <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted">
                    变换
                  </h2>
                  <TransformPanel
                    doc={doc}
                    layer={selectedLayer}
                    onInvoke={invoke}
                    busy={docBusy}
                  />
                </section>

                <section>
                  <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted">
                    工具
                  </h2>
                  <ToolPanel
                    selectedLayer={selectedLayer}
                    selected={panel === "tool" ? toolName : null}
                    onSelect={(name) => {
                      setToolName(name || null);
                      setPanel(name ? "tool" : null);
                    }}
                    // 复用 EditorPage 的 runTool：ToolPanel 自带的那套 mutation
                    // 不会更新 EditorPage 的 runTool.isPending，顶栏和画布都以为
                    // 「空闲」，于是这里执行的同时还能拖图层 / 撤销。
                    busy={docBusy}
                    onInvoke={invokeFromPanel}
                    result={panelFeedback.message}
                    error={panelFeedback.error}
                  />
                </section>
              </>
            )}

            <section className="pt-1 border-t border-soft">
              <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted">
                属性
              </h2>
              <dl className="m-0 space-y-1 text-xs">
                {[
                  ["画布尺寸", `${doc.canvas.width} × ${doc.canvas.height}`],
                  ["修订号", String(data.revision ?? 1)],
                  ["导出格式", "PNG (1:1 原画)"],
                  ["图层总数", `${doc.layers.length} 层`],
                  ["选区状态", selectionData ? "已激活" : "无"],
                ].map(([key, value]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between py-0.5"
                  >
                    <dt className="text-muted text-xs">{key}</dt>
                    <dd className="m-0 font-mono text-xs text-ink-700 tabular-nums font-medium">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="pt-1 border-t border-soft">
              <HistoryPanel
                sessionId={sessionId}
                canUndo={Boolean(history.data?.can_undo)}
                canRedo={Boolean(history.data?.can_redo)}
                busy={docBusy}
                onUndo={() => timeTravel.mutate(true)}
                onRedo={() => timeTravel.mutate(false)}
              />
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
