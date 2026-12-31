"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Cloud, CloudOff, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { confirm } from "@/components/ui/confirm-dialog"
import { characterContent, type CloudSnapshot, canUseUnion, unionCounts, unionSnapshots, type Resolution } from "@/character/cloud/model"
import { captureCloudDecision, resolveCloudConflict, signInCloud, signOutCloud, startCloudSync, syncNow, useCloudSync } from "@/character/cloud/sync"

export function CloudSyncRuntime({ enabled, onManage }: { enabled: boolean; onManage: () => void }) {
  const status = useCloudSync(state => state.status)
  const user = useCloudSync(state => state.user)
  useEffect(() => { if (enabled) return startCloudSync() }, [enabled])
  if (!user || !["conflict", "error"].includes(status)) return null
  return <button type="button" onClick={onManage}
    className="fixed bottom-24 right-4 z-40 max-w-[calc(100vw-2rem)] rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-md print:hidden">
    {status === "conflict" ? "本地与云端存档不同，点击选择同步方式" : "云同步未完成，点击查看"}
  </button>
}

function describeOverwrite(local: CloudSnapshot, cloud: CloudSnapshot, choice: "local" | "cloud") {
  const destination = choice === "local" ? "云端" : "本地"
  const incoming = choice === "local" ? local : cloud
  const previous = choice === "local" ? cloud : local
  const kept = new Set(incoming.characters.map(characterContent))
  const lines = ["两套规则的正常存档将一起覆盖，无法从回收站撤销。"]
  const localCounts = unionCounts(local)
  const cloudCounts = unionCounts(cloud)
  for (const rule of ["daggerheart", "rhodes-island"] as const) {
    const label = rule === "daggerheart" ? "SRD" : "罗德岛"
    const lost = previous.characters.filter(item => item.ruleSetId === rule && !kept.has(characterContent(item)))
    lines.push(label + " · 本地 " + localCounts[rule] + " 张，云端 " + cloudCounts[rule] + " 张")
    lines.push(destination + "将被替换或移除的版本（" + lost.length + "）：" +
      (lost.map(item => "「" + item.saveName + "」").join("、") || "无"))
  }
  lines.push("图片、卡包和回收站不随账号同步。仅匹配到的本地图片会沿用，重要内容请先导出备份。")
  return lines.join("\n")
}

export function CloudAccountPanel() {
  const state = useCloudSync()
  const [mode, setMode] = useState<"login" | "register" | null>(null)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [formError, setFormError] = useState("")
  useEffect(() => { if (state.user) { setPassword(""); setConfirmation(""); setMode(null) } }, [state.user])
  const pending = state.conflict
  const merged = pending ? unionSnapshots(pending.local, pending.cloud) : null
  const counts = merged ? unionCounts(merged) : null
  const mergeAllowed = merged ? canUseUnion(merged) : false
  const statusText = {
    checking: "正在检查登录状态…", "signed-out": "未登录 · 修改仅保存在本机", syncing: "正在同步…",
    synced: "已同步", conflict: "发现差异 · 自动同步已暂停", error: "同步未完成 · 本地修改已保留",
  }[state.status]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!mode || state.busy) return
    setFormError("")
    if (mode === "register" && password !== confirmation) { setFormError("两次输入的密码不一致"); return }
    await signInCloud(mode, username, password)
  }
  async function resolve(choice: Resolution) {
    if (!pending) return
    const stillValid = captureCloudDecision()
    if (choice !== "union") {
      const ok = await confirm({ title: choice === "local" ? "用本地覆盖云端" : "用云端覆盖本地",
        description: "当前账号：" + state.user?.username + "\n" + describeOverwrite(pending.local, pending.cloud, choice),
        confirmText: "确认覆盖", variant: "destructive" })
      if (!ok) return
    }
    await resolveCloudConflict(choice, stillValid)
  }
  return <section aria-label="账号与云存档" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        {state.user ? <Cloud className="h-4 w-4 shrink-0" /> : <CloudOff className="h-4 w-4 shrink-0 text-slate-500" />}
        <div className="min-w-0">
          <p className="break-words font-medium">{state.user ? "云存档 · " + state.user.username : "账号与云存档"}</p>
          <p role="status" className="text-xs text-slate-600">{statusText}{state.status === "synced" && state.lastSynced ? " · " + new Date(state.lastSynced).toLocaleTimeString() : ""}</p>
        </div>
      </div>
      <div className="flex gap-2">
        {state.user ? <>
          {!pending && <Button size="sm" variant="outline" disabled={state.busy || state.status === "syncing"}
            onClick={() => void syncNow(true)}>{state.status === "error" ? "重试同步" : "检查同步"}</Button>}
          <Button size="sm" variant="outline" disabled={state.busy} onClick={() => void signOutCloud()}>退出登录</Button>
        </> : <>
          <Button size="sm" variant="outline" disabled={state.busy} onClick={() => { setMode("login"); setFormError("") }}>登录</Button>
          <Button size="sm" disabled={state.busy} onClick={() => { setMode("register"); setFormError("") }}>注册</Button>
        </>}
      </div>
    </div>
    <p className="mt-2 text-xs leading-relaxed text-slate-600">两套规则的正常存档一起同步。图片、卡包和回收站只保存在本机，退出后本地存档仍保留。</p>
    {!state.user && mode && <form onSubmit={submit} className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      <p className="text-xs leading-relaxed text-amber-800">正式站与测试站账号独立，测试账号不会迁移。暂不支持找回密码，请妥善保存。注册后会自动上传本机两套规则的正常存档。</p>
      <label className="block space-y-1"><span>账号</span>
        <Input name="username" autoComplete="username" minLength={3} maxLength={32} required value={username}
          onChange={event => setUsername(event.target.value)} placeholder="3–32 位文字、数字、下划线或短横线" disabled={state.busy} />
      </label>
      <label className="block space-y-1"><span>密码</span>
        <Input name="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"}
          minLength={10} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} placeholder="10–128 位" disabled={state.busy} />
      </label>
      {mode === "register" && <label className="block space-y-1"><span>确认密码</span>
        <Input name="confirm-password" type="password" autoComplete="new-password" required minLength={10} maxLength={128}
          value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={state.busy} />
      </label>}
      {formError && <p role="alert" className="text-red-700">{formError}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={state.busy}>{state.busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{mode === "register" ? "注册并登录" : "登录并核对存档"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={state.busy} onClick={() => { setMode(null); setPassword(""); setConfirmation("") }}>取消</Button>
      </div>
    </form>}
    {pending && merged && counts && <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      <p className="font-medium">本地 {pending.local.characters.length} 张 · 云端 {pending.cloud.characters.length} 张</p>
      <p className="text-xs">SRD 本地 {unionCounts(pending.local).daggerheart} 张，云端 {unionCounts(pending.cloud).daggerheart} 张 · 罗德岛本地 {unionCounts(pending.local)["rhodes-island"]} 张，云端 {unionCounts(pending.cloud)["rhodes-island"]} 张</p>
      <p className="text-xs leading-relaxed text-slate-600">请选择同步方式。并集会保留未修改的角色一份、修改前后各一份，以及两边新增的角色。修改时间和图片变化不计为不同版本。</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Button className="h-auto whitespace-normal py-3" variant="outline" disabled={state.busy} onClick={() => void resolve("local")}>用本地覆盖云端</Button>
        <Button className="h-auto whitespace-normal py-3" variant="outline" disabled={state.busy} onClick={() => void resolve("cloud")}>用云端覆盖本地</Button>
        <Button className="h-auto whitespace-normal py-3" disabled={state.busy || !mergeAllowed} onClick={() => void resolve("union")}>保留两边 · {merged.characters.length} 张</Button>
      </div>
      <p className={"text-xs " + (mergeAllowed ? "text-slate-500" : "text-amber-800")}>
        并集：SRD {counts.daggerheart}/30 张，罗德岛 {counts["rhodes-island"]}/30 张。
        {!mergeAllowed && "合并后超过上限，无法选择并集，请选择一种覆盖方式。"}
      </p>
      <p className="text-xs text-slate-500">未选择前不会覆盖任何一边。退出登录可取消本次同步。</p>
    </div>}
    {state.error && <p role="alert" className="mt-2 break-words text-xs text-red-700">{state.error}</p>}
  </section>
}
