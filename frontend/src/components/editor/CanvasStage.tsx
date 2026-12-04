/**
 * Konva 画布。
 *
 * 这个组件做的唯一一件事：**按图层文档渲染**。它不做任何编辑操作，
 * 也不持有文档之外的状态 —— 文档是唯一真相源，画布只是它的一个投影。
 * 好处是「画布上显示的」和「工具实际改的」永远是一份东西。
 *
 * 缩放只有一个 scale：Stage 尺寸 = 画布尺寸 × scale，坐标仍是文档里的画布像素。
 * 这样以后加节点变换/选区时不用做「屏幕坐标 ⇄ 文档坐标」的第二套换算。
 *
 * M5 起这里把文档里此前**只读不画**的字段补上了：`adjustments`（调色）、
 * `crop`（裁剪）、`transform.flip_x/flip_y`（翻转）。工具能改但画布不渲染，
 * 等于功能做了一半 —— 用户只会认为那个工具坏了。
 *
 * M6 起增加选区交互：点选（每次点击 = 一个提示点）与笔刷（按住拖动涂抹）。
 *
 * M11 起画布内直接操作图层：
 *   - 点图层选中，四角/四边手柄缩放，顶部手柄旋转，按住拖动移动
 *   - **旋转绕图层中心**：节点的 x/y 记为几何中心、offset 记为半宽高。
 *     旧版直接给左上角加 rotation，图会绕左上角甩出画布 ——
 *     用户看到的就是「转一下整张图错乱了」。
 *   - 画布可视范围恒定：Stage 永远是 canvas.width × canvas.height，
 *     旋转/缩放超出画布的部分自然被裁掉，绝不反过来改画布尺寸。
 *   - 裁剪框在画布上拉，画布尺寸同样不变（裁的是图层，不是视口）。
 */

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type Konva from "konva";
import type { MutableRefObject } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Circle,
  Group,
  Image as KonvaImage,
  Layer as KonvaLayer,
  Line,
  Rect,
  Stage,
  Text as KonvaText,
  Transformer,
} from "react-konva";

import type {
  Adjustments,
  LayerCanvas,
  LayerDocument,
  Layer as LayerModel,
} from "@/domain/layerDoc";
import type { SelectionMarker } from "@/api/sessions";
import { layerRect, layerSourceAssetId } from "@/domain/layerDoc";
import { adjustedSource } from "./adjustedSource";
import type { ImageMap } from "./useLoadedImages";

export type SelectionMode = "off" | "point" | "brush";

/** 「适应窗口」最多放大到几倍：超过 2 之后全是插值，看不出新细节 */
const FIT_SCALE_MAX = 2;

interface NormalizedPoint {
  x: number;
  y: number;
}

/** 画布内变换提交的补丁：全部是文档字段（左上角坐标、尺寸、角度、可选文字字号）。 */
export interface TransformPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  font_size?: number;
}

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 归一化到 (-180, 180]，避免转三圈后文档里出现 1080°。 */
function normalizeAngle(degrees: number): number {
  const wrapped = (((degrees + 180) % 360) + 360) % 360 - 180;
  return wrapped === -180 ? 180 : Math.round(wrapped * 10) / 10;
}

/**
 * 单个图层。
 *
 * 抽成组件而不是内联 map 出去：每个图层需要自己的 useMemo（按自己的
 * adjustments 缓存离屏 canvas），Hook 不能写在循环里。
 *
 * 几何一律用**中心锚点**：x/y 是中心，offset 是半宽高。
 * 这是「旋转不跑位」的唯一实现点 —— 详见文件头注释。
 */
const LayerNode = memo(function LayerNode({
  layer,
  canvas,
  image,
  interactive,
  preview,
  displayScale = 1,
  onSelect,
  onCommit,
  commitDisabled = false,
}: {
  layer: LayerModel;
  canvas: LayerCanvas;
  image: HTMLImageElement;
  interactive: boolean;
  /**
   * 文档写入进行中：松手不提交。
   *
   * 只挡提交是不够的 —— 拖到一半松手、请求被丢掉，图层会**停在拖后的位置**，
   * 而文档里它还在原处：画布和文档从此不一致，下次撤销/刷新才对得上。
   * 干脆不让拖，Konva 就不会留下一个没落库的位置。
   */
  commitDisabled?: boolean;
  preview?: Adjustments | null;
  /**
   * 这张图在屏幕上的像素密度（Stage 倍率 × DPR）。
   * 调色预览按这个尺寸算，不按原图 —— 见 adjustedSource 的注释。
   * 不传 = 1：导出走的是独立 Stage，永远按原图分辨率拍平。
   */
  displayScale?: number;
  onSelect?: (layerId: string) => void;
  onCommit?: (layerId: string, patch: TransformPatch) => void;
}) {
  const rect = layerRect(layer, canvas);

  // 依赖写具体的字段而不是整层的对象引用：文档每次保存都是新对象，
  // 用对象做依赖会让所有图层在任意一次改动后全部重算
  const adjustments = preview ?? layer.adjustments;
  const source = useMemo(
    () => adjustedSource(image, adjustments, displayScale),
    [image, adjustments, displayScale],
  );
  // source 相对原图的实际缩放：没调色时 adjustedSource 直接返回原图（=1），
  // 调色时才按 displayScale 缩小。crop 必须跟这个真实比例走，不能跟入参。
  const sourceScale =
    source instanceof HTMLCanvasElement
      ? source.width / Math.max(1, image.naturalWidth)
      : 1;

  const crop = layer.crop;
  const halfWidth = rect.width / 2;
  const halfHeight = rect.height / 2;
  const baseScaleX = layer.transform.flip_x ? -1 : 1;
  const baseScaleY = layer.transform.flip_y ? -1 : 1;

  return (
    <KonvaImage
      id={`layer-${layer.id}`}
      image={source as Konva.ImageConfig["image"]}
      x={rect.x + halfWidth}
      y={rect.y + halfHeight}
      offsetX={halfWidth}
      offsetY={halfHeight}
      width={rect.width}
      height={rect.height}
      rotation={rect.rotation}
      scaleX={baseScaleX}
      scaleY={baseScaleY}
      opacity={layer.opacity}
      crop={
        // crop 的单位是**素材原始像素**（见 layerDoc 的 LayerCrop 注释），而
        // image 现在可能是按 displayScale 缩小过的预览图 —— 不换算的话
        // Konva 会拿原始像素坐标去小图上取窗口，裁出来的就是错的一块。
        // 导出走 displayScale=1，缩放系数是 1，值不变。
        crop
          ? {
              x: crop.x * sourceScale,
              y: crop.y * sourceScale,
              width: crop.width * sourceScale,
              height: crop.height * sourceScale,
            }
          : undefined
      }
      listening={interactive}
      draggable={interactive && !commitDisabled}
      onMouseEnter={(event) => {
        // 悬停在图层上 → 抓手，暗示「可以拖着走」
        if (!interactive) return
        const container = event.target.getStage()?.container()
        if (container) container.style.cursor = "grab"
      }}
      onMouseLeave={(event) => {
        const container = event.target.getStage()?.container()
        if (container) container.style.cursor = "default"
      }}
      onDragStart={(event) => {
        const container = event.target.getStage()?.container()
        if (container) container.style.cursor = "grabbing"
        onSelect?.(layer.id)
      }}
      onMouseDown={() => onSelect?.(layer.id)}
      onTap={() => onSelect?.(layer.id)}
      onDragEnd={(event) => {
        const node = event.target as Konva.Image;
        const container = node.getStage()?.container();
        if (container) container.style.cursor = "grab";
        if (commitDisabled) return;
        onCommit?.(layer.id, {
          x: Math.round(node.x() - halfWidth),
          y: Math.round(node.y() - halfHeight),
        });
      }}
      onTransformEnd={(event) => {
        const node = event.target as Konva.Image;
        // Transformer 只改 scale，不改 width；把 scale 折算回文档尺寸，
        // 然后本地立刻复位 —— 否则下一帧会「旧尺寸 × 新倍率」二次放大
        const nextWidth = Math.max(
          16,
          Math.round(rect.width * Math.abs(node.scaleX())),
        );
        const nextHeight = Math.max(
          16,
          Math.round(rect.height * Math.abs(node.scaleY())),
        );

        node.width(nextWidth);
        node.height(nextHeight);
        node.offsetX(nextWidth / 2);
        node.offsetY(nextHeight / 2);
        node.scaleX(baseScaleX);
        node.scaleY(baseScaleY);

        if (commitDisabled) return;
        onCommit?.(layer.id, {
          x: Math.round(node.x() - nextWidth / 2),
          y: Math.round(node.y() - nextHeight / 2),
          width: nextWidth,
          height: nextHeight,
          rotation: normalizeAngle(node.rotation()),
        });
      }}
    />
  );
});

/**
 * 素材图没加载出来时的占位。
 *
 * 拆层后的「主体」是一张独立素材，它加载失败时整层会**凭空消失** ——
 * 用户只会看到背景，进而怀疑拆层把物体弄丢了。这里画一块明确的告示，
 * 把「图没下载下来」和「拆层丢了东西」区分开。
 */
const MissingLayer = memo(function MissingLayer({
  layer,
  canvas,
}: {
  layer: LayerModel;
  canvas: LayerCanvas;
}) {
  const rect = layerRect(layer, canvas);
  const edge = Math.min(canvas.width, canvas.height);
  return (
    <Group listening={false}>
      <Rect
        x={rect.x}
        y={rect.y}
        width={rect.width}
        height={rect.height}
        fill="rgba(245, 158, 11, 0.10)"
        stroke="#f59e0b"
        strokeWidth={Math.max(2, edge * 0.003)}
        dash={[edge * 0.02, edge * 0.014]}
      />
      <KonvaText
        x={rect.x + rect.width * 0.035}
        y={rect.y + rect.height * 0.035}
        text={`「${layer.name}」的图片没加载出来`}
        fontSize={Math.max(20, edge * 0.028)}
        fill="#f59e0b"
      />
    </Group>
  );
});

/** 遮罩 overlay 图：后端下发的半透明 PNG，随选区生成/失效整体出现或消失。 */
function MaskOverlay({ url }: { url: string }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) {
      setImage(null);
      return;
    }
    const img = new window.Image();
    img.onload = () => setImage(img);
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [url]);

  if (!image) return null;
  return <KonvaImage image={image} opacity={0.45} listening={false} />;
}

/**
 * 文字层渲染（M7）。
 *
 * 对齐规则与服务端 edits/render.py 的 _composite_text 一致：
 * 文字在图层框（transform.x/y/width/height）内水平垂直居中。
 * 字体栈把 Windows 的微软雅黑放最前 —— 服务端 Pillow 在本机命中的
 * 就是 msyh.ttc，两边同字体才能保证「所见即拍平所得」。
 */
const CANVAS_FONT_STACK =
  '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

const TextNode = memo(function TextNode({
  layer,
  canvas,
  interactive,
  commitDisabled = false,
  onSelect,
  onCommit,
  getActiveAnchor,
}: {
  layer: LayerModel;
  canvas: LayerCanvas;
  interactive: boolean;
  commitDisabled?: boolean;
  onSelect?: (layerId: string) => void;
  onCommit?: (layerId: string, patch: TransformPatch) => void;
  getActiveAnchor?: () => string | null;
}) {
  const rect = layerRect(layer, canvas);
  const text = layer.text;
  if (!text) return null;

  const width = Math.max(32, rect.width);
  const height = Math.max(20, rect.height);
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const fontSize = Math.max(8, text.font_size);

  return (
    <KonvaText
      id={`layer-${layer.id}`}
      x={rect.x + halfWidth}
      y={rect.y + halfHeight}
      offsetX={halfWidth}
      offsetY={halfHeight}
      width={width}
      height={height}
      text={text.text}
      fontSize={fontSize}
      lineHeight={1.35}
      fill={text.fill}
      align="center"
      verticalAlign="middle"
      wrap="char"
      fontFamily={CANVAS_FONT_STACK}
      opacity={layer.opacity}
      rotation={rect.rotation}
      listening={interactive}
      draggable={interactive && !commitDisabled}
      onMouseEnter={(event) => {
        if (!interactive) return;
        const container = event.target.getStage()?.container();
        if (container) container.style.cursor = "grab";
      }}
      onMouseLeave={(event) => {
        const container = event.target.getStage()?.container();
        if (container) container.style.cursor = "default";
      }}
      onDragStart={(event) => {
        const container = event.target.getStage()?.container();
        if (container) container.style.cursor = "grabbing";
        onSelect?.(layer.id);
      }}
      onMouseDown={() => onSelect?.(layer.id)}
      onTap={() => onSelect?.(layer.id)}
      onDragEnd={(event) => {
        const node = event.target as Konva.Text;
        const container = node.getStage()?.container();
        if (container) container.style.cursor = "grab";
        if (commitDisabled) return;
        onCommit?.(layer.id, {
          x: Math.round(node.x() - halfWidth),
          y: Math.round(node.y() - halfHeight),
        });
      }}
      onTransform={(event) => {
        // 拖左右边手柄时实时折算宽度并复位 scaleX，避免文字在拖动中被横向压扁/拉长
        const anchor = getActiveAnchor?.();
        if (anchor !== "middle-left" && anchor !== "middle-right") return;
        const node = event.target as Konva.Text;
        const nextWidth = Math.max(40, Math.round(node.width() * Math.abs(node.scaleX())));
        node.width(nextWidth);
        node.offsetX(nextWidth / 2);
        node.scaleX(1);
        node.scaleY(1);
      }}
      onTransformEnd={(event) => {
        const node = event.target as Konva.Text;
        const anchor = getActiveAnchor?.();
        const absScaleX = Math.abs(node.scaleX());
        const absScaleY = Math.abs(node.scaleY());
        const isSideAnchor = anchor === "middle-left" || anchor === "middle-right";
        const isCornerAnchor =
          anchor === "top-left" ||
          anchor === "top-right" ||
          anchor === "bottom-left" ||
          anchor === "bottom-right";

        let nextWidth = Math.max(40, Math.round(node.width() * absScaleX));
        let nextHeight = Math.max(24, Math.round(node.height() * absScaleY));
        let nextFontSize: number | undefined;

        if (isCornerAnchor) {
          const ratio = (absScaleX + absScaleY) / 2;
          nextWidth = Math.max(40, Math.round(width * ratio));
          nextHeight = Math.max(24, Math.round(height * ratio));
          nextFontSize = Math.min(512, Math.max(8, Math.round(fontSize * ratio)));
          node.fontSize(nextFontSize);
        } else if (isSideAnchor) {
          // 仅改宽度自动换行：按新宽度重新测算所需高度，确保换行后的文字不被裁掉
          node.width(nextWidth);
          node.scaleX(1);
          node.scaleY(1);
          const lineCount = Math.max(1, node.textArr?.length ?? 1);
          const minNeededH = Math.round(lineCount * fontSize * 1.35 + Math.max(16, fontSize * 0.4));
          nextHeight = Math.max(24, Math.max(minNeededH, Math.round(height)));
        }

        node.width(nextWidth);
        node.height(nextHeight);
        node.offsetX(nextWidth / 2);
        node.offsetY(nextHeight / 2);
        node.scaleX(1);
        node.scaleY(1);

        if (commitDisabled) return;
        const patch: TransformPatch = {
          x: Math.round(node.x() - nextWidth / 2),
          y: Math.round(node.y() - nextHeight / 2),
          width: nextWidth,
          height: nextHeight,
          rotation: normalizeAngle(node.rotation()),
        };
        if (nextFontSize !== undefined && nextFontSize !== fontSize) {
          patch.font_size = nextFontSize;
        }
        onCommit?.(layer.id, patch);
      }}
    />
  );
});

/**
 * 画布内裁剪框。
 *
 * 用 Konva Transformer 做手柄：四角 + 四边中点共 8 个，比例选择决定 keepRatio。
 * 手柄尺寸按 Stage 倍率反向补偿 —— 画布缩到 30% 时手柄若还是 10px 本地值，
 * 屏幕上只有 3px，根本点不到。
 *
 * 只做几何：框外压暗、框体可拖。裁完怎么写文档是调用方的事
 * （归一化后走 crop_canvas，画布变小、图层只平移）。
 */
function clampCropBox(box: CropBox, canvas: LayerCanvas): CropBox {
  const width = Math.min(box.width, canvas.width);
  const height = Math.min(box.height, canvas.height);
  return {
    width,
    height,
    x: Math.min(Math.max(0, box.x), canvas.width - width),
    y: Math.min(Math.max(0, box.y), canvas.height - height),
  };
}

function CropOverlay({
  canvas,
  box,
  ratio,
  scale,
  onChange,
}: {
  canvas: LayerCanvas;
  box: CropBox;
  /** null = 自由比例 */
  ratio: number | null;
  /** Stage 当前倍率：手柄与虚线要反向补偿 */
  scale: number;
  onChange: (box: CropBox) => void;
}) {
  const rectRef = useRef<Konva.Rect>(null);
  const transformerRef = useRef<Konva.Transformer>(null);

  useEffect(() => {
    const transformer = transformerRef.current;
    const node = rectRef.current;
    if (!transformer || !node) return;
    transformer.nodes([node]);
    transformer.getLayer()?.batchDraw();
  }, [box]);

  const commit = (next: CropBox) => {
    const clamped = clampCropBox(next, canvas);
    onChange(clamped);
    return clamped;
  };

  const invert = 1 / (scale || 1);

  return (
    <KonvaLayer>
      {/* 框外压暗：四块矩形拼出「挖洞」效果，比整层滤镜可靠 */}
      <Rect
        x={0}
        y={0}
        width={canvas.width}
        height={box.y}
        fill="rgba(9, 12, 20, 0.55)"
        listening={false}
      />
      <Rect
        x={0}
        y={box.y + box.height}
        width={canvas.width}
        height={Math.max(0, canvas.height - box.y - box.height)}
        fill="rgba(9, 12, 20, 0.55)"
        listening={false}
      />
      <Rect
        x={0}
        y={box.y}
        width={box.x}
        height={box.height}
        fill="rgba(9, 12, 20, 0.55)"
        listening={false}
      />
      <Rect
        x={box.x + box.width}
        y={box.y}
        width={Math.max(0, canvas.width - box.x - box.width)}
        height={box.height}
        fill="rgba(9, 12, 20, 0.55)"
        listening={false}
      />

      <Rect
        ref={rectRef}
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        stroke="#5f98ad"
        strokeWidth={2}
        strokeScaleEnabled={false}
        dash={[7 * invert, 5 * invert]}
        fill="rgba(255,255,255,0.02)"
        draggable
        onDragMove={(event) => {
          const next = commit({
            ...box,
            x: event.target.x(),
            y: event.target.y(),
          });
          event.target.position({ x: next.x, y: next.y });
        }}
        onTransform={() => {
          const node = rectRef.current;
          if (!node) return;
          // Transformer 改的是 scale：折算回宽高后立刻复位，
          // 否则下一帧会「旧尺寸 × 新倍率」越拖越大
          const next = commit({
            x: node.x(),
            y: node.y(),
            width: Math.max(32, node.width() * Math.abs(node.scaleX())),
            height: Math.max(32, node.height() * Math.abs(node.scaleY())),
          });
          node.setAttrs({
            x: next.x,
            y: next.y,
            width: next.width,
            height: next.height,
            scaleX: 1,
            scaleY: 1,
          });
        }}
      />

      <Transformer
        ref={transformerRef}
        rotateEnabled={false}
        flipEnabled={false}
        keepRatio={ratio !== null}
        ignoreStroke
        enabledAnchors={[
          "top-left",
          "top-center",
          "top-right",
          "middle-left",
          "middle-right",
          "bottom-left",
          "bottom-center",
          "bottom-right",
        ]}
        anchorSize={10 * invert}
        anchorCornerRadius={3 * invert}
        anchorStrokeWidth={1.5 * invert}
        borderStrokeWidth={invert}
        anchorStroke="#427f95"
        anchorFill="#ffffff"
        borderStroke="#5f98ad"
        boundBoxFunc={(oldBox, nextBox) =>
          nextBox.width < 32 || nextBox.height < 32 ? oldBox : nextBox
        }
      />
    </KonvaLayer>
  );
}

/** 编辑视图与导出共用同一份文档渲染；辅助节点不属于这里。 */
const DocumentLayer = memo(function DocumentLayer({
  doc, images, interactive = false, hiddenLayerIds, failedAssetIds,
  previewAdjustments, displayScale, onSelectLayer, onTransform, commitDisabled, getActiveAnchor,
}: {
  doc: LayerDocument;
  images: ImageMap;
  interactive?: boolean;
  hiddenLayerIds?: string[] | null;
  failedAssetIds?: string[] | null;
  previewAdjustments?: { layerId: string; adjustments: Adjustments } | null;
  /** 编辑视图传入 Stage 倍率 × DPR；导出不传（=1，按原图） */
  displayScale?: number;
  onSelectLayer?: (id: string | null) => void;
  onTransform?: (id: string, patch: TransformPatch) => void;
  /** 写入进行中：图层仍可选中，但拖动/缩放/旋转不提交（理由见 LayerNode） */
  commitDisabled?: boolean;
  getActiveAnchor?: () => string | null;
}) {
  return (
    <KonvaLayer listening={interactive}>
      {doc.canvas.background && (
        <Rect x={0} y={0} width={doc.canvas.width} height={doc.canvas.height}
          fill={doc.canvas.background} listening={false} />
      )}
      {doc.layers.filter((layer) => layer.visible && !hiddenLayerIds?.includes(layer.id)).map((layer) => {
        if (layer.type === "text") {
          return (
            <TextNode
              key={layer.id}
              layer={layer}
              canvas={doc.canvas}
              interactive={interactive}
              commitDisabled={commitDisabled}
              onSelect={onSelectLayer}
              onCommit={onTransform}
              getActiveAnchor={getActiveAnchor}
            />
          );
        }
        const assetId = layerSourceAssetId(layer);
        const image = assetId ? images[assetId] : undefined;
        if (!image) return assetId && failedAssetIds?.includes(assetId)
          ? <MissingLayer key={layer.id} layer={layer} canvas={doc.canvas} /> : null;
        return <LayerNode key={layer.id} layer={layer} canvas={doc.canvas} image={image}
          interactive={interactive}
          preview={previewAdjustments?.layerId === layer.id ? previewAdjustments.adjustments : null}
          displayScale={displayScale}
          commitDisabled={commitDisabled}
          onSelect={onSelectLayer} onCommit={onTransform} />;
      })}
    </KonvaLayer>
  );
});

/** 独立 Stage 只渲染持久文档：不截取对比、预览、选区、手柄或手势中的节点。 */
export function exportDocumentPng(doc: LayerDocument, images: ImageMap): string {
  for (const layer of doc.layers) {
    if (!layer.visible || layer.type !== "image") continue;
    const assetId = layerSourceAssetId(layer);
    const image = assetId ? images[assetId] : undefined;
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) {
      throw new Error(`「${layer.name}」的图片未就绪，请等待加载或重新加载后导出`);
    }
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  const stage: MutableRefObject<Konva.Stage | null> = { current: null };
  try {
    flushSync(() => root.render(
      <Stage ref={stage} width={doc.canvas.width} height={doc.canvas.height}>
        <DocumentLayer doc={doc} images={images} />
      </Stage>,
    ));
    if (!stage.current) throw new Error("导出画布未就绪，请重试");
    const png = stage.current.toDataURL({ pixelRatio: 1, mimeType: "image/png" });
    // Konva 会吞掉跨域异常并返回空串；不能把空结果当成下载成功。
    if (!png.startsWith("data:image/png;base64,")) throw new Error("导出失败，图片可能受跨域限制或画布尺寸过大");
    return png;
  } finally {
    root.unmount();
    container.remove();
  }
}

export default function CanvasStage({
  doc,
  images,
  loading = false,
  zoom = null,
  stageRef,
  onScaleChange,
  selectionMode = "off",
  brushRadius = 0.03,
  maskUrl = null,
  markers = [],
  selectionBusy = false,
  hiddenLayerIds = null,
  failedAssetIds = null,
  selectedLayerId = null,
  previewAdjustments = null,
  onSelectLayer,
  onTransform,
  cropMode = false,
  cropBox = null,
  cropRatio = null,
  onCropBoxChange,
  onPointClick,
  onStrokeEnd,
  onZoomStep,
  commitDisabled = false,
}: {
  doc: LayerDocument;
  images: ImageMap;
  loading?: boolean;
  /** null = 贴齐容器宽；数字 = 固定倍率（1 = 100%） */
  zoom?: number | null;
  /** 导出要用 Stage 本体；由父级持有（视图状态不进文档） */
  stageRef?: MutableRefObject<Konva.Stage | null>;
  /** 实际生效的倍率回传给顶栏显示（fit 时的倍率只有这里算得出来） */
  onScaleChange?: (scale: number) => void;
  selectionMode?: SelectionMode;
  /** 笔刷半径，相对画布短边的比例 */
  brushRadius?: number;
  maskUrl?: string | null;
  markers?: SelectionMarker[];
  selectionBusy?: boolean;
  /** 对比模式：仅在编辑视图隐藏图层，不进文档、不影响导出。 */
  hiddenLayerIds?: string[] | null;
  /** 素材图加载失败的 asset_id：这些层画占位告示，而不是静默消失 */
  failedAssetIds?: string[] | null;
  /** 当前选中的图层：显示变换框（视图状态，不进文档） */
  selectedLayerId?: string | null;
  /** 调色面板的实时预览：只影响这一层的渲染，不进文档 */
  previewAdjustments?: { layerId: string; adjustments: Adjustments } | null;
  onSelectLayer?: (layerId: string | null) => void;
  /** 画布内拖动/缩放/旋转松手后提交（由父级走工具写文档） */
  onTransform?: (layerId: string, patch: TransformPatch) => void;
  /** 文档写入进行中：画布手势不提交（工具调用 / 撤销 / 重做任一在飞） */
  commitDisabled?: boolean;
  /** 裁剪模式：框外压暗、出现裁剪框；此时禁用图层选中与选区手势 */
  cropMode?: boolean;
  cropBox?: CropBox | null;
  /** null = 自由比例 */
  cropRatio?: number | null;
  onCropBoxChange?: (box: CropBox) => void;
  /** 点选模式下的单击回调（归一化坐标） */
  onPointClick?: (point: NormalizedPoint) => void;
  /** 笔刷模式下一笔结束的回调（归一化坐标序列） */
  onStrokeEnd?: (points: NormalizedPoint[]) => void;
  /**
   * Ctrl/⌘ + 滚轮缩放一步（放大 = 1，缩小 = -1）。
   * 由父级提供：倍率状态在父级手里（顶栏的 +/- 与「适应窗口」共用同一份）。
   */
  onZoomStep?: (direction: 1 | -1) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const innerStageRef = useRef<Konva.Stage | null>(null);
  const stage = stageRef ?? innerStageRef;
  const transformerRef = useRef<Konva.Transformer | null>(null);
  // 可用区域是**宽 + 高**：只按宽度算会让 1:1 的画布在矮窗口里上下被裁
  const [boxSize, setBoxSize] = useState({ width: 0, height: 0 });
  // 正在画的笔迹（文档像素坐标），mouseup 时归一化交出去
  const [stroke, setStroke] = useState<NormalizedPoint[] | null>(null);
  const drawingRef = useRef(false);

  // 容器尺寸是唯一外部约束：编辑区旁边还有面板，写死宽度必然会溢出
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      setBoxSize({ width: rect?.width ?? 0, height: rect?.height ?? 0 });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { width: canvasWidth, height: canvasHeight } = doc.canvas;
  const fitScale = useMemo(() => {
    if (!boxSize.width || !boxSize.height || !canvasWidth || !canvasHeight) {
      return 0;
    }
    // 留 32px：内层 p-2 吃掉 16px，剩下 16px 给阴影、变换手柄和亚像素取整。
    // 贴到 0 余量时 canvas 宽度会算出 871.23 这种小数，浏览器一取整就出滚动条。
    const usableWidth = Math.max(0, boxSize.width - 32);
    const usableHeight = Math.max(0, boxSize.height - 32);
    // 上限 2 而不是 1：写死 1 时 2560×1440 的舞台有 1896px 宽，1024×1024 的画布
    // 仍按 100% 渲染，左右各留约 436px 纯黑 —— 与 AGENTS.md「大屏额外宽度优先
    // 分配给画布」正好相反。放到 2 倍够用且不糊：再大就是纯插值放大，看不出细节。
    return Math.min(
      usableWidth / canvasWidth,
      usableHeight / canvasHeight,
      FIT_SCALE_MAX,
    );
  }, [boxSize, canvasWidth, canvasHeight]);
  const scale = zoom ?? fitScale;

  /**
   * 调色预览按「屏幕上的实际像素数」算，不按原图。
   *
   * 乘上 DPR 是必须的：Retina 上 100% 的画布在屏幕上其实是 2 倍像素，
   * 只按 CSS 倍率算会得到半分辨率的预览 —— 调色结果被放大回屏幕时发糊，
   * 而导出是清晰的，用户会以为「画布上看到的和导出的不一样」。
   */
  const deviceScale = useMemo(
    () =>
      typeof window === "undefined" ? 1 : (window.devicePixelRatio || 1),
    [],
  );
  const displayScale = scale > 0 ? scale * deviceScale : 1;

  useEffect(() => {
    if (scale > 0) onScaleChange?.(scale);
  }, [scale, onScaleChange]);

  // 光标基线：图层 hover 会临时改成 grab / grabbing，离开后回到这里。
  // 刻意不写在 Stage 的 style 里 —— React 每次重渲染都会把它重置成 default，
  // 而 Konva 的 mouseenter 改的是容器 DOM 的 cursor，两边会互相打架。
  useEffect(() => {
    const container = stage.current?.container();
    if (!container) return;
    container.style.cursor =
      selectionMode === "off" && !cropMode ? "default" : "crosshair";
  }, [selectionMode, cropMode, stage]);

  // 选区模式切换时丢弃没画完的笔迹，避免上一次模式的残影
  useEffect(() => {
    if (selectionMode !== "brush") {
      strokeRef.current = [];
      if (strokeFrame.current !== null) {
        cancelAnimationFrame(strokeFrame.current);
        strokeFrame.current = null;
      }
      setStroke(null);
    }
  }, [selectionMode]);

  // 卸载时取消未执行的帧
  useEffect(
    () => () => {
      if (strokeFrame.current !== null) cancelAnimationFrame(strokeFrame.current);
    },
    [],
  );

  /**
   * 空格 + 拖动平移画布。
   *
   * 放大后滚动条被 scrollbar-none 藏起来了（见下方容器注释），没有别的办法
   * 看到画面外侧 —— 空格拖拽是看图软件的标准手势。
   *
   * 焦点在可交互控件上时一律不接管：空格在按钮上是「点击」、在输入框里是
   * 一个字符、在滑杆/分隔条上由组件自己解释。抢走它等于让键盘用户没法操作
   * 刚点过的控件。
   */
  const [panning, setPanning] = useState(false);
  /** 原生监听里读不到最新的 state，用 ref 镜像一份 */
  const panningRef = useRef(false);
  /** 平移起点：按下时的指针位置 + 容器当时的滚动位置。键盘与指针两个 effect 共用 */
  const panOrigin = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);

  useEffect(() => {
    const INTERACTIVE =
      'input, textarea, select, button, a[href], [contenteditable="true"], [role="slider"], [role="separator"], [role="button"]';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat) return;
      const target = event.target;
      if (target instanceof Element && target.closest(INTERACTIVE)) return;
      event.preventDefault();
      panningRef.current = true;
      setPanning(true);
    };
    const stop = () => {
      panningRef.current = false;
      setPanning(false);
      panOrigin.current = null;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") stop();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    // 切走窗口时收不到 keyup，不复位的话回来光标一直是抓手
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", stop);
    };
  }, []);

  /**
   * 平移手势本身。
   *
   * 必须用**捕获阶段**的原生监听，不能用容器的 React onPointerDown：
   * Konva 把 pointerdown / pointermove 绑在它自己的 content div 上
   * （konva/lib/Stage.js `_bindContentEvents`），那是本容器的后代 —— 事件先
   * 到 Konva，Transformer 已经把图层拖起来了，冒泡回容器时再 preventDefault
   * 已经太晚。捕获阶段在祖先上先跑，stopPropagation 能让 Konva 根本收不到。
   */
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onDown = (event: PointerEvent) => {
      if (!panningRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      panOrigin.current = {
        x: event.clientX,
        y: event.clientY,
        left: el.scrollLeft,
        top: el.scrollTop,
      };
      el.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      const origin = panOrigin.current;
      if (!origin) return;
      event.stopPropagation();
      el.scrollLeft = origin.left - (event.clientX - origin.x);
      el.scrollTop = origin.top - (event.clientY - origin.y);
    };
    const onUp = (event: PointerEvent) => {
      if (!panOrigin.current) return;
      panOrigin.current = null;
      if (el.hasPointerCapture(event.pointerId)) {
        el.releasePointerCapture(event.pointerId);
      }
    };
    el.addEventListener("pointerdown", onDown, { capture: true });
    el.addEventListener("pointermove", onMove, { capture: true });
    el.addEventListener("pointerup", onUp, { capture: true });
    el.addEventListener("pointercancel", onUp, { capture: true });
    return () => {
      el.removeEventListener("pointerdown", onDown, { capture: true });
      el.removeEventListener("pointermove", onMove, { capture: true });
      el.removeEventListener("pointerup", onUp, { capture: true });
      el.removeEventListener("pointercancel", onUp, { capture: true });
    };
  }, []);

  /**
   * Ctrl/⌘ + 滚轮缩放。
   *
   * 必须挂在非 passive 的 wheel 监听上：浏览器对 Ctrl+滚轮 的默认行为是缩放
   * 整个页面（⌘+滚轮同理），React 的 onWheel 是 passive 的，preventDefault
   * 会被忽略 —— 结果是画布和整页一起放大。
   */
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !onZoomStep) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // 触控板捏合的 deltaY 很小且连续；鼠标滚轮一格 ±100 左右
      if (event.deltaY === 0) return;
      onZoomStep(event.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onZoomStep]);


  const selectedLayer = useMemo(
    () =>
      selectedLayerId
        ? (doc.layers.find((item) => item.id === selectedLayerId) ?? null)
        : null,
    [doc.layers, selectedLayerId],
  );
  const selectedIsText = selectedLayer?.type === "text";

  const getActiveAnchor = useMemo(
    () => () => transformerRef.current?.getActiveAnchor() ?? null,
    [],
  );

  /**
   * 变换框跟着选中层走（图像层与文字层均支持画布内直接操作）。
   *
   * 依赖里带 doc.layers / scale：图层重建（新文档）与缩放切换后，
   * Konva 节点是新实例，必须重新 attach，否则框会挂在已销毁的节点上。
   */
  useEffect(() => {
    const tr = transformerRef.current;
    const current = stage.current;
    if (!tr || !current) return;
    const node =
      selectedLayer &&
      (selectedLayer.type === "image" || selectedLayer.type === "text") &&
      selectedLayer.visible &&
      !cropMode &&
      selectionMode === "off"
        ? current.findOne(
            (candidate: Konva.Node) => candidate.id() === `layer-${selectedLayer.id}`,
          )
        : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selectedLayer, doc.layers, images, hiddenLayerIds, scale, stage, cropMode, selectionMode]);

  function pointerNormalized(): NormalizedPoint | null {
    const pos = stage.current?.getPointerPosition();
    if (!pos || scale === 0) return null;
    return { x: pos.x / scale / canvasWidth, y: pos.y / scale / canvasHeight };
  }

  function handleClick(event: Konva.KonvaEventObject<MouseEvent | TouchEvent>) {
    if (cropMode) return;
    if (selectionMode === "point") {
      if (selectionBusy || !onPointClick) return;
      const point = pointerNormalized();
      if (point) onPointClick(point);
      return;
    }
    // 点空白处取消选中：target 是 Stage 自己说明没点到任何图层
    if (event.target === event.target.getStage()) onSelectLayer?.(null);
  }

  function handleMouseDown() {
    if (cropMode || selectionMode !== "brush" || selectionBusy || !onStrokeEnd)
      return;
    drawingRef.current = true;
    // 起点必须进 ref：提交的是 strokeRef.current，起点只 setStroke 的话
    // 会从提交的那一笔里丢掉（预览画了、实际选区少一块）。
    strokeRef.current = [];
    const point = pointerNormalized();
    if (point) {
      strokeRef.current.push(point);
      setStroke([point]);
    }
  }

  /**
   * 笔迹点累积在 ref 里，rAF 时才 setState。
   *
   * 原来每个 mousemove 都 `setStroke(prev => [...prev, point])`：一次 300 点的
   * 涂抹就是 300 次「拷一份越来越长的数组」，总量 O(n²)；而且每次都触发
   * React 重渲染 + Konva 重画整条折线。放进 ref 后拷贝归零，每帧最多渲染一次。
   */
  const strokeRef = useRef<NormalizedPoint[]>([]);
  const strokeFrame = useRef<number | null>(null);

  function flushStroke() {
    strokeFrame.current = null;
    // 必须换引用：Konva 的 Line 要看到 points 变了才会重画
    setStroke(strokeRef.current.length > 0 ? [...strokeRef.current] : null);
  }

  function handleMouseMove() {
    if (!drawingRef.current) return;
    const point = pointerNormalized();
    if (!point) return;
    strokeRef.current.push(point);
    if (strokeFrame.current === null) {
      strokeFrame.current = requestAnimationFrame(flushStroke);
    }
  }

  /** 结束一笔：还在等的那一帧要撤掉，否则它会把已经清空的笔迹再画回来 */
  function endStroke(): NormalizedPoint[] {
    drawingRef.current = false;
    if (strokeFrame.current !== null) {
      cancelAnimationFrame(strokeFrame.current);
      strokeFrame.current = null;
    }
    const points = strokeRef.current;
    strokeRef.current = [];
    setStroke(null);
    return points;
  }

  function handleMouseUp() {
    if (!drawingRef.current) return;
    const points = endStroke();
    if (points.length > 0 && onStrokeEnd) {
      onStrokeEnd(points);
    }
  }

  /**
   * 指针滑出画布 ≠ 松手。
   *
   * 以前这里复用了 handleMouseUp，于是「手抖出界」也等于「提交选区」：
   * 半截笔迹被写到服务端，用户得再花一次撤销去擦掉。
   * 滑出画布一律**丢弃**当前笔迹；松开鼠标时指针还在画布内才会提交。
   */
  function handleMouseLeave() {
    if (!drawingRef.current) return;
    endStroke();
  }

  const brushWidthPx = Math.max(
    2,
    Math.min(canvasWidth, canvasHeight) * brushRadius,
  );
  const markerRadius = Math.max(4, Math.min(canvasWidth, canvasHeight) * 0.008);
  // 裁剪/选区模式下手柄让位：此时鼠标属于工具，不属于图层
  const directManipulation = selectionMode === "off" && !cropMode;

  return (
    // 根节点吃满可用区域：fit 的倍率就是按这个盒子的宽高算的。
    // 适应模式 overflow-hidden（尺寸已算到装得下）；手动放大后允许滚动看细节，
    // 但滚动条 UI 一律隐藏（scrollbar-none）—— 那条 bar 的出现条件
    // （纵向滚动条挤压宽度 → 横向也冒出来）对用户来说就是「莫名多了条滚动条」。
    <div
      ref={boxRef}
      // 放大后允许滚动看细节；滚动条 UI 隐藏（见下方注释），改用空格拖拽平移。
      // 手动放大时给容器 tabIndex：滚动条藏了，键盘用户需要一个能聚焦的地方
      // 才能用方向键滚动 —— 鼠标滚轮和空格拖拽他们都够不着。适应模式装得下，
      // 不可滚动，就不加这个多余的 Tab 停靠点。
      tabIndex={zoom === null ? undefined : 0}
      role={zoom === null ? undefined : "group"}
      aria-label={zoom === null ? undefined : "画布（方向键滚动，空格加拖动平移）"}
      className={`relative h-full w-full scrollbar-none ${
        zoom === null ? "overflow-hidden" : "overflow-auto"
      } ${panning ? "cursor-grab" : ""}`}
    >
      <div className="flex h-max min-h-full w-max min-w-full items-center justify-center p-2">
      {scale === 0 ? (
        <div className="bg-soft rounded-card h-64 w-64 animate-pulse" />
      ) : (
        <div className="rounded-md shadow-2xl ring-1 ring-paper/10 overflow-hidden shrink-0">
          <Stage
            ref={stage}
            width={canvasWidth * scale}
            height={canvasHeight * scale}
            scaleX={scale}
            scaleY={scale}
            onClick={handleClick}
            onTap={handleClick}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onTouchMove={handleMouseMove}
            onTouchEnd={handleMouseUp}
          >
            <DocumentLayer doc={doc} images={images} interactive={directManipulation}
              hiddenLayerIds={hiddenLayerIds} failedAssetIds={failedAssetIds}
              previewAdjustments={previewAdjustments} displayScale={displayScale}
              onSelectLayer={onSelectLayer} onTransform={onTransform}
              commitDisabled={commitDisabled} getActiveAnchor={getActiveAnchor} />
            <KonvaLayer listening={directManipulation}>
              {/* 选区 overlay 与提示点：渲染属于画布，状态不属于文档 */}
              <MaskOverlay url={maskUrl ?? ""} />
              {markers.map((marker) => (
                <Group key={marker.index} listening={false}>
                  <Circle
                    x={marker.x * canvasWidth}
                    y={marker.y * canvasHeight}
                    radius={markerRadius}
                    fill="#ffffff"
                    stroke={SELECTION_COLOR}
                    strokeWidth={2}
                  />
                  <Circle
                    x={marker.x * canvasWidth}
                    y={marker.y * canvasHeight}
                    radius={markerRadius * 0.4}
                    fill={SELECTION_COLOR}
                  />
                </Group>
              ))}

              {/* 变换框：图像层与文字层均支持画布内直接操控；文字层四角等比缩字号、左右边调宽换行 */}
              <Transformer
                ref={transformerRef}
                rotateEnabled={directManipulation && !commitDisabled}
                flipEnabled={false}
                keepRatio={selectedIsText}
                enabledAnchors={
                  selectedIsText
                    ? [
                        "top-left",
                        "top-right",
                        "middle-left",
                        "middle-right",
                        "bottom-left",
                        "bottom-right",
                      ]
                    : [
                        "top-left",
                        "top-center",
                        "top-right",
                        "middle-left",
                        "middle-right",
                        "bottom-left",
                        "bottom-center",
                        "bottom-right",
                      ]
                }
                anchorSize={8}
                anchorCornerRadius={2}
                anchorStroke="#2563eb"
                anchorFill="#ffffff"
                borderStroke="#2563eb"
                borderStrokeWidth={1.5}
                rotateAnchorOffset={26}
                rotateAnchorCursor="grab"
                boundBoxFunc={(oldBox, nextBox) => {
                  if (selectedIsText) {
                    if (nextBox.width < 32 || nextBox.height < 20) return oldBox;
                    return nextBox;
                  }
                  if (nextBox.width < 16 || nextBox.height < 16) return oldBox
                  // 以中心缩放：Transformer 默认把对角锚点钉死（拖右下角时左上角不动），
                  // 这里把新框平移到与旧框同心 —— 拖任何一个角，图都围绕自身中心缩。
                  const centerX = oldBox.x + oldBox.width / 2
                  const centerY = oldBox.y + oldBox.height / 2
                  return {
                    ...nextBox,
                    x: centerX - nextBox.width / 2,
                    y: centerY - nextBox.height / 2,
                  }
                }}
              />
            </KonvaLayer>

            {/* 裁剪框独立一层：拖动它不该牵动别的图层 */}
            {cropMode && cropBox && onCropBoxChange && (
              <CropOverlay
                canvas={doc.canvas}
                box={cropBox}
                ratio={cropRatio}
                scale={scale}
                onChange={onCropBoxChange}
              />
            )}

            {/* 正在画的笔迹预览：纯视觉反馈，松手才交给服务端 */}
            {stroke && stroke.length > 0 && (
              <KonvaLayer listening={false}>
                <Line
                  points={stroke.flatMap((p) => [
                    p.x * canvasWidth,
                    p.y * canvasHeight,
                  ])}
                  stroke="rgba(95, 152, 173, 0.55)"
                  strokeWidth={brushWidthPx}
                  lineCap="round"
                  lineJoin="round"
                />
              </KonvaLayer>
            )}
          </Stage>
        </div>
      )}
      </div>

      {loading && (
        <span className="text-faint absolute top-3 left-3 text-xs">
          素材加载中…
        </span>
      )}
      {selectionBusy && (
        <span className="border-line bg-paper text-muted absolute top-3 right-3 rounded-card border px-2 py-1 text-xs shadow-sm">
          选区计算中…
        </span>
      )}
    </div>
  );
}

const SELECTION_COLOR = "#5f98ad";
