"use client"

import { useState } from "react"
import { choosePermanent, focusedSlot, hasEffect, removePermanent } from "@/lib/permanent-effects"
import type { SheetData } from "@/lib/sheet-data"
import { useSheetStore } from "@/lib/sheet-store"
import { showFadeNotification } from "@/components/ui/fade-notification"
import { MasterOfTheCraftDialog, VitalityChoiceDialog } from "./domain-card-automation-dialogs"

const names = { vitality: "蓬勃生命", "master-of-the-craft": "技艺大师" } as const

export function PermanentEffects({ data }: { data: SheetData }) {
  const [open, setOpen] = useState<keyof typeof names>()
  const setSheetData = useSheetStore(s => s.setSheetData)

  function confirm(selection: Parameters<typeof choosePermanent>[1]) {
    const patch = choosePermanent(data, selection, hasEffect(data, selection.id))
    setOpen(undefined)
    if (!patch.growth) {
      showFadeNotification({ message: "未应用效果，请确认宝库有空位、卡牌和所选经历仍然有效。", type: "error" })
      return
    }
    setSheetData(patch)
  }

  return <div className="print:hidden text-xs">
    {(Object.keys(names) as (keyof typeof names)[]).map(id => {
      const applied = hasEffect(data, id)
      if (!applied && focusedSlot(data, id) < 0) return null
      const historical = applied && !(id === "vitality" ? data.growth?.vitality : data.growth?.master)
      return <div key={id} className="my-2 flex items-center gap-3">
        <strong>{names[id]}</strong>
        {historical && <span>旧记录缺少实际增量，撤销仅清除记录和自动阈值，请手动核对数值。</span>}
        {!historical && <button type="button" className="underline" onClick={() => setOpen(id)}>
          {applied ? "重选永久效果" : "选择永久效果并移入宝库"}
        </button>}
        {applied && <button type="button" className="underline"
          onClick={() => setSheetData(prev => removePermanent(prev, id))}>撤销效果</button>}
      </div>
    })}
    <VitalityChoiceDialog open={open === "vitality"} onOpenChange={() => setOpen(undefined)}
      onConfirm={choices => confirm({ id: "vitality", choices })} />
    <MasterOfTheCraftDialog open={open === "master-of-the-craft"} onOpenChange={() => setOpen(undefined)}
      formData={data} onConfirm={targets => confirm({ id: "master-of-the-craft", targets })} />
  </div>
}
