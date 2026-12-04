"""同源对象存储反向代理（/_s3）。

局域网或容器部署时，内网 MinIO（如 127.0.0.1:7413 / minio:9000）对外部设备不可达；
通过本路由同源代理已签名请求，既让局域网设备免配置直读/直传对象存储，
又避免把 MinIO 端口直接暴露到外部网络。
"""

from __future__ import annotations

import httpx
from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from app.config import get_settings

router = APIRouter(tags=["storage"])

_COMMON_REQUEST_HEADERS = (
    "range",
    "if-none-match",
    "if-modified-since",
    "if-match",
    "if-unmodified-since",
)
_PUT_REQUEST_HEADERS = (
    "content-type",
    "content-length",
    "content-md5",
)
_RESPONSE_HEADERS = (
    "content-type",
    "content-length",
    "etag",
    "last-modified",
    "cache-control",
    "content-range",
    "accept-ranges",
    "content-disposition",
)
_PROXY_PREFIX = "/_s3/"
_TRAVERSAL_SEGMENTS = frozenset({".", "..", "%2e", "%2e%2e", ".%2e", "%2e."})


def _resolve_raw_object_path(request: Request, object_path: str, bucket: str) -> str:
    """校验桶边界与路径安全，并尽量保留 raw_path 的原始百分号编码以通过 SigV4 验签。"""
    if not object_path or "\\" in object_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

    parts = object_path.split("/")
    if len(parts) < 2 or parts[0] != bucket or any(p in ("", ".", "..") for p in parts):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

    raw_path = request.scope.get("raw_path")
    if isinstance(raw_path, bytes) and raw_path:
        decoded_raw = raw_path.decode("latin-1")
        if decoded_raw.startswith(_PROXY_PREFIX):
            raw_object_path = decoded_raw[len(_PROXY_PREFIX) :]
            raw_parts = raw_object_path.split("/")
            if (
                "\\" in raw_object_path
                or "%5c" in raw_object_path.lower()
                or len(raw_parts) < 2
                or any(seg == "" or seg.lower() in _TRAVERSAL_SEGMENTS for seg in raw_parts)
            ):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
            return raw_object_path

    return object_path


def _pick_headers(source, allowed: tuple[str, ...]) -> dict[str, str]:
    headers: dict[str, str] = {}
    for name in allowed:
        val = source.get(name)
        if val is not None:
            headers[name] = val
    return headers


async def _close_upstream(upstream: httpx.Response, client: httpx.AsyncClient) -> None:
    try:
        await upstream.aclose()
    finally:
        await client.aclose()


@router.api_route("/_s3/{object_path:path}", methods=["GET", "HEAD", "PUT"], include_in_schema=False)
async def proxy_s3_object(object_path: str, request: Request) -> Response:
    settings = get_settings()

    if request.method == "PUT" and settings.asset_upload_mode != "presigned":
        raise HTTPException(status_code=status.HTTP_405_METHOD_NOT_ALLOWED, detail="Method Not Allowed")

    raw_object_path = _resolve_raw_object_path(request, object_path, settings.s3_bucket)

    query = request.url.query
    if not query or "X-Amz-Signature=" not in query:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    upstream_url = f"{settings.s3_endpoint.rstrip('/')}/{raw_object_path}?{query}"

    allowed_req_headers = _COMMON_REQUEST_HEADERS
    if request.method == "PUT":
        allowed_req_headers = _COMMON_REQUEST_HEADERS + _PUT_REQUEST_HEADERS
    forward_headers = _pick_headers(request.headers, allowed_req_headers)

    if request.method == "PUT":
        max_bytes = settings.asset_max_size_mb * 1024 * 1024
        chunks: list[bytes] = []
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > max_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail=f"文件超过 {settings.asset_max_size_mb}MB 上限",
                )
            chunks.append(chunk)
        body = b"".join(chunks)

        async with httpx.AsyncClient(
            trust_env=False,
            follow_redirects=False,
            timeout=httpx.Timeout(30.0, read=60.0),
        ) as client:
            try:
                upstream = await client.put(upstream_url, headers=forward_headers, content=body)
            except httpx.HTTPError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"对象存储上游不可达：{exc}",
                ) from exc
            resp_headers = _pick_headers(upstream.headers, _RESPONSE_HEADERS)
            return Response(
                content=upstream.content,
                status_code=upstream.status_code,
                headers=resp_headers,
            )

    client = httpx.AsyncClient(
        trust_env=False,
        follow_redirects=False,
        timeout=httpx.Timeout(30.0, read=60.0),
    )
    try:
        req = client.build_request(request.method, upstream_url, headers=forward_headers)
        upstream = await client.send(req, stream=True)
    except httpx.HTTPError as exc:
        await client.aclose()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"对象存储上游不可达：{exc}",
        ) from exc
    except Exception:
        await client.aclose()
        raise

    resp_headers = _pick_headers(upstream.headers, _RESPONSE_HEADERS)
    return StreamingResponse(
        upstream.aiter_bytes(),
        status_code=upstream.status_code,
        headers=resp_headers,
        background=BackgroundTask(_close_upstream, upstream, client),
    )
