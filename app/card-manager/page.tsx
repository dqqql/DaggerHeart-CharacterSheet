"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Link2, Package, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { navigateToPage } from "@/lib/utils";
import { useUnifiedCardStore } from "@/card/stores/unified-card-store";
import type { BatchInfo } from "@/card/stores/store-types";
import { isHopeFearBatch } from "@/card/utils/hope-fear-identity";
import { MARKET, publicationId } from "@/card/market/download";
import { fetchPackage, readPackage } from "@/card/market/adapter";

export default function CardManager() {
  const store = useUnifiedCardStore();
  const packs = [...store.batches.values()].filter((b) => !b.isSystemBatch);
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  const target = useRef<BatchInfo | undefined>(undefined);

  useEffect(() => {
    async function init() {
      const result = await store.initializeSystem();
      if (!result.initialized) throw Error("无法读取本地卡库");
      setBusy(false);
    }
    init().catch((e) => setStatus(e.message));
  }, []);

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setStatus("处理中…");
    try {
      setStatus(await action());
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function install(source: File | string, expected?: BatchInfo) {
    const id = typeof source === "string" ? publicationId(source) : undefined;
    setOpen(false);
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
  function pick(batch?: BatchInfo) {
    target.current = batch;
    file.current?.click();
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-8 text-slate-900">
      <button
        className="mb-8 flex items-center gap-2 text-sm"
        onClick={() => navigateToPage("/")}
      >
        <ArrowLeft size={16} />
        返回角色卡
      </button>
      <h1 className="text-3xl font-bold">卡包管理</h1>
      <p className="my-3 text-sm text-slate-600">
        在 PbDH 市场找到卡包，复制详情页链接回到这里安装。卡包保存在当前浏览器。
      </p>
      <div className="flex flex-wrap gap-3 py-3">
        <Button variant="outline" asChild>
          <a href={MARKET} target="_blank" rel="noreferrer">
            打开卡包市场 <ExternalLink size={16} />
          </a>
        </Button>
        <Button disabled={busy} onClick={() => setOpen(true)}>
          <Link2 size={16} />
          通过链接安装
        </Button>
      </div>
      <input
        hidden
        type="file"
        ref={file}
        accept=".json,.pbres"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          e.target.value = "";
          if (selected) void run(() => install(selected, target.current));
        }}
      />
      <button
        disabled={busy}
        className="text-sm text-slate-600 underline underline-offset-4"
        onClick={() => pick()}
      >
        导入本地文件（JSON / .pbres）
      </button>
      <p role="status" className="mt-4 min-h-6 break-words text-sm">
        {status}
      </p>
      <h2 className="mt-6 border-b pb-3 text-lg font-semibold">
        已安装 · {packs.length}
      </h2>
      {packs.map((b) => (
        <section
          key={b.id}
          className="flex flex-wrap items-center justify-between gap-3 border-b py-5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Package className="shrink-0 text-slate-500" />
            <div className="min-w-0 break-words">
              <h3 className="font-medium">{b.name}</h3>
              <p className="text-sm text-slate-500">
                {b.version} · {b.cardCount} 张 ·{" "}
                {b.disabled ? "已停用" : "已启用"} {b.loadError}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (!(await store.toggleBatchDisabled(b.id)))
                    throw Error("状态变更失败");
                  return b.disabled ? "已启用" : "已停用";
                })
              }
            >
              {b.disabled ? "启用" : "停用"}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                b.publicationId
                  ? run(() =>
                      install(MARKET + "/publications/" + b.publicationId, b),
                    )
                  : pick(b)
              }
            >
              更新
            </Button>
            <Button
              variant="ghost"
              aria-label={"删除" + b.name}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (
                    !(await confirm({
                      title: "删除卡包？",
                      description:
                        "删除「" + b.name + "」后，已选入角色的副本仍会保留。",
                      confirmText: "删除",
                    }))
                  )
                    return "";
                  if (!store.removeBatch(b.id)) throw Error("删除失败");
                  return "已删除";
                })
              }
            >
              <Trash2 size={16} />
            </Button>
          </div>
        </section>
      ))}
      {!busy && !packs.some(isHopeFearBatch) && (
        <button
          className="mt-6 text-sm underline"
          onClick={() =>
            run(async () => {
              const result = await store.restoreHopeFearPack();
              if (!result.success) throw Error(result.errors.join("；"));
              return "已恢复预装包";
            })
          }
        >
          恢复《希望与恐惧》
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>通过链接安装</DialogTitle>
          <DialogDescription>
            粘贴 daggerheart.cn 的公开卡包详情链接。
          </DialogDescription>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => install(link));
            }}
          >
            <Input
              aria-label="卡包详情链接"
              autoFocus
              required
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder={MARKET + "/publications/…"}
            />
            <p role="alert" className="text-sm">
              {status}
            </p>
            <Button disabled={busy || !link.trim()}>安装</Button>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
