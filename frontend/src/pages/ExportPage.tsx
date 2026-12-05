/**
 * 导出物料页。
 *
 * 与顶栏的「下载 PNG」分工：
 *   - 顶栏 PNG：当前画布 1:1 原画，前端直出，零等待
 *   - 这里：把画布完整放进 1:1 / 4:5 / 9:16 三档投放位（补边不裁切），
 *     勾选后打包 ZIP（含 manifest.json）
 *
 * 尺寸图由服务端拍平生成（含调色/裁剪/旋转），所以生成后是「一批资产」，
 * 刷新页面不会保留 —— 重新生成即可，结果也挂在会话素材里。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  Empty,
  Result,
  Select,
  Skeleton,
} from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  DownloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";

import type { AssetOut } from "@/api/assets";
import { ApiError } from "@/api/client";
import {
  DELIVERY_RATIOS,
  RATIO_SIZES,
  createExportSizes,
  downloadExportZip,
} from "@/api/exports";
import type { DeliveryRatio } from "@/api/exports";
import { getSession, listSessions } from "@/api/sessions";
import type { SessionOut } from "@/api/sessions";
import { topmostVisibleImageLayer } from "@/domain/layerDoc";

export default function ExportPage() {
  const { sessionId = "" } = useParams();
  return <SessionExport key={sessionId} sessionId={sessionId} />;
}

function SessionExport({ sessionId }: { sessionId: string }) {
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const active = useRef(false);
  const downloadController = useRef<AbortController | null>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      downloadController.current?.abort();
    };
  }, []);

  const session = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => getSession(sessionId),
    enabled: Boolean(sessionId),
    retry: false,
  });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: listSessions });

  const [ratios, setRatios] = useState<DeliveryRatio[]>([...DELIVERY_RATIOS]);
  const [items, setItems] = useState<AssetOut[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [packing, setPacking] = useState(false);

  const generate = useMutation({
    mutationFn: () => createExportSizes(sessionId, ratios),
    onSuccess: (result) => {
      if (!active.current) return;
      setItems(result.items);
      setSelected(result.items.map((item) => item.id));
      message.success(`已生成 ${result.items.length} 张投放尺寸`);
    },
    onError: (error) => {
      if (active.current) message.error(error.message);
    },
  });

  const data = session.data as SessionOut | undefined;
  const coverUrl = useMemo(() => {
    if (!data) return null;
    const layer = topmostVisibleImageLayer(data.doc);
    const assetId = layer?.source?.asset_id;
    return data.assets.find((asset) => asset.id === assetId)?.url ?? null;
  }, [data]);

  if (session.isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-8 py-10">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  if (session.isError && !(session.error instanceof ApiError && session.error.status === 404)) {
    return <Result status="error" title="编辑会话加载失败" subTitle={session.error.message}
      extra={<Button onClick={() => void session.refetch()}>重试</Button>}
    />;
  }

  if (session.isError || !data) {
    return (
      <Result
        status="404"
        title="找不到这个编辑会话"
        extra={
          <Link to="/assets">
            <Button type="primary">去素材库</Button>
          </Link>
        }
      />
    );
  }

  const allSelected = items.length > 0 && selected.length === items.length;

  function toggleRatio(ratio: DeliveryRatio) {
    setRatios((prev) =>
      prev.includes(ratio) ? prev.filter((item) => item !== ratio) : [...prev, ratio],
    );
  }

  function toggleItem(assetId: string) {
    setSelected((prev) =>
      prev.includes(assetId)
        ? prev.filter((id) => id !== assetId)
        : [...prev, assetId],
    );
  }

  async function pack() {
    if (selected.length === 0 || packing) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setPacking(true);
    try {
      await downloadExportZip(
        sessionId,
        selected,
        `${data?.title || "export"}-物料.zip`,
        controller.signal,
      );
      if (active.current) message.success(`已打包 ${selected.length} 张`);
    } catch (error) {
      if (active.current && !controller.signal.aborted) message.error((error as Error).message);
    } finally {
      if (active.current) setPacking(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto max-w-4xl px-3 py-6 sm:px-8 sm:py-8">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="m-0 text-xl font-semibold text-dark">导出物料</h1>
            <p className="mb-0 mt-1 text-sm text-ink-500">
              把当前画布完整放进投放比例（补边不裁切），勾选后打包下载。
            </p>
          </div>
          <Link
            to={`/editor/${sessionId}`}
            className="flex items-center gap-1.5 rounded-md border border-line bg-paper px-3 py-1.5 text-xs text-ink-600 no-underline transition-colors hover:bg-canvas hover:text-dark"
          >
            <ArrowLeftOutlined className="text-xs" />
            返回编辑器
          </Link>
        </div>

        {/* 当前会话 */}
        <section className="mb-5 rounded-lg border border-line bg-paper p-4">
          <div className="flex flex-wrap items-center gap-4">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={data.title}
                className="h-16 w-16 shrink-0 rounded-md object-cover ring-1 ring-line"
              />
            ) : (
              <div className="h-16 w-16 shrink-0 rounded-md bg-soft" />
            )}
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-sm font-medium text-dark">
                {data.title || "未命名会话"}
              </p>
              <p className="m-0 mt-1 text-xs text-ink-500">
                画布 {data.doc.canvas.width} × {data.doc.canvas.height}
              </p>
            </div>
            <Select
              value={sessionId}
              className="w-full sm:w-56"
              loading={sessions.isLoading}
              disabled={sessions.isError}
              placeholder="切换会话"
              options={(sessions.data ?? []).map((item) => ({
                value: item.id,
                label: item.title,
              }))}
              onChange={(id: string) => navigate(`/editor/${id}/export`)}
            />
          </div>
        </section>

        {sessions.isError && (
          <Alert className="mb-5" type="error" showIcon message="会话列表加载失败"
            description={sessions.error.message}
            action={<Button size="small" onClick={() => void sessions.refetch()}>重试</Button>}
          />
        )}

        {/* 投放尺寸 */}
        <section className="mb-5 rounded-lg border border-line bg-paper p-4">
          <h2 className="m-0 text-sm font-semibold text-dark">投放尺寸</h2>
          <p className="mb-3 mt-1 text-xs text-ink-500">
            完整放入目标画幅，不裁切；多出来的部分用画布背景色补齐。
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {DELIVERY_RATIOS.map((ratio) => {
              const active = ratios.includes(ratio);
              return (
                <button
                  key={ratio}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleRatio(ratio)}
                  className={`flex cursor-pointer flex-col items-start gap-1 rounded-md border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? "border-brand-400 bg-brand-soft/60"
                      : "border-line bg-paper hover:border-line-strong hover:bg-canvas"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium text-ink-800">
                    {active && <CheckOutlined className="text-xs text-brand" />}
                    {ratio}
                  </span>
                  <span className="font-mono text-xs text-ink-500 tabular-nums">
                    {RATIO_SIZES[ratio]}
                  </span>
                </button>
              );
            })}
          </div>

          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={generate.isPending}
            disabled={ratios.length === 0}
            onClick={() => generate.mutate()}
            className="mt-4 text-xs"
          >
            生成投放尺寸
          </Button>
        </section>

        {/* 导出清单 */}
        <section className="rounded-lg border border-line bg-paper p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="m-0 text-sm font-semibold text-dark">导出清单</h2>
              <p className="mb-0 mt-1 text-xs text-ink-500">
                勾选要进 ZIP 的图片，包内含 manifest.json（标题、张数、每张尺寸）。
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Checkbox
                checked={allSelected}
                indeterminate={selected.length > 0 && !allSelected}
                disabled={items.length === 0}
                onChange={() =>
                  setSelected(allSelected ? [] : items.map((item) => item.id))
                }
                className="text-xs"
              >
                全选
              </Checkbox>
              <Button
                type="primary"
                icon={<DownloadOutlined />}
                loading={packing}
                disabled={selected.length === 0}
                onClick={pack}
                className="text-xs"
              >
                打包 {selected.length} 张
              </Button>
            </div>
          </div>

          {items.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span className="text-xs text-muted">
                  还没有生成投放尺寸
                </span>
              }
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {items.map((item) => {
                const checked = selected.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleItem(item.id)}
                    className={`group relative cursor-pointer overflow-hidden rounded-md border bg-canvas transition-all ${
                      checked
                        ? "border-brand-500 ring-2 ring-brand-500/20"
                        : "border-line hover:border-line-strong"
                    }`}
                  >
                    <img
                      src={item.url}
                      alt={`${item.width}×${item.height}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-square w-full object-contain"
                    />
                    <span
                      className={`absolute left-2 top-2 flex h-4 w-4 items-center justify-center rounded-full border text-[9px] ${
                        checked
                          ? "border-brand-500 bg-brand-500 text-paper"
                          : "border-paper/80 bg-scrim/20 text-transparent"
                      }`}
                    >
                      <CheckOutlined />
                    </span>
                    <span className="absolute inset-x-0 bottom-0 bg-scrim/55 px-2 py-1 text-center font-mono text-xs text-paper tabular-nums">
                      {item.width} × {item.height}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
