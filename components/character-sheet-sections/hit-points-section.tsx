"use client"

import { memo, useMemo } from "react"
import { useSheetFields, useSheetStore, useSheetThresholdBreakdown } from "@/lib/sheet-store"
import {
  calculateHpMaxBreakdown,
  calculateStressMaxBreakdown,
  convertDisplayedDamageThresholdToManualModifier,
  convertDisplayedHpMaxToStoredBase,
  convertDisplayedStressMaxToStoredBase,
} from "@/lib/domain-card-derived-stats"
import type { SheetData } from "@/lib/sheet-data"
import { useExpressionInput } from "./use-composed-input"
import { adjustHpMax, totalUpgrade } from "@/lib/growth-data"
import { StatSourcePopover } from "@/components/ui/stat-source-popover"

export const HitPointsSection = memo(function HitPointsSection() {
  const setSheetData = useSheetStore((state) => state.setSheetData)
  const formData = useSheetFields("hp", "stress", "minorThreshold", "majorThreshold")
  const resourceInputs = useSheetFields("growth", "hpMax", "stressMax", "cards", "ruleSetId", "subclassRef", "level", "selectedModule")
  const thresholdBreakdown = useSheetThresholdBreakdown()
  const hpMaxBreakdown = useMemo(() => calculateHpMaxBreakdown(resourceInputs), [resourceInputs])
  const stressMaxBreakdown = useMemo(() => calculateStressMaxBreakdown(resourceInputs), [resourceInputs])
  const displayedHpMax = hpMaxBreakdown.total
  const minDisplayedHpMax = hpMaxBreakdown.automationBonus
  const displayedStressMax = stressMaxBreakdown.total
  const minDisplayedStressMax = stressMaxBreakdown.automationBonus

  const minorInput = useExpressionInput(formData.minorThreshold ?? "", value => {
    setSheetData(prev => ({
      minorThreshold: value,
      minorThresholdManualModifier: convertDisplayedDamageThresholdToManualModifier(prev, "minor", value),
    }))
  })
  const majorInput = useExpressionInput(formData.majorThreshold ?? "", value => {
    setSheetData(prev => ({
      majorThreshold: value,
      majorThresholdManualModifier: convertDisplayedDamageThresholdToManualModifier(prev, "major", value),
    }))
  })

  const handleMaxChange = (field: "hp" | "stress", value: string) => {
    const maxField = `${field}Max` as "hpMax" | "stressMax"
    const currentField = field

    if (value === "") {
      setSheetData({ [maxField]: undefined })
      return
    }

    if (!/^\d+$/.test(value)) return

    const intValue = parseInt(value) || 0
    if (intValue > 18) return

    setSheetData((prev) => {
      const nextMaxValue =
        field === "hp"
          ? convertDisplayedHpMaxToStoredBase(prev, intValue)
          : convertDisplayedStressMaxToStoredBase(prev, intValue)
      const updates: Partial<SheetData> = { [maxField]: nextMaxValue }
      // SRD finalization trims marks against the actual derived maximum.
      if (prev.ruleSetId === "daggerheart") return updates
      const currentArray = prev[currentField] || []
      const checkedCount = currentArray.filter(Boolean).length
      const cappedMax = intValue

      if (checkedCount > cappedMax) {
        const newArray = Array(currentArray.length).fill(false)
        for (let i = 0; i < cappedMax; i++) {
          newArray[i] = true
        }
        updates[currentField] = newArray
      }

      return updates
    })
  }

  const hpMaxInput = useExpressionInput(String(displayedHpMax), value => handleMaxChange("hp", value))
  const stressMaxInput = useExpressionInput(String(displayedStressMax), value => handleMaxChange("stress", value))

  const handleIncreaseMax = (field: "hp" | "stress") => {
    const currentMax = field === "hp" ? displayedHpMax : displayedStressMax
    if (currentMax < 18) {
      handleMaxChange(field, String(currentMax + 1))
    }
  }

  const handleDecreaseMax = (field: "hp" | "stress") => {
    const currentMax = field === "hp" ? displayedHpMax : displayedStressMax
    const minValue = field === "hp" ? minDisplayedHpMax : minDisplayedStressMax
    if (currentMax > minValue) {
      handleMaxChange(field, String(currentMax - 1))
    }
  }

  const renderBoxes = (field: "hp" | "stress", total: number) => {
    const fieldArray = Array.isArray(formData[field]) ? (formData[field] as boolean[]) : Array(total).fill(false)
    const effectiveMax = field === "hp" ? displayedHpMax : displayedStressMax

    const handleClick = (index: number) => {
      const newFieldData = [...fieldArray]
      if (resourceInputs.ruleSetId === "daggerheart") {
        while (newFieldData.length < total) newFieldData.push(false)
      }
      const lastCheckedIndex = fieldArray.lastIndexOf(true)

      if (lastCheckedIndex === index) {
        for (let i = 0; i < newFieldData.length; i++) {
          newFieldData[i] = false
        }
      } else {
        for (let i = 0; i < newFieldData.length; i++) {
          newFieldData[i] = i <= index
        }
      }

      setSheetData({ [field]: newFieldData })
    }

    if (resourceInputs.ruleSetId === "daggerheart") {
      return <div className="dh-marks" style={{ gridTemplateColumns: `repeat(${total}, 1fr)` }}>
        {Array.from({ length: total }, (_, i) => (
          <button type="button" key={i} role="checkbox" aria-checked={!!fieldArray[i]}
            aria-label={`${field === "hp" ? "生命" : "压力"}第 ${i + 1} 格`}
            disabled={i >= effectiveMax} onClick={() => handleClick(i)} />
        ))}
      </div>
    }

    return (
      <div className="flex gap-1 flex-wrap">
        {Array(total)
          .fill(0)
          .map((_, i) => {
            const isWithinMax = i < effectiveMax
            const isChecked = fieldArray[i] || false

            return (
              <div
                key={`${String(field)}-${i}`}
                className={`w-4 h-4 border-2 ${
                  isWithinMax ? "border-gray-800 cursor-pointer" : "border-gray-400 border-dashed"
                } ${isChecked ? "bg-gray-800" : "bg-white"} ${i > 0 && i % 6 === 0 ? "ml-1" : ""}`}
                onClick={() => {
                  if (isWithinMax) {
                    handleClick(i)
                  }
                }}
              />
            )
          })}
      </div>
    )
  }

  return (
    <div className="py-1 mb-1 print:mt-1.5">
      <h3 className="text-xs font-bold text-center mb-2.5">生命点与压力点</h3>

      <div className="dh-thresholds flex justify-between items-center gap-1">
        <div className="bg-gray-800 text-white text-[10px] p-1 text-center rounded-md flex-1">
          <div>轻度伤害</div>
          <div className="text-[8px] mt-0.5 text-gray-300">标记 1 生命点</div>
        </div>
        <input
          type="text"
          name="minorThreshold"
          {...minorInput}
          className="w-10 text-center text-m border border-gray-400 rounded mx-1 print-empty-hide"
        />
        <div className="bg-gray-800 text-white text-[10px] p-1 text-center rounded-md flex-1">
          <div className="flex items-center justify-center gap-1">
            <span>重度伤害</span>
            <StatSourcePopover
              title="重度伤害阈值"
              value={thresholdBreakdown.minor.display}
              sources={thresholdBreakdown.minor.sources}
                onReset={() => setSheetData({ minorThresholdManualModifier: "" })}
            />
          </div>
          <div className="text-[8px] mt-0.5 text-gray-300">标记 2 生命点</div>
        </div>
        <input
          type="text"
          name="majorThreshold"
          {...majorInput}
          className="w-10 text-center text-m border border-gray-400 rounded mx-1 print-empty-hide"
        />
        <div className="bg-gray-800 text-white text-[10px] p-1 text-center rounded-md flex-1">
          <div className="flex items-center justify-center gap-1">
            <span>严重伤害</span>
            <StatSourcePopover
              title="严重伤害阈值"
              value={thresholdBreakdown.major.display}
              sources={thresholdBreakdown.major.sources}
                onReset={() => setSheetData({ majorThresholdManualModifier: "" })}
            />
          </div>
          <div className="text-[8px] mt-0.5 text-gray-300">标记 3 生命点</div>
        </div>
      </div>

      {resourceInputs.ruleSetId === "daggerheart" ? (["hp", "stress"] as const).map(field => {
        const hp = field === "hp"
        const name = hp ? "生命" : "压力"
        const breakdown = hp ? hpMaxBreakdown : stressMaxBreakdown
        const min = hp ? minDisplayedHpMax : minDisplayedStressMax
        const max = breakdown.total
        const base = hp ? resourceInputs.cards[0]?.professionSpecial?.起始生命 ?? 6 : 6
        const upgrades = totalUpgrade(resourceInputs.growth, field)
        const vitality = resourceInputs.growth?.vitality?.[field] ?? 0
        const overflow = hp ? resourceInputs.growth?.hpOverflow ?? 0 : 0
        const automaticBase = base + upgrades + vitality
        const manual = breakdown.sources[0].value + overflow - automaticBase
        const sources = [
          { label: hp ? "职业基础生命" : "基础压力", value: base },
          { label: "升级选项", value: upgrades },
          { label: "蓬勃生命", value: vitality },
          { label: "手动修正", value: manual },
          ...(overflow ? [{ label: "上限范围修正", value: -overflow }] : []),
          ...breakdown.sources.slice(1),
        ].filter(line => line.value !== 0)
        return <div key={field} className="dh-resource">
          <div className="dh-resource-heading">
            <b>{name}</b>
            <StatSourcePopover title={name + "上限"} value={breakdown.display} sources={sources}
              onReset={manual ? () => {
                if (!hp) return setSheetData({ stressMax: automaticBase })
                const growth = { ...resourceInputs.growth }
                delete growth.hpOverflow
                setSheetData({ hpMax: adjustHpMax(automaticBase, 0, growth), growth })
              } : undefined} />
            <span>已标记 {formData[field]?.filter(Boolean).length ?? 0} / {max}</span>
            <div className="dh-limit print:hidden">
              上限
              <button type="button" aria-label={"减少" + name + "上限"} disabled={max <= min}
                onClick={() => handleDecreaseMax(field)}>−</button>
              <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={name + "上限"}
                {...(hp ? hpMaxInput : stressMaxInput)} onFocus={event => event.target.select()} />
              <button type="button" aria-label={"增加" + name + "上限"} disabled={max >= 18}
                onClick={() => handleIncreaseMax(field)}>＋</button>
            </div>
          </div>
          {renderBoxes(field, Math.min(18, Math.max(12, max)))}
        </div>
      }) : (
        <div className="mt-1 space-y-1">
          <div className="flex items-center justify-between group">
            <span className="font-bold mr-2 text-xs">
              <span className="inline-flex items-center gap-1">
                生命点
                <StatSourcePopover
                  title="生命上限"
                  value={hpMaxBreakdown.display}
                  sources={hpMaxBreakdown.sources}
                />
              </span>
              {resourceInputs.cards?.[0]?.professionSpecial?.["起始生命"] && (
                <span className="text-[10px] text-gray-600 ml-1">
                  (职业初始: {resourceInputs.cards?.[0]?.professionSpecial?.["起始生命"] ?? "未知"})
                </span>
              )}
            </span>
            <div className="flex items-center">
              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 print:hidden">
                <button
                  onClick={() => handleDecreaseMax("hp")}
                  disabled={displayedHpMax <= minDisplayedHpMax}
                  className="w-6 h-6 sm:w-5 sm:h-5 flex items-center justify-center hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed text-base sm:text-sm text-gray-400 sm:text-gray-800 transition-colors"
                  title="减少生命点上限"
                >
                  -
                </button>
                <button
                  onClick={() => handleIncreaseMax("hp")}
                  disabled={displayedHpMax >= 18}
                  className="w-6 h-6 sm:w-5 sm:h-5 flex items-center justify-center hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed text-base sm:text-sm text-gray-400 sm:text-gray-800 transition-colors"
                  title="增加生命点上限"
                >
                  +
                </button>
              </div>

              <span className="text-[9px] mr-1 print:hidden">最大值</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                {...hpMaxInput}
                onFocus={(e) => e.target.select()}
                placeholder="6"
                className="w-8 text-center border border-gray-400 rounded text-xs print:hidden"
              />
            </div>
          </div>
          {renderBoxes("hp", 18)}

          <div className="flex items-center justify-between group">
            <span className="inline-flex items-center gap-1 font-bold mr-2 text-xs">
              压力点
              <StatSourcePopover
                title="压力上限"
                value={stressMaxBreakdown.display}
                sources={stressMaxBreakdown.sources}
              />
            </span>
            <div className="flex items-center">
              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 print:hidden">
                <button
                  onClick={() => handleDecreaseMax("stress")}
                  disabled={displayedStressMax <= minDisplayedStressMax}
                  className="w-6 h-6 sm:w-5 sm:h-5 flex items-center justify-center hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed text-base sm:text-sm text-gray-400 sm:text-gray-800 transition-colors"
                  title="减少压力上限"
                >
                  -
                </button>
                <button
                  onClick={() => handleIncreaseMax("stress")}
                  disabled={displayedStressMax >= 18}
                  className="w-6 h-6 sm:w-5 sm:h-5 flex items-center justify-center hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed text-base sm:text-sm text-gray-400 sm:text-gray-800 transition-colors"
                  title="增加压力上限"
                >
                  +
                </button>
              </div>

              <span className="text-[9px] mr-1 print:hidden">最大值</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                {...stressMaxInput}
                onFocus={(e) => e.target.select()}
                placeholder="6"
                className="w-8 text-center border border-gray-400 rounded text-xs print:hidden"
              />
            </div>
          </div>
          {renderBoxes("stress", 18)}
        </div>
      )}
    </div>
  )
})
