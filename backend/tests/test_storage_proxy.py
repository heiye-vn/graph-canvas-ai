"""同源对象存储代理与预签名 URL 重写单元测试（离线，不连接真实 MinIO/DB）。"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import main as main_module
from app.config import get_settings
from app.routers import storage_proxy
from app.services import storage

pytestmark = pytest.mark.unit


@pytest.fixture()
def proxy_client():
    app = FastAPI()
    app.include_router(storage_proxy.router)
    return TestClient(app)


def test_main_app_registers_storage_proxy_before_spa_fallback(tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>spa-index</html>", encoding="utf-8")
    monkeypatch.setattr(main_module, "FRONTEND_DIST", tmp_path)

    app = main_module.create_app()
    client = TestClient(app)

    spa_res = client.get("/login")
    assert spa_res.status_code == 200
    assert "spa-index" in spa_res.text

    s3_res = client.get("/_s3/retouch-test/assets/a.png")
    assert s3_res.status_code == 403


def test_rewrite_public_url_variants(monkeypatch):
    raw_url = "http://127.0.0.1:7413/retouch-test/assets/u1/a.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"
    try:
        monkeypatch.setenv("S3_PUBLIC_BASE_URL", "/_s3")
        get_settings.cache_clear()
        assert storage._rewrite_public_url(raw_url) == (
            "/_s3/retouch-test/assets/u1/a.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"
        )

        monkeypatch.setenv("S3_PUBLIC_BASE_URL", "/_s3/")
        get_settings.cache_clear()
        assert storage._rewrite_public_url(raw_url) == (
            "/_s3/retouch-test/assets/u1/a.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"
        )

        monkeypatch.setenv("S3_PUBLIC_BASE_URL", "")
        get_settings.cache_clear()
        assert storage._rewrite_public_url(raw_url) == raw_url

        monkeypatch.setenv("S3_PUBLIC_BASE_URL", "https://cdn.example.com/")
        get_settings.cache_clear()
        assert storage._rewrite_public_url(raw_url) == (
            "https://cdn.example.com/retouch-test/assets/u1/a.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"
        )
    finally:
        get_settings.cache_clear()


def test_proxy_get_forwards_signed_request_and_strips_sensitive_headers(
    proxy_client: TestClient, monkeypatch
):
    captured: dict = {}

    class FakeUpstreamResponse:
        status_code = 200
        headers = {
            "content-type": "image/png",
            "etag": '"etag-1"',
            "x-internal-secret": "should-not-leak",
        }

        async def aiter_bytes(self):
            yield b"\x89PNG\r\n"
            yield b"payload"

        async def aclose(self):
            captured["closed_upstream"] = True

    class FakeAsyncClient:
        def __init__(self, **kwargs):
            captured["client_kwargs"] = kwargs

        def build_request(self, method, url, headers=None):
            captured["method"] = method
            captured["url"] = url
            captured["headers"] = dict(headers or {})
            return object()

        async def send(self, req, stream=False):
            captured["stream"] = stream
            return FakeUpstreamResponse()

        async def aclose(self):
            captured["closed_client"] = True

    monkeypatch.setattr(storage_proxy.httpx, "AsyncClient", FakeAsyncClient)

    res = proxy_client.get(
        "/_s3/retouch-test/assets/u1/a.png?X-Amz-Signature=sig",
        headers={
            "Authorization": "Bearer secret-jwt",
            "Cookie": "session=abc",
            "Range": "bytes=0-10",
        },
    )

    assert res.status_code == 200
    assert res.content == b"\x89PNG\r\npayload"
    assert res.headers["content-type"] == "image/png"
    assert res.headers["etag"] == '"etag-1"'
    assert "x-internal-secret" not in res.headers

    assert captured["client_kwargs"]["trust_env"] is False
    assert captured["client_kwargs"]["follow_redirects"] is False
    assert captured["method"] == "GET"
    assert (
        captured["url"]
        == "http://127.0.0.1:7413/retouch-test/assets/u1/a.png?X-Amz-Signature=sig"
    )
    assert captured["stream"] is True
    assert captured["headers"] == {"range": "bytes=0-10"}
    assert "authorization" not in {k.lower() for k in captured["headers"]}
    assert "cookie" not in {k.lower() for k in captured["headers"]}
    assert captured.get("closed_upstream") is True
    assert captured.get("closed_client") is True


def test_proxy_rejects_foreign_bucket_and_traversal(proxy_client: TestClient):
    r_other_bucket = proxy_client.get("/_s3/other-bucket/a.png?X-Amz-Signature=sig")
    assert r_other_bucket.status_code == 404

    r_dotdot = proxy_client.get("/_s3/retouch-test/../secret?X-Amz-Signature=sig")
    assert r_dotdot.status_code == 404

    r_encoded_dotdot = proxy_client.get("/_s3/retouch-test/%2e%2e/secret?X-Amz-Signature=sig")
    assert r_encoded_dotdot.status_code == 404


def test_proxy_requires_signature_query(proxy_client: TestClient):
    res = proxy_client.get("/_s3/retouch-test/assets/a.png")
    assert res.status_code == 403


def test_proxy_rejects_put_when_upload_mode_is_backend_and_rejects_delete(
    proxy_client: TestClient,
):
    r_put = proxy_client.put(
        "/_s3/retouch-test/assets/a.png?X-Amz-Signature=sig",
        content=b"abc",
    )
    assert r_put.status_code == 405

    r_delete = proxy_client.delete("/_s3/retouch-test/assets/a.png?X-Amz-Signature=sig")
    assert r_delete.status_code == 405
