"""文字几何、拍平渲染与 LLM 友好报错离线单测。"""

from __future__ import annotations

import io
import uuid

import httpx
import openai
import pytest
from PIL import Image

import app.tools.builtins  # noqa: F401 - 确保内置工具已注册
from app.agent import llm as llm_module
from app.edits.render import flatten
from app.services import layer_doc as L
from app.services import tool_exec
from app.tools.base import ToolContext

pytestmark = pytest.mark.unit


def _ctx(width: int = 1024, height: int = 576) -> ToolContext:
    return ToolContext(
        doc=L.empty_doc(width, height),
        user_id=uuid.uuid4(),
        session_id=uuid.uuid4(),
    )


@pytest.mark.asyncio
async def test_add_text_layer_estimates_compact_box_and_centers_by_default():
    result = await tool_exec.invoke(
        "add_text_layer",
        {"text": "瑞士精密机械镂空腕表", "font_size": 32, "fill": "#ffffff"},
        _ctx(1024, 576),
    )
    layer = result.doc.layers[-1]
    assert layer.type == "text"
    assert layer.name == "瑞士精密机械镂空腕表"
    assert layer.transform.width is not None and 0 < layer.transform.width < 1024
    assert layer.transform.height is not None and 0 < layer.transform.height < 576
    assert 0 <= layer.transform.x <= 1024 - layer.transform.width
    assert 0 <= layer.transform.y <= 576 - layer.transform.height


@pytest.mark.asyncio
async def test_add_text_layer_clamps_out_of_bounds_position():
    result = await tool_exec.invoke(
        "add_text_layer",
        {"text": "产品描述文字", "font_size": 24, "fill": "#ffffff", "x": 980, "y": 560},
        _ctx(1024, 576),
    )
    layer = result.doc.layers[-1]
    assert layer.transform.width is not None and layer.transform.height is not None
    assert layer.transform.x + layer.transform.width <= 1024
    assert layer.transform.y + layer.transform.height <= 576


@pytest.mark.asyncio
async def test_transform_layer_updates_text_font_size_atomically():
    ctx = _ctx(1024, 576)
    added = await tool_exec.invoke(
        "add_text_layer",
        {"text": "标题", "font_size": 32, "fill": "#ffffff"},
        ctx,
    )
    layer = added.doc.layers[-1]
    updated = await tool_exec.invoke(
        "transform_layer",
        {
            "layer": str(layer.id),
            "x": 120,
            "y": 80,
            "width": 300,
            "height": 90,
            "rotation": 15,
            "font_size": 56,
        },
        ToolContext(doc=added.doc, user_id=ctx.user_id, session_id=ctx.session_id),
    )
    next_layer = updated.doc.layers[-1]
    assert (next_layer.transform.x, next_layer.transform.y) == (120, 80)
    assert (next_layer.transform.width, next_layer.transform.height) == (300, 90)
    assert next_layer.transform.rotation == 15
    assert next_layer.text is not None and next_layer.text.font_size == 56


@pytest.mark.asyncio
async def test_flatten_renders_visible_text_pixels_inside_canvas():
    ctx = _ctx(512, 256)
    doc = ctx.doc.model_copy(deep=True)
    doc.canvas.background = "#000000"
    added = await tool_exec.invoke(
        "add_text_layer",
        {"text": "HELLO 腕表", "font_size": 36, "fill": "#ffffff", "x": 40, "y": 180},
        ToolContext(doc=doc, user_id=ctx.user_id, session_id=ctx.session_id),
    )
    png_bytes = flatten(added.doc, {})
    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    bright_pixels = sum(1 for r, g, b in img.getdata() if r > 120 or g > 120 or b > 120)
    assert bright_pixels > 50


def test_describe_llm_error_translates_free_tier_quota():
    request = httpx.Request("POST", "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions")
    body = {
        "error": {
            "message": "Free quota exhausted.",
            "type": "AllocationQuota.FreeTierOnly",
            "code": "AllocationQuota.FreeTierOnly",
        },
        "request_id": "req-123",
    }
    exc = openai.PermissionDeniedError(
        "Error code: 403 - ...",
        response=httpx.Response(403, request=request),
        body=body,
    )
    text = llm_module._describe_llm_error(exc, model="qwen3.8-max-0902", base_url="https://dashscope.aliyuncs.com/compatible-mode/v1")
    assert "免费额度已用完" in text
    assert "[技术详情]" in text
    assert "AllocationQuota.FreeTierOnly" in text
    assert "req-123" in text
