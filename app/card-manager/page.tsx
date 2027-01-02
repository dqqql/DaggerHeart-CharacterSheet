"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ExternalLink,
  FileUp,
  Link2,
  Loader2,
  Package,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, navigateToPage } from "@/lib/utils";
import { useUnifiedCardStore } from "@/card/stores/unified-card-store";
import type { BatchInfo } from "@/card/stores/store-types";
import { isHopeFearBatch } from "@/card/utils/hope-fear-identity";
import {
  MARKET,
  fetchPublicationMeta,
  isNewerVersion,
  publicationId,
  type PublicationMeta,
} from "@/card/market/download";
import { fetchPackage, readPackage } from "@/card/market/adapter";

type FeedbackTone = "info" | "success" | "error";

interface FeedbackState {
  tone: FeedbackTone;
  message: string;
}

type StatusFilter = "all" | "enabled" | "disabled";

const CARD_TYPE_LABELS: Record<string, string> = {
  profession: "职业",
  subclass: "子职业",
  ancestry: "种族",
  community: "社群",
  domain: "领域",
  variant: "变体",
};

function formatCardType(type: string): string {
  return CARD_TYPE_LABELS[type] ?? type;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getEquipmentCounts(batch: BatchInfo) {
  const weapons = batch.equipment?.weapons ?? [];
  const primary = weapons.filter((w) => w.weaponType === "primary").length;
  const secondary = weapons.filter((w) => w.weaponType === "secondary").length;
  const armor = batch.equipment?.armor?.length ?? 0;
  return { primary, secondary, armor, total: primary + secondary + armor };
}

function isSupportedLocalFile(file: File): boolean {
  return /\.(json|pbres)$/i.test(file.name);
}

export default function CardManager() {
  const store = useUnifiedCardStore();
  const packs = [...store.batches.values()].filter((b) => !b.isSystemBatch);

  const [initializing, setInitializing] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [availableUpdates, setAvailableUpdates] = useState<Record<string, PublicationMeta>>({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const targetBatchRef = useRef<BatchInfo | undefined>(undefined);
  const dragDepthRef = useRef(0);

  const isBusy = initializing || busyKey !== null;

  const marketPackSignature = useMemo(
    () =>
      packs
        .filter((b) => !!b.publicationId)
        .map((b) => `${b.id}:${b.publicationId}:${b.version ?? ""}`)
        .sort()
        .join("|"),
    [packs],
  );

  useEffect(() => {
    async function init() {
      const result = await store.initializeSystem();
      if (!result.initialized) throw Error("无法读取本地卡库");
    }
    init()
      .catch((e) =>
        setFeedback({
          tone: "error",
          message: e instanceof Error ? e.message : "无法读取本地卡库",
        }),
      )
      .finally(() => setInitializing(false));
  }, []);

  useEffect(() => {
    if (initializing) return;
    const marketPacks = packs.filter((b) => !!b.publicationId);
    if (marketPacks.length === 0) {
      setAvailableUpdates({});
      setCheckingUpdates(false);
      return;
    }

    let cancelled = false;
    setCheckingUpdates(true);

    void Promise.all(
      marketPacks.map(async (b) => {
        const meta = await fetchPublicationMeta(b.publicationId!);
        if (!meta || meta.status === "unpublished") return null;
        if (meta.packageId && b.packageId && meta.packageId !== b.packageId) return null;
        if (!isNewerVersion(b.version, meta.packageVersion)) return null;
        return [b.id, meta] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<string, PublicationMeta> = {};
        for (const entry of entries) {
          if (entry) next[entry[0]] = entry[1];
        }
        setAvailableUpdates(next);
      })
      .finally(() => {
        if (!cancelled) setCheckingUpdates(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initializing, marketPackSignature]);

  const linkValidation = useMemo(() => {
    const trimmed = link.trim();
    if (!trimmed) return { state: "empty" as const };
    try {
      const id = publicationId(trimmed);
      return { state: "valid" as const, id };
    } catch {
      return { state: "invalid" as const };
    }
  }, [link]);

  const stats = useMemo(() => {
    const enabledPacks = packs.filter((p) => !p.disabled);
    const activeCards = enabledPacks.reduce((sum, p) => sum + p.cardCount, 0);
    const activeEquipment = enabledPacks.reduce(
      (sum, p) => sum + getEquipmentCounts(p).total,
      0,
    );
    return {
      total: packs.length,
      enabled: enabledPacks.length,
      disabled: packs.length - enabledPacks.length,
      activeCards,
      activeEquipment,
    };
  }, [packs]);

  const filteredPacks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packs.filter((b) => {
      if (statusFilter === "enabled" && b.disabled) return false;
      if (statusFilter === "disabled" && !b.disabled) return false;
      if (!q) return true;
      const typeText = b.cardTypes.map(formatCardType).join(" ");
      return [b.name, b.author, b.description, b.version, b.fileName, typeText]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(q));
    });
  }, [packs, searchQuery, statusFilter]);

  async function runAction(
    key: string,
    pendingMessage: string,
    action: () => Promise<string>,
  ) {
    if (isBusy) return;
    setBusyKey(key);
    setFeedback({ tone: "info", message: pendingMessage });
    try {
      const message = await action();
      if (message) {
        setFeedback({ tone: "success", message });
      } else {
        setFeedback(null);
      }
    } catch (e) {
      setFeedback({
        tone: "error",
        message: e instanceof Error ? e.message : "操作失败，请重试",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function install(source: File | string, expected?: BatchInfo) {
    const id = typeof source === "string" ? publicationId(source) : undefined;
    const pack =
      typeof source === "string"
        ? await fetchPackage(id!)
        : await readPackage(source);
    const { data, images, equipment } = pack;
    const old = packs.find((b) => b.packageId === data.packageId);
    if (
      (expected && old !== expected) ||
      (id && old?.publicationId && old.publicationId !== id)
    )
      throw Error("卡包或发布来源不一致，已保留原版");
    if (
      old &&
      !(await confirm({
        title: "替换已安装卡包？",
        description:
          old.name +
          " " +
          (old.version || "") +
          " → " +
          (data.version || "未标版本") +
          "。角色已选的副本保持不变。",
        confirmText: "替换",
      }))
    )
      return "已取消，保留原版";
    const result = await store.importCards(
      data,
      typeof source === "string" ? id + ".pbres" : source.name,
      {
        requireProfessions: true,
        publicationId: id ?? old?.publicationId,
        images,
        equipment,
        replaceBatchId: old?.id,
        replacement: old,
      },
    );
    if (!result.success) throw Error(result.errors.slice(0, 3).join("；"));
    setLink("");
    return (
      "已安装「" +
      data.name +
      "」，共 " +
      result.imported +
      " 张。" +
      (result.warnings?.slice(0, 2).join("；") || "")
    );
  }

  function pickLocalFile(batch?: BatchInfo) {
    if (isBusy) return;
    targetBatchRef.current = batch;
    fileInputRef.current?.click();
  }

  function handleLocalFile(selected: File, expected?: BatchInfo) {
    if (!isSupportedLocalFile(selected)) {
      setFeedback({
        tone: "error",
        message: "仅支持导入 .pbres 资源包或 .json 卡牌包文件",
      });
      return;
    }
    const key = expected ? `update:${expected.id}` : "install:file";
    void runAction(key, `正在读取「${selected.name}」…`, () =>
      install(selected, expected),
    );
  }

  async function handlePasteLink() {
    if (isBusy) return;
    if (!navigator.clipboard?.readText) {
      setFeedback({
        tone: "error",
        message: "当前浏览器不支持一键读取剪贴板，请直接按 Ctrl+V 粘贴",
      });
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setFeedback({ tone: "info", message: "剪贴板为空" });
        return;
      }
      setLink(text);
    } catch {
      setFeedback({
        tone: "error",
        message: "未获得剪贴板读取权限，请直接在输入框内粘贴链接",
      });
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes("Files")) {
      setDragActive(true);
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (e.dataTransfer.files.length > 1) {
      setFeedback({ tone: "error", message: "一次只能导入一个卡包。本次未导入任何文件，请逐个拖入。" });
      return;
    }
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      handleLocalFile(dropped);
    }
  }

  const showHopeFearRestore = !initializing && !packs.some(isHopeFearBatch);

  return (
    <div
      className="min-h-screen bg-[#f6f4ef] text-stone-900"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Global drag overlay */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-stone-900/45 p-6 backdrop-blur-[2px]">
          <div className="flex max-w-md flex-col items-center rounded-2xl border-2 border-dashed border-amber-400 bg-white px-10 py-10 text-center shadow-2xl">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
              <FileUp className="h-7 w-7" />
            </div>
            <p className="text-lg font-semibold text-stone-900">一次只能导入一个卡包</p>
            <p className="mt-1.5 text-sm text-stone-500">
              支持 PbDH 资源包（.pbres）与分组卡牌 JSON（.json）
            </p>
          </div>
        </div>
      )}

      {/* Sticky top bar */}
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-[#f6f4ef]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 rounded-lg bg-stone-900 px-3.5 font-medium text-white shadow-sm hover:bg-stone-700 hover:text-white"
            onClick={() => navigateToPage("/")}
          >
            <ArrowLeft className="h-4 w-4" />
            返回角色卡
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 border-stone-300 bg-white/90 text-stone-800 hover:bg-white"
            asChild
          >
            <a href={MARKET} target="_blank" rel="noreferrer">
              PbDH 卡包市场
              <ExternalLink className="h-3.5 w-3.5 text-stone-500" />
            </a>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pb-24 pt-7 sm:px-6 sm:pt-9">
        {/* Page Heading */}
        <section className="mb-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-[28px]">
            卡包管理
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-500">
            安装并管理当前浏览器的扩展卡包。停用或删除卡包不会影响角色已选入的卡牌副本。
          </p>
          {!initializing && (
            <p className="mt-3 text-sm text-stone-500">
              <span className="font-medium text-stone-900">{stats.enabled}</span>
              {" / "}
              {stats.total} 个卡包启用
              <span className="mx-2 text-stone-300">·</span>
              <span className="font-medium text-stone-900">{stats.activeCards}</span> 张卡牌
              {stats.activeEquipment > 0 && (
                <>
                  <span className="mx-2 text-stone-300">·</span>
                  <span className="font-medium text-stone-900">
                    {stats.activeEquipment}
                  </span>{" "}
                  件装备
                </>
              )}
            </p>
          )}
        </section>

        {/* Install */}
        <section
          aria-label="安装卡包"
          className="grid grid-cols-1 overflow-hidden rounded-xl border border-stone-200 bg-white lg:grid-cols-[1.5fr_1fr]"
        >
          <form
            className="p-4 sm:p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!link.trim()) return;
              void runAction("install:link", "正在从 PbDH 市场下载卡包…", () =>
                install(link),
              );
            }}
          >
            <label
              htmlFor="pack-link"
              className="text-sm font-medium text-stone-900"
            >
              安装卡包
            </label>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Input
                  id="pack-link"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  disabled={isBusy}
                  placeholder="粘贴 PbDH 市场卡包详情页链接"
                  className={cn(
                    "h-10 rounded-lg border-stone-200 bg-white pr-16 text-sm focus-visible:ring-stone-400",
                    linkValidation.state === "invalid" && "border-amber-400",
                  )}
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
                  {link ? (
                    <button
                      type="button"
                      aria-label="清空链接"
                      disabled={isBusy}
                      onClick={() => setLink("")}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePasteLink()}
                      className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      粘贴
                    </button>
                  )}
                </div>
              </div>
              <Button
                type="submit"
                disabled={isBusy || !link.trim()}
                className="h-10 shrink-0 rounded-lg bg-stone-900 px-5 text-white hover:bg-stone-800"
              >
                {busyKey === "install:link" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    安装中…
                  </>
                ) : (
                  "安装"
                )}
              </Button>
            </div>

            <div className="mt-2 min-h-[18px] text-xs">
              {linkValidation.state === "valid" ? (
                <p className="flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  已识别市场链接
                </p>
              ) : linkValidation.state === "invalid" ? (
                <p className="flex items-center gap-1 text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  链接格式不正确，应为 daggerheart.cn/pbdh/market/publications/…
                </p>
              ) : (
                <p className="text-stone-400">
                  在 PbDH 市场复制卡包详情页网址即可，无需登录。
                </p>
              )}
            </div>
          </form>

          <input
            hidden
            type="file"
            ref={fileInputRef}
            accept=".json,.pbres"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (selected) handleLocalFile(selected, targetBatchRef.current);
            }}
          />
          <div className="border-t border-stone-200 p-4 sm:p-5 lg:border-l lg:border-t-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => pickLocalFile()}
              className="group flex h-full min-h-[120px] w-full flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 bg-stone-50/60 px-4 py-5 text-center transition-colors hover:border-stone-400 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyKey === "install:file" ? (
                <Loader2 className="h-5 w-5 animate-spin text-stone-500" />
              ) : (
                <Upload className="h-5 w-5 text-stone-400 transition-colors group-hover:text-stone-700" />
              )}
              <span className="mt-2 text-sm font-medium text-stone-800">
                {busyKey === "install:file" ? "正在导入…" : "导入本地卡包文件"}
              </span>
              <span className="mt-1 text-xs text-stone-400">
                点击选择或拖入文件，一次一个卡包
              </span>
              <span className="mt-2 text-[11px] text-stone-400">
                .pbres / .json · ≤ 32 MiB
              </span>
            </button>
          </div>
        </section>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role={feedback.tone === "error" ? "alert" : "status"}
            aria-live="polite"
            className={cn(
              "mt-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-sm",
              feedback.tone === "success" &&
                "border-emerald-200 bg-emerald-50/90 text-emerald-900",
              feedback.tone === "error" &&
                "border-rose-200 bg-rose-50/90 text-rose-900",
              feedback.tone === "info" &&
                "border-stone-200 bg-white text-stone-700",
            )}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              {feedback.tone === "success" && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              )}
              {feedback.tone === "error" && (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              {feedback.tone === "info" && (
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-amber-700" />
              )}
              <p className="break-words leading-relaxed">{feedback.message}</p>
            </div>
            {feedback.tone !== "info" && (
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setFeedback(null)}
                className="shrink-0 rounded-md p-1 opacity-60 transition-opacity hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Installed Packs Section */}
        <section className="mt-8" aria-label="已安装卡包">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-stone-900">已安装卡包</h2>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-stone-200/80 px-1.5 text-xs font-semibold text-stone-700">
                {packs.length}
              </span>
              {checkingUpdates && (
                <span className="inline-flex items-center gap-1 text-xs text-stone-400">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  检查更新中…
                </span>
              )}
            </div>

            {packs.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:w-52 sm:flex-initial">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <Input
                    aria-label="搜索已安装卡包"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索卡包…"
                    className="h-8 rounded-lg border-stone-200 bg-white pl-8 pr-7 text-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="清空搜索"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-stone-400 hover:text-stone-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="按状态筛选"
                  className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs"
                >
                  {(
                    [
                      ["all", "全部"],
                      ["enabled", "已启用"],
                      ["disabled", "已停用"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setStatusFilter(value)}
                      className={cn(
                        "rounded-md px-2.5 py-1 font-medium transition-colors",
                        statusFilter === value
                          ? "bg-stone-900 text-white"
                          : "text-stone-600 hover:text-stone-900",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {!initializing && Object.keys(availableUpdates).length > 0 && (
            <div
              role="status"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-950"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-700" />
                <p className="break-words">
                  检测到 <strong>{Object.keys(availableUpdates).length}</strong> 个卡包有新版本可用，可点击对应卡包的「更新」按钮升级。
                </p>
              </div>
            </div>
          )}

          {/* Loading Skeleton */}
          {initializing ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-stone-200 bg-white p-5">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-4 w-72" />
                  </div>
                </div>
              </div>
            </div>
          ) : packs.length === 0 ? (
            /* Empty State */
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/80 px-6 py-12 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
                <Package className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold text-stone-800">
                还没有安装任何扩展卡包
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-stone-500">
                你可以从 PbDH 市场复制链接安装、直接拖拽本地文件，或一键恢复随站内置的《希望与恐惧》预装包。
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <Button variant="outline" size="sm" asChild>
                  <a href={MARKET} target="_blank" rel="noreferrer">
                    浏览 PbDH 市场
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
                <Button
                  size="sm"
                  className="bg-[#292929] text-white hover:bg-stone-800"
                  disabled={isBusy}
                  onClick={() => pickLocalFile()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  导入本地文件
                </Button>
              </div>
            </div>
          ) : filteredPacks.length === 0 ? (
            <div className="rounded-xl border border-stone-200 bg-white px-6 py-10 text-center text-sm text-stone-500">
              没有匹配的卡包。
              <button
                type="button"
                className="ml-1.5 font-medium text-stone-800 underline underline-offset-4"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
              >
                清除筛选
              </button>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white">
              {filteredPacks.map((b) => {
                const isHopeFear = isHopeFearBatch(b);
                const eq = getEquipmentCounts(b);
                const isExpanded = expandedIds.has(b.id);
                const isToggling = busyKey === `toggle:${b.id}`;
                const isUpdating = busyKey === `update:${b.id}`;
                const isDeleting = busyKey === `delete:${b.id}`;
                const updateMeta = availableUpdates[b.id];
                const marketUrl = b.publicationId
                  ? `${MARKET}/publications/${b.publicationId}`
                  : null;
                const source = isHopeFear
                  ? "随站预装"
                  : marketUrl
                    ? "PbDH 市场"
                    : "本地导入";

                return (
                  <article key={b.id} className={cn(b.disabled && "bg-stone-50/60")}>
                    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3
                            className={cn(
                              "break-words text-[15px] font-semibold leading-snug",
                              b.disabled ? "text-stone-400" : "text-stone-900",
                            )}
                          >
                            {b.name}
                          </h3>
                          {b.version && (
                            <span className="text-xs text-stone-400">
                              v{b.version.replace(/^v/i, "")}
                            </span>
                          )}
                          {updateMeta?.packageVersion && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-300/80">
                              有新版 v{updateMeta.packageVersion.replace(/^v/i, "")}
                            </span>
                          )}
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs",
                              b.disabled ? "text-stone-400" : "text-emerald-700",
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                b.disabled ? "bg-stone-300" : "bg-emerald-500",
                              )}
                            />
                            {b.disabled ? "已停用" : "已启用"}
                          </span>
                        </div>

                        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500">
                          <span>{b.cardCount} 张卡牌</span>
                          {eq.total > 0 && <span>· {eq.total} 件装备</span>}
                          {!!b.imageCount && b.imageCount > 0 && (
                            <span>· {b.imageCount} 张卡图</span>
                          )}
                          <span>· {source}</span>
                          <button
                            type="button"
                            onClick={() => toggleExpanded(b.id)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-0.5 text-stone-400 transition-colors hover:text-stone-800"
                          >
                            {isExpanded ? "收起" : "详情"}
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </p>

                        {b.loadError && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-rose-600">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="break-words">{b.loadError}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          className={cn(
                            "h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                            b.disabled
                              ? "text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                              : "text-stone-600 hover:bg-stone-100 hover:text-stone-900",
                          )}
                          onClick={() =>
                            void runAction(
                              `toggle:${b.id}`,
                              b.disabled
                                ? `正在启用「${b.name}」…`
                                : `正在停用「${b.name}」…`,
                              async () => {
                                if (!(await store.toggleBatchDisabled(b.id)))
                                  throw Error("状态变更失败");
                                return b.disabled
                                  ? `已启用「${b.name}」`
                                  : `已停用「${b.name}」`;
                              },
                            )
                          }
                        >
                          {isToggling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : b.disabled ? (
                            <Power className="h-3.5 w-3.5" />
                          ) : (
                            <PowerOff className="h-3.5 w-3.5" />
                          )}
                          {b.disabled ? "启用" : "停用"}
                        </Button>

                        <Button
                          size="sm"
                          variant={updateMeta ? "default" : "ghost"}
                          disabled={isBusy}
                          aria-label={b.publicationId ? "更新卡包" : "本地更新卡包"}
                          title={
                            updateMeta?.packageVersion
                              ? `发现新版本 v${updateMeta.packageVersion.replace(/^v/i, "")}，点击更新`
                              : b.publicationId
                                ? "从 PbDH 市场检查并下载最新版本"
                                : "选择本地文件替换更新此卡包"
                          }
                          className={cn(
                            "h-8 rounded-lg text-xs font-medium",
                            updateMeta
                              ? "gap-1.5 bg-amber-600 px-2.5 text-white hover:bg-amber-700"
                              : "w-8 p-0 text-stone-500 hover:bg-stone-100 hover:text-stone-900",
                          )}
                          onClick={() =>
                            b.publicationId
                              ? void runAction(
                                  `update:${b.id}`,
                                  `正在从市场更新「${b.name}」…`,
                                  () =>
                                    install(
                                      `${MARKET}/publications/${b.publicationId}`,
                                      b,
                                    ),
                                )
                              : pickLocalFile(b)
                          }
                        >
                          {isUpdating ? (
                            <Loader2 className={cn("animate-spin", updateMeta ? "h-3.5 w-3.5" : "h-4 w-4")} />
                          ) : b.publicationId ? (
                            <RefreshCw className={updateMeta ? "h-3.5 w-3.5" : "h-4 w-4"} />
                          ) : (
                            <Upload className="h-4 w-4" />
                          )}
                          {updateMeta && "更新"}
                        </Button>

                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`删除${b.name}`}
                          title="删除卡包"
                          disabled={isBusy}
                          className="h-8 w-8 rounded-lg p-0 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                          onClick={() =>
                            void runAction(
                              `delete:${b.id}`,
                              `正在删除「${b.name}」…`,
                              async () => {
                                if (
                                  !(await confirm({
                                    title: "删除卡包？",
                                    description:
                                      "删除「" +
                                      b.name +
                                      "」后，已选入角色的副本仍会保留。",
                                    confirmText: "删除",
                                    variant: "destructive",
                                  }))
                                )
                                  return "";
                                if (!store.removeBatch(b.id))
                                  throw Error("删除失败");
                                return `已删除「${b.name}」`;
                              },
                            )
                          }
                        >
                          {isDeleting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-stone-100 bg-stone-50/60 px-4 py-4 text-xs text-stone-600 sm:px-5">
                        {b.description && (
                          <p className="mb-3 whitespace-pre-line leading-relaxed text-stone-700">
                            {b.description}
                          </p>
                        )}
                        {b.cardTypes.length > 0 && (
                          <p className="mb-3 text-stone-500">
                            包含：{b.cardTypes.map(formatCardType).join("、")}
                          </p>
                        )}
                        <dl className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2">
                          {b.author && (
                            <div className="flex justify-between gap-3">
                              <dt className="text-stone-400">作者</dt>
                              <dd className="text-stone-700">{b.author}</dd>
                            </div>
                          )}
                          <div className="flex justify-between gap-3">
                            <dt className="text-stone-400">来源文件</dt>
                            <dd className="truncate font-mono text-stone-700">
                              {b.fileName}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-stone-400">安装 / 更新时间</dt>
                            <dd className="text-stone-700">
                              {formatDate(b.lastUpdatedAt || b.importTime)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-stone-400">本地占用</dt>
                            <dd className="font-mono text-stone-700">
                              {formatBytes(b.size)}
                              {b.totalImageSize
                                ? `（含卡图 ${formatBytes(b.totalImageSize)}）`
                                : ""}
                            </dd>
                          </div>
                          {eq.total > 0 && (
                            <div className="flex justify-between gap-3">
                              <dt className="text-stone-400">包含装备</dt>
                              <dd className="text-stone-700">
                                主武器 {eq.primary} · 副武器 {eq.secondary} · 护甲{" "}
                                {eq.armor}
                              </dd>
                            </div>
                          )}
                        </dl>
                        {marketUrl && (
                          <div className="mt-3">
                            <a
                              href={marketUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-stone-700 hover:text-stone-950 hover:underline"
                            >
                              在 PbDH 市场查看原页面
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Hope & Fear Restoration Banner */}
          {showHopeFearRestore && (
            <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-200/90 bg-amber-50/70 p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-amber-950">
                    恢复《匕首之心：希望与恐惧》预装包
                  </p>
                  <p className="mt-0.5 text-xs text-amber-800/80">
                    随站内置的扩展卡包，包含扩展职业、种族、领域卡与装备，无需联网即可一键恢复。
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                className="shrink-0 gap-1.5 border-amber-300 bg-white text-amber-900 hover:bg-amber-100/60"
                onClick={() =>
                  void runAction(
                    "restore:hope-fear",
                    "正在恢复《希望与恐惧》预装包…",
                    async () => {
                      const result = await store.restoreHopeFearPack();
                      if (!result.success) throw Error(result.errors.join("；"));
                      return "已恢复《匕首之心：希望与恐惧》预装包";
                    },
                  )
                }
              >
                {busyKey === "restore:hope-fear" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                一键恢复
              </Button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
