"""M4 的内置工具。

这一批刻意全是**只改文档、不动像素**的确定性工具：M6 才引入需要 GPU/CV 的
能力（抠图、局部重绘），在那之前先让「自然语言 → 工具 → 文档 → 画布」这条链路跑通。

每个工具都遵循同一形状：
    params（pydantic） → resolve_layer → 改文档 → ToolResult(新文档, 一句话结果)

返回**新文档**而不是就地修改，是为了让调用方（现在是 API，M5 起还有撤销栈）
统一决定「要不要落库」；工具自己不知道自己处在什么事务里。
"""

from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.layer_doc import Adjustments, Crop, TextContent, Transform
from app.services import layer_doc as L
from app.tools.base import ToolContext, ToolError, ToolResult, ToolSpec
from app.tools.registry import register

# 裁画布的最短边：再小就没有编辑意义了，而且 Stage/缩略图都会失去参照
_MIN_CANVAS_EDGE = 16


class LayerRef(BaseModel):
    """所有「作用于某个图层」的工具共用这一段参数。"""

    layer: str | None = Field(
        default=None,
        description="目标图层名或 id；不填则作用于当前选中的图层",
        json_schema_extra={"label": "目标图层"},
    )


def _target(ctx: ToolContext, ref: str | None):
    """解析目标图层；找不到时给出**有用的**错误信息（带上可选图层名）。"""
    try:
        return L.resolve_layer(ctx.doc, ref)
    except L.LayerNotFoundError as exc:
        names = [layer.name for layer in L.top_down(ctx.doc)] or ["（这个会话还没有图层）"]
        listing = "、".join(names)
        # LayerNotFoundError 的文案本身已经是「找不到匹配的图层」，别再套一层「找不到图层」
        if exc.ref is None:
            raise ToolError(
                f"没有可操作的可见图像层（可能被隐藏，或不是图片层）。"
                f"当前图层：{listing}",
                code="no_layer",
            ) from exc
        raise ToolError(
            f"找不到图层「{exc.ref}」。当前可选：{listing}", code="no_layer"
        ) from exc


def _layer_id(ctx: ToolContext, ref: str | None) -> uuid.UUID:
    return _target(ctx, ref).id


# ------------------------------------------------------------------ 调色


class AdjustColorParams(LayerRef):
    brightness: int = Field(
        default=0, ge=-100, le=100, description="明度，-100~100",
        json_schema_extra={"label": "明度"},
    )
    contrast: int = Field(
        default=0, ge=-100, le=100, description="对比度，-100~100",
        json_schema_extra={"label": "对比度"},
    )
    highlights: int = Field(
        default=0, ge=-100, le=100, description="高光，-100~100（只影响亮部）",
        json_schema_extra={"label": "高光"},
    )
    shadows: int = Field(
        default=0, ge=-100, le=100, description="阴影，-100~100（只影响暗部）",
        json_schema_extra={"label": "阴影"},
    )
    temperature: int = Field(
        default=0, ge=-100, le=100, description="色温，-100~100（正值为暖）",
        json_schema_extra={"label": "色温"},
    )
    tint: int = Field(
        default=0, ge=-100, le=100, description="色调，-100~100（正值为品红，负值为绿）",
        json_schema_extra={"label": "色调"},
    )
    saturation: int = Field(
        default=0, ge=-100, le=100, description="饱和度，-100~100",
        json_schema_extra={"label": "饱和度"},
    )
    vibrance: int = Field(
        default=0, ge=-100, le=100, description="自然饱和度，-100~100（少饱和的像素多改）",
        json_schema_extra={"label": "自然饱和度"},
    )
    sharpness: int = Field(
        default=0, ge=-100, le=100, description="锐化，-100~100",
        json_schema_extra={"label": "锐化"},
    )
    clarity: int = Field(
        default=0, ge=-100, le=100, description="清晰度，-100~100（更大半径的局部对比）",
        json_schema_extra={"label": "清晰度"},
    )
    vignette: int = Field(
        default=0, ge=0, le=100, description="晕影，0~100（越大四角越暗）",
        json_schema_extra={"label": "晕影"},
    )


async def adjust_color(params: AdjustColorParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(
        ctx.doc,
        layer.id,
        {
            "adjustments": Adjustments(
                brightness=params.brightness,
                contrast=params.contrast,
                highlights=params.highlights,
                shadows=params.shadows,
                temperature=params.temperature,
                tint=params.tint,
                saturation=params.saturation,
                vibrance=params.vibrance,
                sharpness=params.sharpness,
                clarity=params.clarity,
                vignette=params.vignette,
            )
        },
    )
    return ToolResult(doc, f"已调整「{layer.name}」的色彩与细节")


class SetOpacityParams(LayerRef):
    opacity: float = Field(
        default=1.0, ge=0, le=1, description="不透明度，0~1",
        json_schema_extra={"label": "不透明度"},
    )


async def set_opacity(params: SetOpacityParams, ctx: ToolContext) -> ToolResult:
    layer_id = _layer_id(ctx, params.layer)
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer_id, {"opacity": params.opacity})
    return ToolResult(doc, f"「{layer.name}」的不透明度已设为 {round(params.opacity * 100)}%")


class SetVisibleParams(LayerRef):
    visible: bool = Field(
        default=True, description="是否显示",
        json_schema_extra={"label": "显示"},
    )


async def set_layer_visible(params: SetVisibleParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer.id, {"visible": params.visible})
    return ToolResult(doc, f"「{layer.name}」已{'显示' if params.visible else '隐藏'}")


class RenameLayerParams(LayerRef):
    name: str = Field(
        default="", min_length=1, max_length=64, description="新的图层名",
        json_schema_extra={"label": "图层名"},
    )


async def rename_layer(params: RenameLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer.id, {"name": params.name})
    return ToolResult(doc, f"图层已改名为「{params.name}」")


# ------------------------------------------------------------------ 变换


class ReorderLayerParams(LayerRef):
    index: int = Field(
        default=0, ge=0, description="目标层级，0 为最底层",
        json_schema_extra={"label": "层级"},
    )


async def reorder_layer(params: ReorderLayerParams, ctx: ToolContext) -> ToolResult:
    layer_id = _layer_id(ctx, params.layer)
    layer = _target(ctx, params.layer)
    if params.index >= len(ctx.doc.layers):
        raise ToolError(f"层级越界：当前只有 {len(ctx.doc.layers)} 层")
    doc = L.reorder_layer(ctx.doc, layer_id, params.index)
    return ToolResult(doc, f"「{layer.name}」已移到第 {params.index} 层")


class MoveLayerParams(LayerRef):
    x: float = Field(default=0, description="横坐标（画布像素）", json_schema_extra={"label": "X"})
    y: float = Field(default=0, description="纵坐标（画布像素）", json_schema_extra={"label": "Y"})


async def move_layer(params: MoveLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer.id, {"transform": {"x": params.x, "y": params.y}})
    return ToolResult(doc, f"「{layer.name}」已移动到 ({params.x}, {params.y})")


class ResizeLayerParams(LayerRef):
    width: int = Field(
        default=0, ge=1, le=8192, description="宽度（像素）", json_schema_extra={"label": "宽度"}
    )
    height: int = Field(
        default=0, ge=1, le=8192, description="高度（像素）", json_schema_extra={"label": "高度"}
    )


async def resize_layer(params: ResizeLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(
        ctx.doc, layer.id, {"transform": {"width": params.width, "height": params.height}}
    )
    return ToolResult(doc, f"「{layer.name}」尺寸已改为 {params.width}×{params.height}")


class RotateLayerParams(LayerRef):
    degrees: float = Field(
        default=0, ge=-360, le=360, description="旋转角度",
        json_schema_extra={"label": "角度"},
    )


async def rotate_layer(params: RotateLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer.id, {"transform": {"rotation": params.degrees}})
    return ToolResult(doc, f"「{layer.name}」已旋转 {params.degrees}°")


class TransformLayerParams(LayerRef):
    """画布手势的落点：拖动 / 缩放 / 旋转松手后一次写回。

    为什么单独做一个工具而不是让前端连调 move + resize + rotate：
    一次手势在撤销栈里必须只有一条记录。三个工具 = 用户按一次撤销
    只退回手速的三分之一，看起来像「撤销坏了」。
    """

    x: float | None = Field(
        default=None, description="左上角横坐标（画布像素）",
        json_schema_extra={"label": "X"},
    )
    y: float | None = Field(
        default=None, description="左上角纵坐标（画布像素）",
        json_schema_extra={"label": "Y"},
    )
    width: float | None = Field(
        default=None, gt=0, le=8192, description="宽度（画布像素）",
        json_schema_extra={"label": "宽度"},
    )
    height: float | None = Field(
        default=None, gt=0, le=8192, description="高度（画布像素）",
        json_schema_extra={"label": "高度"},
    )
    rotation: float | None = Field(
        default=None, ge=-360, le=360, description="旋转角度（绕图层中心）",
        json_schema_extra={"label": "角度"},
    )
    font_size: int | None = Field(
        default=None,
        gt=0,
        le=512,
        description="文字层等比缩放后的字号（界面手势回填）",
        json_schema_extra={"label": "字号", "agent_hidden": True},
    )


async def transform_layer(params: TransformLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    transform_patch = {
        key: value
        for key, value in {
            "x": params.x,
            "y": params.y,
            "width": params.width,
            "height": params.height,
            "rotation": params.rotation,
        }.items()
        if value is not None
    }
    update_patch: dict[str, Any] = {}
    if transform_patch:
        update_patch["transform"] = transform_patch
    if params.font_size is not None and layer.type == "text" and layer.text is not None:
        update_patch["text"] = {
            **layer.text.model_dump(),
            "font_size": params.font_size,
        }
    if not update_patch:
        raise ToolError("没有需要修改的变换参数", code="no_params")

    doc = L.update_layer(ctx.doc, layer.id, update_patch)
    return ToolResult(doc, f"「{layer.name}」的变换已更新")


# ------------------------------------------------------------------ 裁剪与翻转


class CropLayerParams(LayerRef):
    x: int = Field(
        default=0, ge=0, description="裁剪区左上角横坐标（素材原始像素）",
        json_schema_extra={"label": "左边缘"},
    )
    y: int = Field(
        default=0, ge=0, description="裁剪区左上角纵坐标（素材原始像素）",
        json_schema_extra={"label": "上边缘"},
    )
    width: int = Field(
        gt=0, le=8192, description="裁剪宽度（像素）", json_schema_extra={"label": "宽度"}
    )
    height: int = Field(
        gt=0, le=8192, description="裁剪高度（像素）", json_schema_extra={"label": "高度"}
    )
    # 下面四个是**界面专用**：画布上拉框裁剪时，裁剪块要留在原来的位置、
    # 保持原来的视觉尺寸。模型不会知道画布坐标，所以对模型隐藏。
    place_at_x: float | None = Field(
        default=None,
        description="裁剪后图层左上角在画布上的 X；界面拉框裁剪时回填",
        json_schema_extra={"label": "画布 X", "agent_hidden": True},
    )
    place_at_y: float | None = Field(
        default=None,
        description="裁剪后图层左上角在画布上的 Y；界面拉框裁剪时回填",
        json_schema_extra={"label": "画布 Y", "agent_hidden": True},
    )
    display_width: float | None = Field(
        default=None,
        gt=0,
        description="裁剪后图层的显示宽度（画布像素）；不填则用裁剪区像素",
        json_schema_extra={"label": "显示宽度", "agent_hidden": True},
    )
    display_height: float | None = Field(
        default=None,
        gt=0,
        description="裁剪后图层的显示高度（画布像素）；不填则用裁剪区像素",
        json_schema_extra={"label": "显示高度", "agent_hidden": True},
    )


async def crop_layer(params: CropLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    transform: dict[str, float] = {}
    if params.display_width is not None:
        transform["width"] = params.display_width
    if params.display_height is not None:
        transform["height"] = params.display_height
    if params.place_at_x is not None:
        transform["x"] = params.place_at_x
    if params.place_at_y is not None:
        transform["y"] = params.place_at_y
    if not transform:
        # 显示尺寸同步为裁剪尺寸：裁下来的那一块按原大小放下，
        # 而不是把 100×100 的裁剪区拉满原本 1000×1000 的框（那是缩放，不是裁剪）
        transform = {"width": params.width, "height": params.height}

    doc = L.update_layer(
        ctx.doc,
        layer.id,
        {
            "crop": Crop(x=params.x, y=params.y, width=params.width, height=params.height),
            "transform": transform,
        },
    )
    return ToolResult(doc, f"「{layer.name}」已裁剪为 {params.width}×{params.height}")


class CropCanvasParams(BaseModel):
    """裁画布：归一化矩形（0~1），裁完画布变小、图层只平移。

    为什么不接受像素坐标：界面上的裁剪框是按当前画布算的，
    而 draw 的缩放、图层是否铺满都会动摇「像素」这个基准。
    归一化之后，前端只报「裁掉哪一块比例」，服务端自己乘画布尺寸。
    """

    x: float = Field(
        default=0, ge=0, le=1, description="裁剪框左边缘（画布宽度的比例）",
        json_schema_extra={"label": "左边缘"},
    )
    y: float = Field(
        default=0, ge=0, le=1, description="裁剪框上边缘（画布高度的比例）",
        json_schema_extra={"label": "上边缘"},
    )
    width: float = Field(
        default=1, gt=0, le=1, description="裁剪框宽度（画布宽度的比例）",
        json_schema_extra={"label": "宽度"},
    )
    height: float = Field(
        default=1, gt=0, le=1, description="裁剪框高度（画布高度的比例）",
        json_schema_extra={"label": "高度"},
    )


async def crop_canvas(params: CropCanvasParams, ctx: ToolContext) -> ToolResult:
    """按归一化矩形裁切画布。

    图层**只平移、不缩放**：裁切是「换个视口」，不是「把内容放大」。
    超出新画布的部分由渲染层按画布边界裁掉，文档里仍完整保留 ——
    撤销回来还是原来那张图。
    """
    canvas = ctx.doc.canvas
    left = max(0, round(params.x * canvas.width))
    top = max(0, round(params.y * canvas.height))
    width = min(canvas.width - left, round(params.width * canvas.width))
    height = min(canvas.height - top, round(params.height * canvas.height))
    if width < _MIN_CANVAS_EDGE or height < _MIN_CANVAS_EDGE:
        raise ToolError(
            f"裁剪区域太小：最短边需不小于 {_MIN_CANVAS_EDGE} 像素",
            code="crop_too_small",
        )

    updated = ctx.doc.model_copy(deep=True)
    for layer in updated.layers:
        layer.transform.x -= left
        layer.transform.y -= top
    updated.canvas.width = width
    updated.canvas.height = height
    # 重新校验（layers 是可变模型，直接改字段后走一遍 schema）
    from app.schemas.layer_doc import LayerDocument

    updated = LayerDocument.model_validate(updated.model_dump(mode="json"))
    return ToolResult(updated, f"画布已裁剪为 {width}×{height}")


class ResetCropParams(LayerRef):
    pass


async def reset_crop(params: ResetCropParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.update_layer(ctx.doc, layer.id, {"crop": None})
    return ToolResult(doc, f"「{layer.name}」已还原完整画布")


class FlipLayerParams(LayerRef):
    direction: Literal["horizontal", "vertical"] = Field(
        default="horizontal",
        description="翻转方向：horizontal 左右，vertical 上下",
        json_schema_extra={"label": "方向"},
    )


async def flip_layer(params: FlipLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    horizontal = params.direction == "horizontal"
    key = "flip_x" if horizontal else "flip_y"
    doc = L.update_layer(ctx.doc, layer.id, {"transform": {key: not getattr(layer.transform, key)}})
    return ToolResult(doc, f"「{layer.name}」已{'左右' if horizontal else '上下'}翻转")


# ------------------------------------------------------------------ 增删图层


def _estimate_text_box(
    text: str,
    font_size: int,
    canvas_width: int,
    canvas_height: int,
) -> tuple[int, int]:
    """按文案与字号估算紧凑且不会裁切的文本框尺寸（画布像素）。

    以前 add_text_layer 留空 width/height，渲染层会回退为整张画布尺寸并垂直居中，
    导致传入偏下坐标（如 y=480）时文字中心直接掉出画布底部不可见。
    """
    raw_lines = text.splitlines() or [text]
    max_box_w = max(120, int(canvas_width * 0.85))
    pad_x = max(24, int(font_size * 0.6))
    pad_y = max(16, int(font_size * 0.4))

    def _line_width(line: str) -> float:
        total = 0.0
        for ch in line:
            total += 0.62 * font_size if ord(ch) < 128 else 1.05 * font_size
        return total

    widest = max((_line_width(line) for line in raw_lines), default=float(font_size * 4))
    box_w = min(max_box_w, max(int(font_size * 2.5), int(round(widest)) + pad_x))
    usable_w = max(font_size, box_w - pad_x)

    wrapped_lines = 0
    for line in raw_lines:
        w = max(1.0, _line_width(line))
        wrapped_lines += max(1, int((w + usable_w - 1) // usable_w))

    line_h = font_size * 1.35
    box_h = min(canvas_height, max(int(font_size * 1.5), int(round(wrapped_lines * line_h)) + pad_y))
    return box_w, box_h


class AddTextLayerParams(BaseModel):
    text: str = Field(
        default="", min_length=1, max_length=2000, description="文字内容",
        json_schema_extra={"label": "文字"},
    )
    font_size: int = Field(
        default=48, gt=0, le=512, description="字号",
        json_schema_extra={"label": "字号"},
    )
    fill: str = Field(
        default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$",
        description="文字颜色，如 #ffffff（深色背景建议浅色，浅色背景建议深色）",
        json_schema_extra={"label": "颜色"},
    )
    x: float | None = Field(
        default=None, description="左上角横坐标（不填则水平居中）",
        json_schema_extra={"label": "X"},
    )
    y: float | None = Field(
        default=None, description="左上角纵坐标（不填则垂直居中）",
        json_schema_extra={"label": "Y"},
    )
    width: float | None = Field(
        default=None, gt=0, le=8192, description="文本框宽度（不填自动计算）",
        json_schema_extra={"label": "宽度", "agent_hidden": True},
    )
    height: float | None = Field(
        default=None, gt=0, le=8192, description="文本框高度（不填自动计算）",
        json_schema_extra={"label": "高度", "agent_hidden": True},
    )


async def add_text_layer(params: AddTextLayerParams, ctx: ToolContext) -> ToolResult:
    from app.schemas.layer_doc import Layer

    canvas_w = ctx.doc.canvas.width
    canvas_h = ctx.doc.canvas.height
    est_w, est_h = _estimate_text_box(params.text, params.font_size, canvas_w, canvas_h)
    width = float(params.width) if params.width is not None else float(est_w)
    height = float(params.height) if params.height is not None else float(est_h)

    max_x = max(0.0, canvas_w - width)
    max_y = max(0.0, canvas_h - height)
    x = round((canvas_w - width) / 2) if params.x is None else min(max(0.0, params.x), max_x)
    y = round((canvas_h - height) / 2) if params.y is None else min(max(0.0, params.y), max_y)

    layer_name = params.text.strip().splitlines()[0][:12] if params.text.strip() else "文字层"
    layer = Layer(
        name=layer_name or "文字层",
        type="text",
        transform=Transform(x=x, y=y, width=width, height=height),
        text=TextContent(text=params.text, font_size=params.font_size, fill=params.fill),
    )
    doc = L.set_active_layer(L.add_layer(ctx.doc, layer), layer.id)
    return ToolResult(doc, f"已添加文字层：「{params.text[:20]}」")


class SetLayerTextParams(LayerRef):
    """改文字层文案。图层缺省时作用于最上层可见的文字层。

    位置与字号刻意**不在参数里**（除非显式要改）：拆层产出的文字层
    位置来自 OCR 检测框，「文案可改且字体位置不变」（M7 DoD ②）
    靠的就是改文案不动几何。
    """

    text: str = Field(
        min_length=1, max_length=500, description="新的文案内容",
        json_schema_extra={"label": "文案"},
    )
    font_size: int | None = Field(
        default=None, gt=0, le=512, description="字号（不填保持不变）",
        json_schema_extra={"label": "字号"},
    )
    fill: str | None = Field(
        default=None, pattern=r"^#[0-9a-fA-F]{6}$", description="文字颜色（不填保持不变）",
        json_schema_extra={"label": "颜色"},
    )


async def set_layer_text(params: SetLayerTextParams, ctx: ToolContext) -> ToolResult:
    from app.schemas.layer_doc import TextContent

    if params.layer:
        layer = _target(ctx, params.layer)
    else:
        layer = L.topmost_visible_text_layer(ctx.doc)
        if layer is None:
            raise ToolError(
                "画布上没有文字图层：先用「拆层（同时拆出文字）」生成，或用「加文字」新建",
                code="no_text_layer",
            )
    if layer.type != "text" or layer.text is None:
        raise ToolError(f"「{layer.name}」不是文字图层，只能改文字层的文案", code="not_text")

    text = TextContent(
        text=params.text,
        font_size=params.font_size if params.font_size is not None else layer.text.font_size,
        fill=params.fill if params.fill is not None else layer.text.fill,
    )
    # 只改文案与名字，几何（transform）一律不动 —— 位置稳定性是 DoD ②
    doc = L.update_layer(
        ctx.doc,
        layer.id,
        {"text": text.model_dump(), "name": params.text[:12] or layer.name},
    )
    return ToolResult(doc, f"文字已改为：「{params.text[:20]}」")


class RemoveLayerParams(LayerRef):
    pass


async def remove_layer(params: RemoveLayerParams, ctx: ToolContext) -> ToolResult:
    layer = _target(ctx, params.layer)
    doc = L.remove_layer(ctx.doc, layer.id)
    return ToolResult(doc, f"已删除图层「{layer.name}」")


class AddImageLayerParams(BaseModel):
    """把素材库里的一张图加进会话。

    `asset_id` 标了 agent_hidden：**模型必须不知道它的存在**。
    它会自己编一个 UUID 出来；这个值只能由 UI 传入或服务端按上下文回填。
    """

    asset_id: str | None = Field(
        default=None,
        description="素材 id（由界面选择，不由模型填写）",
        json_schema_extra={"label": "素材", "agent_hidden": True},
    )
    name: str | None = Field(
        default=None, max_length=64, description="图层名；不填用素材类型默认名",
        json_schema_extra={"label": "图层名"},
    )


async def add_image_layer(params: AddImageLayerParams, ctx: ToolContext) -> ToolResult:
    from fastapi import HTTPException

    from app.schemas.layer_doc import Layer
    from app.services import assets as asset_service

    raw_asset_id = params.asset_id or ctx.pinned.get("asset_id")
    if not raw_asset_id:
        raise ToolError("缺少素材：请先在界面上选一张图", code="no_asset")
    try:
        asset_id = uuid.UUID(str(raw_asset_id))
    except (TypeError, ValueError) as exc:
        raise ToolError("素材 id 不合法，请重新选择素材", code="bad_asset") from exc
    # 引用写进文档前先验归属：越权/不存在的 id 会让拍平静默少一层
    if ctx.db is not None:
        try:
            await asset_service.get_asset(ctx.db, ctx.user_id, asset_id)
        except HTTPException as exc:
            raise ToolError("素材不存在或无权访问", code="asset_not_found") from exc

    doc = L.add_layer(
        ctx.doc,
        Layer(
            name=params.name or "图像层",
            type="image",
            source={"asset_id": asset_id},
        ),
    )
    return ToolResult(doc, "已把这张素材加为新的图像层")


class SwitchCurrentImageParams(LayerRef):
    pass


async def switch_current_image(params: SwitchCurrentImageParams, ctx: ToolContext) -> ToolResult:
    layer_id = _layer_id(ctx, params.layer)
    layer = _target(ctx, params.layer)
    doc = L.switch_current_image(ctx.doc, layer_id)
    return ToolResult(doc, f"已把「{layer.name}」设为当前图")


class SetCanvasBackgroundParams(BaseModel):
    color: str = Field(
        default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$", description="背景色，如 #ffffff",
        json_schema_extra={"label": "背景色"},
    )


async def set_canvas_background(params: SetCanvasBackgroundParams, ctx: ToolContext) -> ToolResult:
    doc = L.LayerDocument.model_validate(
        {
            **ctx.doc.model_dump(mode="json"),
            "canvas": {**ctx.doc.canvas.model_dump(mode="json"), "background": params.color},
        }
    )
    return ToolResult(doc, f"画布背景已改为 {params.color}")


# ------------------------------------------------------------------ 注册


def _tool(
    name: str,
    label: str,
    description: str,
    params_model: type[BaseModel],
    handler: Any,
    group: str,
) -> None:
    """注册一个内置工具。

    参数按固定顺序传是为了让下面那张清单**一眼能扫完**：
    加工具时照着上一行改，比对着一堆关键字参数找位置不容易漏。
    """
    register(
        ToolSpec(
            name=name,
            label=label,
            description=description,
            params_model=params_model,
            handler=handler,
            group=group,
        )
    )


def install_builtin_tools() -> None:
    _tool(
        "adjust_color", "调色",
        "调整某个图层的明度、对比度、饱和度、色温",
        AdjustColorParams, adjust_color, "调色",
    )
    _tool(
        "set_opacity", "不透明度",
        "设置图层的不透明度（0 完全透明，1 完全不透明）",
        SetOpacityParams, set_opacity, "图层",
    )
    _tool(
        "set_layer_visible", "显示/隐藏",
        "显示或隐藏某个图层",
        SetVisibleParams, set_layer_visible, "图层",
    )
    _tool(
        "rename_layer", "改名",
        "给图层改名",
        RenameLayerParams, rename_layer, "图层",
    )
    _tool(
        "reorder_layer", "调整层级",
        "把图层移到指定层级（0 为最底层）",
        ReorderLayerParams, reorder_layer, "图层",
    )
    _tool(
        "switch_current_image", "切换当前图",
        "把某张候选图设为当前图（其余候选自动隐藏）",
        SwitchCurrentImageParams, switch_current_image, "图层",
    )
    _tool(
        "remove_layer", "删除图层",
        "删除某个图层",
        RemoveLayerParams, remove_layer, "图层",
    )
    _tool(
        "add_image_layer", "加入素材",
        "把素材库里的一张图加进会话（素材由界面选择）",
        AddImageLayerParams, add_image_layer, "图层",
    )
    _tool(
        "move_layer", "移动",
        "移动图层到指定坐标",
        MoveLayerParams, move_layer, "变换",
    )
    _tool(
        "resize_layer", "尺寸",
        "调整图层的宽高",
        ResizeLayerParams, resize_layer, "变换",
    )
    _tool(
        "rotate_layer", "旋转",
        "旋转图层",
        RotateLayerParams, rotate_layer, "变换",
    )
    _tool(
        "transform_layer", "变换",
        "一次设置图层的位置、尺寸与旋转角度（画布手势的落点）",
        TransformLayerParams, transform_layer, "变换",
    )
    _tool(
        "add_text_layer", "加文字",
        "新增一个文字层（文案、字号、颜色、位置）",
        AddTextLayerParams, add_text_layer, "内容",
    )
    _tool(
        "set_canvas_background", "画布背景",
        "设置画布背景色",
        SetCanvasBackgroundParams, set_canvas_background, "画布",
    )
    _tool(
        "crop_layer", "裁剪",
        "裁剪某个图层到指定区域（按素材原始像素）",
        CropLayerParams, crop_layer, "变换",
    )
    _tool(
        "crop_canvas", "裁剪画布",
        "按归一化矩形裁剪整块画布：画布变小，图层只平移不缩放",
        CropCanvasParams, crop_canvas, "画布",
    )
    _tool(
        "reset_crop", "还原裁剪",
        "取消某个图层的裁剪，露出完整画面",
        ResetCropParams, reset_crop, "变换",
    )
    _tool(
        "flip_layer", "翻转",
        "左右或上下翻转某个图层（再执行一次可翻回来）",
        FlipLayerParams, flip_layer, "变换",
    )
    _tool(
        "set_layer_text", "改文字",
        "修改文字图层的文案，可选字号与颜色。未指定图层时改最上层可见文字。",
        SetLayerTextParams, set_layer_text, "编辑",
    )


install_builtin_tools()
