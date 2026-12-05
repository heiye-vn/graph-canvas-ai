/**
 * 左侧对话与 Agent 多步执行面板。
 *
 * 1. 一轮对话 = 一条 AgentRun：用户指令气泡 + 计划卡片成对出现
 * 2. 气泡对比：用户实心品牌蓝（右）vs 系统白底卡片（左），扫一眼就能分清谁说的
 * 3. 长内容不截断：回复正文展开/收起，步骤说明完整换行显示
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Popover, Tag } from "antd";
import {
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleFilled,
  CloseOutlined,
  CopyOutlined,
  DownOutlined,
  EditOutlined,
  FileSearchOutlined,
  HistoryOutlined,
  LoadingOutlined,
  PlusOutlined,
  RedoOutlined,
  RightOutlined,
  SendOutlined,
  SyncOutlined,
} from "@ant-design/icons";

import {
  cancelPlan,
  confirmPlan,
  continuePlan,
  createPlan,
  getAgentRun,
  listSessionRuns,
  retryPlan,
} from "@/api/agent";
import type { AgentRun, PlanStep } from "@/api/agent";
import { listTools } from "@/api/tools";
import { parseAgentError } from "@/domain/errorFormat";
import { copyText } from "@/lib/clipboard";
import { isStreamInterrupted, useRunStream } from "@/hooks/useRunStream";
import { useCotStream } from "@/hooks/useCotStream";
import CoTStream from "@/components/agent/CoTStream";
import TraceModal from "@/components/agent/TraceModal";

interface ChatMessage {
  role: "user" | "agent";
  text?: string;
  runId?: string;
}

const SUGGESTIONS = [
  "把耳机拆成单独的图层",
  "去背景，然后垂直翻转一下",
  "局部替换成亮橙色，然后旋转30度",
  "把图调亮一点并水平翻转",
];

const RUN_STATUS_META: Record<
  AgentRun["status"],
  { text: string; color: string }
> = {
  planning: { text: "规划中", color: "processing" },
  awaiting_confirm: { text: "待确认", color: "gold" },
  running: { text: "执行中", color: "processing" },
  succeeded: { text: "已完成", color: "success" },
  failed: { text: "失败", color: "error" },
  cancelled: { text: "已取消", color: "default" },
};

/** 回复超过这个长度就折成三行，给「展开全文」 */
const REPLY_COLLAPSE_CHARS = 120;

/**
 * 一轮对话 = 一条 AgentRun（含 instruction 与 plan）。
 * 恢复现场时必须把用户指令一起还原：只贴计划卡片，用户就看不到自己说过什么。
 */
function runsToMessages(runs: AgentRun[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const run of runs) {
    const instruction = run.instruction?.trim();
    if (instruction) out.push({ role: "user", text: instruction });
    out.push({ role: "agent", runId: run.id });
  }
  return out;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? hhmm
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hhmm}`;
}

/**
 * 长文本展开/收起：短文本原样渲染（零开销），
 * 长文本默认折成三行，点「展开全文」看完整内容。
 */
function ExpandableText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  if (text.length <= REPLY_COLLAPSE_CHARS) {
    return (
      <p
        className={`m-0 select-text whitespace-pre-wrap wrap-break-word ${className ?? ""}`}
      >
        {text}
      </p>
    );
  }
  return (
    <div>
      <p
        className={`m-0 select-text whitespace-pre-wrap wrap-break-word ${expanded ? "" : "line-clamp-3"} ${className ?? ""}`}
      >
        {text}
      </p>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="mt-1 cursor-pointer text-xs font-medium text-brand transition-colors hover:text-brand-strong"
      >
        {expanded ? "收起" : "展开全文"}
      </button>
    </div>
  );
}

/** 轻量复制按钮：带 1.5s「已复制」状态反馈 */
function CopyActionButton({
  text,
  label = "复制",
  title = "复制到剪贴板",
  className = "",
}: {
  text: string;
  label?: string;
  title?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      onClick={() => void onCopy()}
      title={title}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs transition-colors ${className}`}
    >
      {copied ? <CheckOutlined className="text-success-600" /> : <CopyOutlined />}
      <span>{copied ? "已复制" : label}</span>
    </button>
  );
}

/** 友好报错告警块：人话摘要 + 默认折叠的技术详情 + 一键复制 */
function FriendlyErrorBox({ rawError }: { rawError: string }) {
  const [showDetail, setShowDetail] = useState(false);
  const { summary, detail } = useMemo(() => parseAgentError(rawError), [rawError]);

  return (
    <div className="space-y-2 rounded-lg border border-danger-200 bg-danger-50/75 p-2.5 text-xs">
      <p className="m-0 select-text leading-relaxed font-medium text-danger-700">
        {summary}
      </p>
      {detail && (
        <div className="space-y-1.5 border-t border-danger-200/70 pt-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDetail((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-danger-600/90 transition-colors hover:text-danger-700"
            >
              {showDetail ? (
                <DownOutlined className="text-[10px]" />
              ) : (
                <RightOutlined className="text-[10px]" />
              )}
              <span>{showDetail ? "收起技术详情" : "查看技术详情"}</span>
            </button>
            <CopyActionButton
              text={detail}
              label="复制报错"
              title="复制完整错误信息用于排查"
              className="text-[11px] text-danger-600/90 hover:bg-danger-100/70 hover:text-danger-700"
            />
          </div>
          {showDetail && (
            <pre className="m-0 max-h-36 overflow-auto rounded bg-paper/90 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-ink-600 select-text border border-danger-200/60">
              {detail}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatPanel({
  sessionId,
  onChanged,
  onQueuedRun,
}: {
  sessionId: string;
  /** 任何步骤落地后通知外层（画布文档变了） */
  onChanged?: () => void;
  /** Agent 触发了排队型任务（局部编辑/拆层等）：外层凭 run_id 挂进度条 */
  onQueuedRun?: (runId: string, tool: string) => void;
}) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** 历史是否已灌入过：点过「新对话」或已恢复过就不再回灌，否则清空后又被填满 */
  const restoredRef = useRef(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 从「历史」跳转过来的那一轮，滚动定位并高亮 */
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  // 工具中文名映射（复用全局 /api/tools 缓存，零额外请求）
  const toolsQuery = useQuery({ queryKey: ["tools"], queryFn: listTools });
  const toolLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of toolsQuery.data?.items ?? []) {
      map[item.name] = item.label;
    }
    return map;
  }, [toolsQuery.data]);

  function fillInput(text: string) {
    setInput(text);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  // 恢复现场：这个会话的历史对话轮
  const history = useQuery({
    queryKey: ["agentRuns", sessionId],
    queryFn: () => listSessionRuns(sessionId),
    enabled: Boolean(sessionId),
  });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (restoredRef.current) return;
    const runs = history.data ?? [];
    if (runs.length === 0) return;
    // 用户抢在历史返回前已经开口了：本地对话优先，历史通过「历史」面板回看
    if (messagesRef.current.length > 0) {
      restoredRef.current = true;
      return;
    }
    restoredRef.current = true;
    setMessages(runsToMessages(runs));
  }, [history.data]);

  // 从「历史」选中某一轮后滚动定位（卡片内容是异步载入的，落定后再校正一次）
  useEffect(() => {
    if (!activeRunId) return;
    const scrollToTarget = (smooth: boolean) => {
      const el = listRef.current?.querySelector(
        `[data-run-id="${activeRunId}"]`,
      );
      if (!el) return;
      el.scrollIntoView(
        smooth ? { block: "center", behavior: "smooth" } : { block: "center" },
      );
    };
    const first = window.setTimeout(() => scrollToTarget(true), 80);
    const settle = window.setTimeout(() => scrollToTarget(false), 400);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(settle);
    };
  }, [activeRunId, messages]);

  useEffect(() => {
    // 刚从历史定位过来时不要抢滚动，否则会被拽回底部
    if (activeRunId) return;
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, activeRunId]);

  const plan = useMutation({
    mutationFn: (instruction: string) => createPlan(sessionId, instruction),
    onSuccess: (run) => {
      void queryClient.invalidateQueries({
        queryKey: ["agentRuns", sessionId],
      });
      setMessages((prev) => [...prev, { role: "agent", runId: run.id }]);
    },
    onError: (error) => {
      setMessages((prev) => [
        ...prev,
        { role: "agent", text: (error as Error).message },
      ]);
    },
  });

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || plan.isPending) return;
    restoredRef.current = true;
    setActiveRunId(null);
    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    plan.mutate(trimmed);
  }

  /** 新对话：只清空当前视图，历史仍留在服务端，「历史」里可以回看 */
  function startNewChat() {
    restoredRef.current = true;
    setMessages([]);
    setInput("");
    setActiveRunId(null);
    setHistoryOpen(false);
  }

  /** 从历史里挑一轮：恢复完整对话流并定位到那一轮 */
  function jumpToRun(runId: string) {
    const runs = history.data ?? [];
    restoredRef.current = true;
    setMessages(runsToMessages(runs));
    setActiveRunId(runId);
    setHistoryOpen(false);
  }

  const busy = plan.isPending;

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas/60">
      {/* 顶栏：标题 + 两个动作。不做胶囊分段控件 —— 那是模板，不是产品 */}
      <div className="flex shrink-0 items-center justify-between border-b border-line bg-paper px-4 py-2.5">
        <span className="text-[13px] font-semibold text-ink-700">对话</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={startNewChat}
            disabled={busy}
            title="新对话"
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-500 transition-colors hover:bg-soft hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PlusOutlined className="text-[10px]" />
            <span>新对话</span>
          </button>
          <Popover
            trigger="click"
            placement="bottomRight"
            arrow={false}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            content={
              history.isError ? (
                <Alert
                  type="error"
                  showIcon
                  message="对话历史加载失败"
                  description={history.error.message}
                  action={
                    <Button size="small" onClick={() => void history.refetch()}>
                      重试
                    </Button>
                  }
                />
              ) : (
                <HistoryList
                  runs={history.data ?? []}
                  loading={history.isLoading}
                  activeRunId={activeRunId}
                  onPick={jumpToRun}
                />
              )
            }
          >
            <button
              type="button"
              disabled={busy}
              title="历史对话"
              className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-500 transition-colors hover:bg-soft hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <HistoryOutlined className="text-xs" />
              <span>历史</span>
            </button>
          </Popover>
        </div>
      </div>

      {/* 消息与执行卡片流 */}
      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4"
      >
        {history.isError && (
          <Alert
            type="error"
            showIcon
            message="对话历史加载失败"
            description={history.error.message}
            action={
              <Button size="small" onClick={() => void history.refetch()}>
                重试
              </Button>
            }
          />
        )}
        {messages.length === 0 &&
          !history.isError &&
          (history.isLoading ? (
            <div className="flex items-center gap-2 p-3 text-[13px] text-muted">
              <LoadingOutlined />
              <span>对话载入中…</span>
            </div>
          ) : (
            <div className="pt-2">
              <p className="m-0 text-[15px] font-semibold text-ink-800">
                想怎么改这张图？
              </p>
              <p className="m-0 mt-1 text-xs leading-relaxed text-muted">
                用大白话说就行，支持多步指令，AI 会先列出执行计划等你确认。
              </p>
              <div className="mt-4 flex flex-col gap-1">
                {SUGGESTIONS.map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => send(text)}
                    className="group flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-left text-[13px] text-ink-600 transition-colors hover:bg-paper hover:text-brand hover:shadow-xs"
                  >
                    <span>{text}</span>
                    <span className="text-muted transition-all group-hover:translate-x-0.5 group-hover:text-brand">
                      →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}

        {messages.map((message, index) =>
          message.role === "user" ? (
            <div key={index} className="group flex flex-col items-end gap-1">
              <div className="max-w-[85%] select-text rounded-2xl rounded-br-md bg-brand px-3.5 py-2.5 text-[13px] leading-relaxed text-paper shadow-sm whitespace-pre-wrap wrap-break-word">
                {message.text}
              </div>
              {message.text && (
                <div className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
                  <CopyActionButton
                    text={message.text}
                    label="复制"
                    title="复制这条指令"
                    className="text-[11px] text-muted hover:bg-soft hover:text-ink-700"
                  />
                  <button
                    type="button"
                    onClick={() => fillInput(message.text!)}
                    title="填入输入框重新编辑发送"
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-soft hover:text-ink-700"
                  >
                    <EditOutlined />
                    <span>复用</span>
                  </button>
                </div>
              )}
            </div>
          ) : message.runId ? (
            <div
              key={index}
              data-run-id={message.runId}
              className={
                activeRunId === message.runId
                  ? "rounded-xl ring-1 ring-brand-300/80 transition-shadow"
                  : "rounded-xl"
              }
            >
              <PlanCard
                runId={message.runId}
                toolLabels={toolLabels}
                onQueuedRun={onQueuedRun}
                onChanged={onChanged}
              />
            </div>
          ) : (
            <FriendlyErrorBox
              key={index}
              rawError={message.text || "请求发送失败，请稍后重试。"}
            />
          ),
        )}
      </div>

      {/* 底部输入区 */}
      <div className="shrink-0 border-t border-line bg-paper p-3.5">
        <div className="rounded-xl border border-line bg-canvas/50 p-2.5 transition-all focus-within:border-brand-400 focus-within:bg-paper focus-within:shadow-xs">
          <textarea
            ref={inputRef}
            value={input}
            aria-label="编辑指令"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
                return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="说明要怎么改，例如：去背景再水平翻转"
            disabled={busy}
            rows={2}
            className="textarea-auto-grow min-h-[2.5lh] max-h-[8lh] w-full resize-none border-none bg-transparent p-0 text-[13px] leading-relaxed text-ink-800 placeholder-ink-400 outline-none"
          />
          <div className="mt-1.5 flex items-center justify-between border-t border-soft pt-2">
            <span className="text-xs text-muted">
              回车发送 · Shift + 回车换行
            </span>
            <Button
              type="primary"
              size="small"
              icon={<SendOutlined />}
              loading={busy}
              disabled={input.trim().length === 0}
              onClick={() => send(input)}
              className="h-7! px-3! text-[13px]! rounded-lg!"
            >
              发送
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 单条计划卡片：状态头 + 错误块 + CoT + 回复正文 + 步骤列表 + 动作栏 */
function PlanCard({
  runId,
  toolLabels,
  onQueuedRun,
  onChanged,
}: {
  runId: string;
  toolLabels: Record<string, string>;
  onQueuedRun?: (runId: string, tool: string) => void;
  onChanged?: () => void;
}) {
  const [run, setRun] = useState<AgentRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const reportedRef = useRef<string | null>(null);
  const [cotEpoch, setCotEpoch] = useState(0);
  const cot = useCotStream(runId, true, cotEpoch);

  const load = useCallback(async () => {
    try {
      setRun(await getAgentRun(runId));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshOnClose = useRef(false);
  useEffect(() => {
    if (cot.closed && !refreshOnClose.current) {
      refreshOnClose.current = true;
      void load();
    }
    if (!cot.closed) refreshOnClose.current = false;
  }, [cot.closed, load]);

  const watching = run?.plan.find(
    (step) =>
      step.status === "queued" && step.run_id && step.tool !== "text_to_image",
  );
  const stream = useRunStream(watching?.run_id ?? null);
  // 流断了但任务还没到终态：useRunStream 已用 REST 兜过一次真实状态，
  // 兜底也没拿到时这里给出提示与重连入口，而不是让卡片永远转圈。
  const interrupted = Boolean(watching) && isStreamInterrupted(stream);

  useEffect(() => {
    if (watching?.run_id && reportedRef.current !== watching.run_id) {
      reportedRef.current = watching.run_id;
      onQueuedRun?.(watching.run_id, watching.tool);
    }
  }, [watching, onQueuedRun]);

  useEffect(() => {
    if (!watching?.run_id || !stream.closed || busy) return;
    // status 为 null 只有两种可能：流刚订阅还没收到快照（closed 不会为真），
    // 或断流后 REST 兜底也失败了 —— 后者不能在这里 continuePlan，
    // 因为我们并不知道这一步是成功了还是失败了。
    if (stream.status === null) return;
    setBusy(true);
    continuePlan(runId, watching.run_id)
      .then((next) => {
        setRun(next);
        onChanged?.();
        setCotEpoch((prev) => prev + 1);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setBusy(false));
  }, [stream.closed, stream.status, watching?.run_id]);

  if (error && !run) {
    return <p className="text-[13px] text-danger-600">{error}</p>;
  }
  if (!run) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-paper p-3.5 text-[13px] text-muted">
        <LoadingOutlined />
        <span>计划载入中…</span>
      </div>
    );
  }

  const act = async (action: () => Promise<AgentRun>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setRun(next);
      onChanged?.();
      setCotEpoch((prev) => prev + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasFailed = run.plan.some((step) => step.status === "failed");
  const canRetry = run.status === "failed" && (hasFailed || run.plan.length === 0);

  const copyPayload = (() => {
    const parts: string[] = [];
    if (run.reply) parts.push(run.reply);
    if (run.error) parts.push(parseAgentError(run.error).summary);
    if (run.plan.length > 0) {
      parts.push(
        run.plan
          .map((step, idx) => {
            const label = toolLabels[step.tool] ?? step.tool;
            return `${idx + 1}. ${label}${step.message ? `：${step.message}` : ""}`;
          })
          .join("\n"),
      );
    }
    return parts.join("\n\n").trim();
  })();

  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-paper p-3.5 text-[13px] shadow-xs">
      {/* 头部状态：左侧状态徽标，右侧操作组固定不换行，绝不被长错误挤压 */}
      <div className="flex items-center justify-between gap-2 border-b border-soft pb-2">
        <StatusBadge status={run.status} />
        <div className="flex shrink-0 items-center gap-1.5">
          {copyPayload && (
            <CopyActionButton
              text={copyPayload}
              label="复制"
              title="复制本条回复与执行结果"
              className="text-muted hover:bg-soft hover:text-ink-700"
            />
          )}
          <button
            type="button"
            onClick={() => setTraceOpen(true)}
            className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs text-muted transition-colors hover:bg-soft hover:text-ink-700"
          >
            <FileSearchOutlined />
            <span>审计</span>
          </button>
        </div>
      </div>

      {/* 独立友好错误块：人话摘要 + 可折叠技术详情 */}
      {run.error && <FriendlyErrorBox rawError={run.error} />}

      <CoTStream
        items={cot.items}
        closed={cot.closed}
        defaultOpen={run.status === "planning"}
      />

      {/* 断流但这一步还没落地：明确告诉用户「还在跑、可以重连」，
          否则卡片停在这里转圈，用户只能刷新页面。 */}
      {interrupted && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-warn-200 bg-warn-50 px-3 py-2 text-xs text-warn-800">
          <span>进度连接已中断，这一步可能仍在处理。</span>
          <button
            type="button"
            onClick={stream.reconnect}
            className="shrink-0 cursor-pointer font-medium text-warn-900 underline underline-offset-2"
          >
            重新连接
          </button>
        </div>
      )}

      {run.reply && (
        <ExpandableText
          text={run.reply}
          className="text-[13px] leading-relaxed text-ink-600"
        />
      )}

      {/* 步骤列表：优先中文工具名，说明文字完整换行且可自由划选 */}
      {run.plan.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          {run.plan.map((step, idx) => {
            const label = toolLabels[step.tool] ?? step.tool;
            return (
              <div
                key={step.id}
                className="rounded-lg border border-soft bg-canvas/80 px-3 py-2 transition-colors hover:bg-canvas"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-muted">
                      {idx + 1}.
                    </span>
                    <span
                      className="truncate font-medium text-ink-700 select-text"
                      title={step.tool}
                    >
                      {label}
                    </span>
                  </div>
                  <StepStatusBadge status={step.status} />
                </div>
                {step.message && (
                  <p className="m-0 mt-1 select-text wrap-break-word pl-5 text-xs leading-relaxed text-muted">
                    {step.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 动作按钮栏：待确认 / 步骤失败 / 规划失败均提供明确操作 */}
      {(run.status === "awaiting_confirm" || canRetry) && (
        <div className="mt-2.5 flex items-center gap-2 border-t border-soft pt-2.5">
          {run.status === "awaiting_confirm" && (
            <>
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                loading={busy}
                onClick={() => act(() => confirmPlan(run.id))}
                className="h-7! px-3! text-[13px]! rounded-lg!"
              >
                开始执行
              </Button>
              <Button
                size="small"
                icon={<CloseOutlined />}
                disabled={busy}
                onClick={() => act(() => cancelPlan(run.id))}
                className="h-7! px-3! text-[13px]! rounded-lg!"
              >
                取消
              </Button>
            </>
          )}
          {canRetry && (
            <Button
              size="small"
              icon={<RedoOutlined />}
              loading={busy}
              onClick={() => act(() => retryPlan(run.id))}
              className="h-7! px-3! text-[13px]! rounded-lg!"
            >
              {hasFailed ? "重试失败步骤" : "重新规划"}
            </Button>
          )}
        </div>
      )}

      {error && <FriendlyErrorBox rawError={error} />}
      <TraceModal
        runId={run.id}
        open={traceOpen}
        onClose={() => setTraceOpen(false)}
      />
    </div>
  );
}

function StepStatusBadge({ status }: { status: PlanStep["status"] }) {
  if (status === "succeeded") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700">
        <CheckCircleFilled className="text-[10px]" />
        <span>已完成</span>
      </span>
    );
  }
  if (status === "running" || status === "queued") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-strong">
        <SyncOutlined spin className="text-[10px]" />
        <span>执行中</span>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700">
        <CloseCircleFilled className="text-[10px]" />
        <span>失败</span>
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-soft px-2 py-0.5 text-xs font-medium text-muted">
      <ClockCircleOutlined className="text-[10px]" />
      <span>等待</span>
    </span>
  );
}

function StatusBadge({ status }: { status: AgentRun["status"] }) {
  const item = RUN_STATUS_META[status] ?? { text: status, color: "default" };
  return (
    <Tag
      variant="filled"
      color={item.color}
      className="m-0 px-2 py-0.5 text-xs leading-tight"
    >
      {item.text}
    </Tag>
  );
}

/** 历史对话轮列表（「历史」按钮的下拉面板） */
function HistoryList({
  runs,
  loading,
  activeRunId,
  onPick,
}: {
  runs: AgentRun[];
  loading: boolean;
  activeRunId: string | null;
  onPick: (runId: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex w-72 items-center gap-2 px-1 py-3 text-[13px] text-muted">
        <LoadingOutlined />
        <span>历史加载中…</span>
      </div>
    );
  }
  if (runs.length === 0) {
    return (
      <div className="w-72 px-1 py-3 text-[13px] text-muted">
        这个会话还没有对话记录。
      </div>
    );
  }
  return (
    <div className="w-72">
      <div className="max-h-80 overflow-y-auto pr-0.5">
        <p className="m-0 mb-1 px-1.5 text-xs font-medium text-muted">
          本会话共 {runs.length} 轮，点击回看
        </p>
        <div className="flex flex-col gap-0.5">
          {runs.map((run, index) => (
            <button
              key={run.id}
              type="button"
              onClick={() => onPick(run.id)}
              className={`w-full cursor-pointer rounded-md px-2 py-1.5 text-left transition-colors ${
                activeRunId === run.id ? "bg-brand-soft" : "hover:bg-canvas"
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 font-mono text-xs text-muted">
                  #{index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-700">
                  {run.instruction?.trim() || "（未记录指令）"}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1 pl-5 text-xs text-muted">
                <span>{formatWhen(run.created_at)}</span>
                <span>·</span>
                <span>{RUN_STATUS_META[run.status]?.text ?? run.status}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
