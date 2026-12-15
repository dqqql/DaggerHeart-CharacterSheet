"use client"

import type React from "react"
import { memo, useState } from "react"
import { useAutoResizeFont } from "@/hooks/use-auto-resize-font"
import { useSheetFields, useSheetStore } from "@/lib/sheet-store"
import { ContentEditableField } from "@/components/ui/content-editable-field"
import { showFadeNotification } from "@/components/ui/fade-notification"
import { swapInventoryWeapon, type InventoryWeaponIndex } from "@/lib/inventory-weapon-swap"

interface InventoryWeaponSectionProps {
  index: InventoryWeaponIndex
  onOpenWeaponModal: (fieldName: string, slotType: "primary" | "secondary" | "inventory") => void;
}

export const InventoryWeaponSection = memo(function InventoryWeaponSection({
  index,
  onOpenWeaponModal,
}: InventoryWeaponSectionProps) {
  const nameField = `inventoryWeapon${index}Name` as const
  const traitField = `inventoryWeapon${index}Trait` as const
  const damageField = `inventoryWeapon${index}Damage` as const
  const featureField = `inventoryWeapon${index}Feature` as const
  const primaryField = `inventoryWeapon${index}Primary` as const
  const secondaryField = `inventoryWeapon${index}Secondary` as const

  const formData = useSheetFields(nameField, traitField, damageField, featureField, primaryField, secondaryField)
  const setSheetData = useSheetStore(state => state.setSheetData)
  const [isEditingName, setIsEditingName] = useState(false)

  const selection = `inventoryWeapon${index}Selection` as const
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setSheetData({ [name]: value, [selection]: { mode: "custom" } })
  }

  const openWeaponModal = (fieldName: string, slotType: "primary" | "secondary" | "inventory") => {
    onOpenWeaponModal(fieldName, slotType)
  }

  const handleEditName = () => {
    setIsEditingName(true)
  }

  const handleNameChange = (value: string) => {
    setSheetData({ [nameField]: value, [selection]: { mode: "custom" } })
  }

  const handleNameSubmit = () => {
    setIsEditingName(false)
  }

  const handleNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') {
      handleNameSubmit()
    }
  }

  /**
   * 处理武器交换或取消勾选（向后兼容）
   *
   * 行为：
   * 1. 如果 checkbox 当前为 true（老存档遗留状态），点击后仅取消勾选
   * 2. 如果 checkbox 为 false（新存档或已取消的老存档），执行武器交换
   */
  const handleWeaponSwap = (field: typeof primaryField | typeof secondaryField, targetType: 'primary' | 'secondary') => {
    const currentValue = formData[field]

    // 情况 1: 老存档遗留状态，用户点击取消勾选
    if (currentValue === true) {
      setSheetData((prev) => ({
        ...prev,
        [field]: false
      }))
      return
    }

    // 情况 2: 执行武器交换
    setSheetData((prev) => swapInventoryWeapon(prev, index, targetType))

    // 显示交换成功通知
    showFadeNotification({
      message: targetType === 'primary' ? '已设为主武器' : '已设为副武器',
      type: 'success',
      duration: 2000
    })
  }

  const { getElementProps } = useAutoResizeFont({
    maxFontSize: 14,
    minFontSize: 10
  })

  return (
    <div className="py-1 mb-1">

      <div className="grid grid-cols-10 gap-1">
        <div className="col-span-4">
          <label className="text-[8px] text-gray-600">名称</label>
          {isEditingName ? (
            <input
              type="text"
              value={formData[nameField] || ""}
              onChange={(e) => handleNameChange(e.target.value)}
              onKeyDown={handleNameKeyDown}
              onBlur={handleNameSubmit}
              className="w-full border border-gray-400 rounded p-0.5 h-6 text-sm px-2 bg-white focus:outline-none focus:border-blue-500"
              autoFocus
            />
          ) : (
            <div className="group flex w-full border border-gray-400 rounded h-6 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => openWeaponModal(nameField, "inventory")}
                className="flex-1 text-sm text-left px-2 py-0.5 hover:bg-gray-50 focus:outline-none"
              >
                {formData[nameField] || <span className="print:hidden">选择武器</span>}
              </button>
              <div className="w-px bg-gray-300 hidden group-hover:block"></div>
              <button
                type="button"
                onClick={handleEditName}
                className="w-8 hidden group-hover:flex items-center justify-center hover:bg-gray-50 focus:outline-none print:hidden"
                title="编辑名称"
              >
                <svg className="w-3 h-3 text-gray-500" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M11.498 1.5a.5.5 0 0 1 .707 0l2.295 2.295a.5.5 0 0 1 0 .707l-9.435 9.435a.5.5 0 0 1-.354.146H1.5a.5.5 0 0 1-.5-.5v-3.211a.5.5 0 0 1 .146-.354L10.582 1.5h.916zm-1 2.207-8.646 8.646v2.36h2.36l8.647-8.647L10.498 3.707z" />
                </svg>
              </button>
            </div>
          )}
        </div>
        <div className="col-span-3">
          <label className="text-[8px] text-gray-600">基本信息</label>
          <input
            type="text"
            name={traitField}
            value={formData[traitField]}
            onChange={handleInputChange}
            className="w-full border-b border-gray-400 focus:outline-none print-empty-hide text-sm"
          />
        </div>
        <div className="col-span-3">
          <label className="text-[8px] text-gray-600">伤害骰</label>
          <input
            type="text"
            name={damageField}
            value={formData[damageField]}
            onChange={handleInputChange}
            className="w-full border-b border-gray-400 focus:outline-none print-empty-hide text-sm"
          />
        </div>
      </div>

      <div className="mt-1">
        <ContentEditableField
          name={featureField}
          value={formData[featureField] || ""}
          onChange={handleInputChange}
          placeholder=""
          maxLines={2}
        />
      </div>

      <div className="flex gap-4 mt-1">
        <div className="flex items-center group">
          <input
            type="checkbox"
            id={primaryField}
            checked={!!formData[primaryField]} // Ensure value is boolean
            onChange={() => handleWeaponSwap(primaryField, 'primary')}
            className="mr-1 h-3 w-3 cursor-pointer"
          />
          <label htmlFor={primaryField} className="text-[8px] cursor-pointer group-hover:text-blue-600 transition-colors">
            设为主武器
          </label>
        </div>
        <div className="flex items-center group">
          <input
            type="checkbox"
            id={secondaryField}
            checked={!!formData[secondaryField]} // Ensure value is boolean
            onChange={() => handleWeaponSwap(secondaryField, 'secondary')}
            className="mr-1 h-3 w-3 cursor-pointer"
          />
          <label htmlFor={secondaryField} className="text-[8px] cursor-pointer group-hover:text-blue-600 transition-colors">
            设为副武器
          </label>
        </div>
      </div>
    </div>
  )
})
