"use client"
import { sheetStyle } from "./layout/daggerheart-paper"
import { DaggerheartStory } from "./character-sheet-page-two-sections/daggerheart-story"

import type React from "react"
import { useRef, useState } from "react"
import {
  rhodesIslandUpgradeOptionsData,
  upgradeOptionsData,
  type UpgradeOption,
} from "@/data/list/upgrade"
import { useSheetStore, useSafeSheetData } from "@/lib/sheet-store"
import { createEmptyCard, isEmptyCard, type StandardCard } from "@/card/card-types"
import { showFadeNotification } from "@/components/ui/fade-notification"
import { holdCard } from "@/lib/held-card"
import { applyUpgrade, undoUpgrade } from "@/lib/growth"
import type { CardChoice } from "./character-sheet-page-two-sections/upgrade-section"
import { PermanentEffects } from "./domain-card-effects/permanent-effects"
import {
  convertDisplayedHpMaxToStoredBase,
  convertDisplayedStressMaxToStoredBase,
  getDisplayedHpMax,
  getDisplayedStressMax,
} from "@/lib/domain-card-derived-stats"
import { CharacterDescriptionSection } from "@/components/character-sheet-page-two-sections/character-description-section"
import { CardDeckSection } from "@/components/character-sheet-page-two-sections/card-deck-section"
import { UpgradeSection } from "@/components/character-sheet-page-two-sections/upgrade-section"
import { PageHeader } from "@/components/page-header"
import { CardSelectionModal } from "@/components/modals/card-selection-modal"
import { RhodesMulticlassModal } from "@/components/modals/rhodes-multiclass-modal"
import { rhodesIslandCards } from "@/data/rhodes-island"
import { getRuleSetModule } from "@/lib/rulesets/registry"
import { usePrintPreview } from "@/contexts/print-context"

function createEmptyInventoryCards() {
  return Array(20)
    .fill(0)
    .map(() => createEmptyCard())
}

export default function CharacterSheetPageTwo() {
  const generation = useSheetStore(state => state.sheetDataGeneration)
  return <CharacterSheetBack key={generation} />
}

function CharacterSheetBack() {
  const setFormData = useSheetStore(state => state.setSheetData)
  const isPrintPreview = usePrintPreview()
  const [showUpgrades, setShowUpgrades] = useState(false)
  const upgradesExpanded = isPrintPreview || showUpgrades
  const safeFormData = useSafeSheetData()
  const updateHPMax = useSheetStore((state) => state.updateHPMax)
  const updateStressMax = useSheetStore((state) => state.updateStressMax)
  const displayedHpMax = getDisplayedHpMax(safeFormData)
  const displayedStressMax = getDisplayedStressMax(safeFormData)
  const minDisplayedHpMax = getDisplayedHpMax({ ...safeFormData, hpMax: 0 })
  const minDisplayedStressMax = getDisplayedStressMax({ ...safeFormData, stressMax: 0 })
  const ruleSet = getRuleSetModule(safeFormData.ruleSetId)

  const [upgradeDomainModalOpen, setUpgradeDomainModalOpen] = useState(false)
  const [upgradeDomainCardIndex, setUpgradeDomainCardIndex] = useState<number>(-1)
  const [upgradeDomainLevels, setUpgradeDomainLevels] = useState<string[] | undefined>(undefined)

  const [upgradeSubclassModalOpen, setUpgradeSubclassModalOpen] = useState(false)
  const [upgradeSubclassCardIndex, setUpgradeSubclassCardIndex] = useState<number>(-1)

  const [pendingChoice, setPendingChoice] = useState<CardChoice>()
  const [multiclassWizardOpen, setMulticlassWizardOpen] = useState(false)
  const [pendingMulticlassCheck, setPendingMulticlassCheck] = useState<{ key: string; index: number } | null>(null)

  const isUpdatingRef = useRef(false)

  const handleCardChange = (index: number, card: StandardCard) => {
    if (isUpdatingRef.current) return

    isUpdatingRef.current = true

    setFormData((prev) => {
      const newCards = [...(prev.cards || [])]
      newCards[index] = prev.ruleSetId === "daggerheart" && !isEmptyCard(card) && !card.instanceId ? holdCard(card) : card
      return { ...prev, cards: newCards }
    })

    setTimeout(() => {
      isUpdatingRef.current = false
    }, 0)
  }

  const handleInventoryCardChange = (index: number, card: StandardCard) => {
    if (isUpdatingRef.current) return

    isUpdatingRef.current = true

    setFormData((prev) => {
      const newInventoryCards = [...(prev.inventory_cards || createEmptyInventoryCards())]
      newInventoryCards[index] = prev.ruleSetId === "daggerheart" && !isEmptyCard(card) && !card.instanceId ? holdCard(card) : card
      return { ...prev, inventory_cards: newInventoryCards }
    })

    setTimeout(() => {
      isUpdatingRef.current = false
    }, 0)
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const toggleUpgradeCheckbox = (checkKey: string, index: number, checked: boolean) => {
    setFormData((prev) => {
      const checkedUpgrades = prev.checkedUpgrades ?? {
        tier1: {},
        tier2: {},
        tier3: {},
      }

      const newCheckedUpgrades: Record<string, Record<number, boolean>> = {
        ...checkedUpgrades,
        tier1: checkedUpgrades.tier1 ?? {},
        tier2: checkedUpgrades.tier2 ?? {},
        tier3: checkedUpgrades.tier3 ?? {},
      }

      if (!newCheckedUpgrades[checkKey]) {
        newCheckedUpgrades[checkKey] = {}
      }

      newCheckedUpgrades[checkKey] = {
        ...newCheckedUpgrades[checkKey],
        [index]: checked,
      }

      return {
        ...prev,
        checkedUpgrades: newCheckedUpgrades as any,
      }
    })
  }

  const handleUpgradeCheck = (checkKeyOrTier: string, index: number) => {
    const tierMatch = checkKeyOrTier.match(/^(tier\d+)/)
    const tier = tierMatch ? tierMatch[1] : checkKeyOrTier
    const currentlyChecked = safeFormData.checkedUpgrades?.[checkKeyOrTier as keyof typeof safeFormData.checkedUpgrades]?.[index] ?? false
    const newCheckedState = !currentlyChecked

    const tierNum = parseInt(tier.replace("tier", ""))
    const options = getUpgradeOptions(tierNum)
    const option = options.find((item, optionIndex) => (item.stateIndex ?? optionIndex) === index)

    if (option && ruleSet.id === "daggerheart") {
      if (currentlyChecked) {
        const effect = safeFormData.growth?.choices?.[checkKeyOrTier]
        const remove = effect?.type === "card" && window.confirm("同时移除这次升级获得的卡牌？取消则保留卡牌，只撤销升级。")
        setFormData(prev => undoUpgrade(prev, checkKeyOrTier, index, remove))
        if (!effect && !["domain-card", "subclass-upgrade", "multiclass"].includes(option.action)) {
          showFadeNotification({ message: "旧记录没有可核实的加值，仅取消勾选，请手动核对数值。", type: "info" })
        }
      } else if (option.action === "hp" || option.action === "stress" || option.action === "proficiency") {
        const type = option.action
        setFormData(prev => applyUpgrade(prev, checkKeyOrTier, index, { type }))
      } else {
        toggleUpgradeCheckbox(checkKeyOrTier, index, true)
      }
      return
    }
    if (option) {
      switch (option.action) {
      case "multiclass": {
        if (!ruleSet.capabilities.ancestryExperience) break

        const branchOption = options.find((item) => item.action === "subclass-upgrade")
        const branchIndex = branchOption?.stateIndex
        const branchKey = `${tier}-${branchIndex}-0`
        if (newCheckedState && branchIndex !== undefined && isUpgradeChecked(branchKey, branchIndex)) {
          showFadeNotification({ message: "本位阶的“兼职”与“升级分支”互斥", type: "error", position: "middle" })
          return
        }
        if (newCheckedState && safeFormData.multiclassSelection) {
          showFadeNotification({ message: "每名角色只能取得一次兼职", type: "error", position: "middle" })
          return
        }
        if (currentlyChecked) {
          const selectedIds = new Set([
            safeFormData.multiclassSelection?.profession.id,
            safeFormData.multiclassSelection?.branch.id,
          ].filter(Boolean))
          setFormData(prev => ({
            ...prev,
            multiclassSelection: undefined,
            cards: prev.cards.map((card, cardIndex) => cardIndex >= 5 && selectedIds.has(card.id) ? createEmptyCard() : card),
          }))
          toggleUpgradeCheckbox(checkKeyOrTier, index, false)
          return
        }
        setPendingMulticlassCheck({ key: checkKeyOrTier, index })
        setMulticlassWizardOpen(true)
        return
      }

      case "select-module":
        if (currentlyChecked) {
          setFormData({ selectedModule: undefined })
        }
        toggleUpgradeCheckbox(checkKeyOrTier, index, newCheckedState)
        return

      case "attribute":
        if (!currentlyChecked) break
        const rollbackAttributeUpgrade = useSheetStore.getState().rollbackAttributeUpgrade
        const result = rollbackAttributeUpgrade(checkKeyOrTier)

        if (result.success) {
          showFadeNotification({
            message: "已撤回属性升级，属性值已恢复",
            type: "success",
            position: "middle",
          })
        } else if (result.reason === "no-record") {
          showFadeNotification({
            message: "升级记录已丢失，无法自动回滚，请手动调整属性值",
            type: "error",
            position: "middle",
          })
        } else if (result.reason === "conflict") {
          showFadeNotification({
            message: "属性已被其他操作修改，无法自动回滚，请手动调整",
            type: "error",
            position: "middle",
          })
        }

        toggleUpgradeCheckbox(checkKeyOrTier, index, false)
        return

      case "experience": {
        if (!currentlyChecked) break
        const restoreExperienceValuesSnapshot = useSheetStore.getState().restoreExperienceValuesSnapshot
        const result = restoreExperienceValuesSnapshot()

        if (result.reason === "conflict") {
          showFadeNotification({
            message: "检测到经历加值已被其他升级修改，无法回滚",
            type: "error",
            position: "middle",
          })
        } else if (result.reason === "no-snapshot") {
          showFadeNotification({
            message: "经历升级记录已丢失，请手动回滚",
            type: "error",
            position: "middle",
          })
        } else {
          showFadeNotification({
            message: "已撤回经历升级，经历加值已恢复",
            type: "success",
            position: "middle",
          })
        }

        toggleUpgradeCheckbox(checkKeyOrTier, index, false)
        return
      }

      case "evasion": {
        if (!currentlyChecked) break
        const restoreEvasionSnapshot = useSheetStore.getState().restoreEvasionSnapshot
        const result = restoreEvasionSnapshot()

        if (result.reason === "conflict") {
          showFadeNotification({
            message: "检测到闪避值已被其他升级修改，无法回滚",
            type: "error",
            position: "middle",
          })
        } else if (result.reason === "no-snapshot") {
          showFadeNotification({
            message: "闪避值升级记录已丢失，请手动回滚",
            type: "error",
            position: "middle",
          })
        } else {
          showFadeNotification({
            message: "已撤回闪避值升级，闪避值已恢复",
            type: "success",
            position: "middle",
          })
        }

        toggleUpgradeCheckbox(checkKeyOrTier, index, false)
        return
      }

      case "hp": {
        const currentHP = displayedHpMax
        if (newCheckedState) {
          const newValue = Math.min(currentHP + 1, 18)
          updateHPMax(convertDisplayedHpMaxToStoredBase(safeFormData, newValue))
          showFadeNotification({
            message: `生命槽上限 +1，当前为 ${newValue}`,
            type: "success",
            position: "middle",
          })
        } else {
          const newValue = Math.max(currentHP - 1, minDisplayedHpMax)
          updateHPMax(convertDisplayedHpMaxToStoredBase(safeFormData, newValue))
          showFadeNotification({
            message: `生命槽上限 -1，当前为 ${newValue}`,
            type: "success",
            position: "middle",
          })
        }
        break
      }

      case "stress": {
        const currentStress = displayedStressMax
        if (newCheckedState) {
          const newValue = Math.min(currentStress + 1, 18)
          updateStressMax(convertDisplayedStressMaxToStoredBase(safeFormData, newValue))
          showFadeNotification({
            message: `压力槽上限 +1，当前为 ${newValue}`,
            type: "success",
            position: "middle",
          })
        } else {
          const newValue = Math.max(currentStress - 1, minDisplayedStressMax)
          updateStressMax(convertDisplayedStressMaxToStoredBase(safeFormData, newValue))
          showFadeNotification({
            message: `压力槽上限 -1，当前为 ${newValue}`,
            type: "success",
            position: "middle",
          })
        }
        break
      }

      case "proficiency": {
        const currentProficiency = Array.isArray(safeFormData.proficiency)
          ? safeFormData.proficiency
          : Array(6).fill(false)
        const currentCount = currentProficiency.filter((value) => value === true).length

        if (newCheckedState) {
          if (currentCount < 6) {
            const newProficiency = [...currentProficiency]
            newProficiency[currentCount] = true
            setFormData({ proficiency: newProficiency })
            showFadeNotification({
              message: `熟练值 +1，当前为 ${currentCount + 1}/6`,
              type: "success",
              position: "middle",
            })
          }
        } else if (currentCount > 0) {
          const newProficiency = [...currentProficiency]
          newProficiency[currentCount - 1] = false
          setFormData({ proficiency: newProficiency })
          showFadeNotification({
            message: `熟练值 -1，当前为 ${currentCount - 1}/6`,
            type: "success",
            position: "middle",
          })
        }
        break
      }

      case "domain-card":
      case "subclass-upgrade":
        break
      }
    }

    toggleUpgradeCheckbox(checkKeyOrTier, index, newCheckedState)
  }

  const isUpgradeChecked = (tier: string, index: number): boolean => {
    return !!safeFormData.checkedUpgrades?.[tier as keyof typeof safeFormData.checkedUpgrades]?.[index]
  }

  const getUpgradeOptions = (tier: number): UpgradeOption[] => {
    const baseUpgrades: UpgradeOption[] = [...upgradeOptionsData.baseUpgrades]
    const tierKey = `tier${tier}` as keyof typeof upgradeOptionsData.tierLevelCaps
    const levelCap = upgradeOptionsData.tierLevelCaps[tierKey] || ""
    const domainLevelCap = upgradeOptionsData.domainLevelCaps[tierKey] || 10

    const processedBaseUpgrades = baseUpgrades.map((option) => ({
      ...option,
      label: option.label.replace("{LEVEL_CAP}", levelCap),
      domainLevelCap: option.action === "domain-card" ? domainLevelCap : option.domainLevelCap,
    }))

    if (ruleSet.capabilities.ancestryExperience) {
      const tierSpecificKey = `tier${tier}` as keyof typeof rhodesIslandUpgradeOptionsData
      return [...(rhodesIslandUpgradeOptionsData[tierSpecificKey] || [])]
    }

    const tierSpecificKey = `tier${tier}` as keyof typeof upgradeOptionsData.tierSpecificUpgrades
    const tierSpecificUpgrades = upgradeOptionsData.tierSpecificUpgrades[tierSpecificKey] || []

    return [...processedBaseUpgrades, ...tierSpecificUpgrades]
  }

  const handleOpenUpgradeDomainModal = (cardIndex: number, levels?: string[], choice?: CardChoice) => {
    setPendingChoice(choice)
    setUpgradeDomainCardIndex(cardIndex)
    setUpgradeDomainLevels(levels)
    setUpgradeDomainModalOpen(true)
  }

  const handleOpenUpgradeSubclassModal = (cardIndex: number, _profession?: string, choice?: CardChoice) => {
    setPendingChoice(choice)
    setUpgradeSubclassCardIndex(cardIndex)
    setUpgradeSubclassModalOpen(true)
  }

  const acceptUpgradeCard = (slot: number, card: StandardCard) => {
    if (!pendingChoice) {
      handleCardChange(slot, card)
      return
    }
    const { key, index } = pendingChoice
    const data = useSheetStore.getState().sheetData
    const patch = applyUpgrade(data, key, index, { type: "card", slot, card })
    if (patch.cards) setFormData(patch)
    else showFadeNotification({ message: "卡位已变动或升级已勾选，未添加卡牌。", type: "error" })
    setPendingChoice(undefined)
  }

  return (
    <>
      <div />

      <div className="w-full max-w-[210mm] mx-auto">
        <div
          data-ri-sheet-page="cards"
          className="a4-page p-2 bg-white text-gray-800 shadow-lg print:shadow-none rounded-md"
          data-dh-page={ruleSet.id === "daggerheart" ? "back" : undefined}
          style={ruleSet.id === "daggerheart" ? sheetStyle(safeFormData.cards?.[0]) : { width: "210mm" }}
        >
          {ruleSet.id === "daggerheart" ? <DaggerheartStory sheet={safeFormData} /> : <>
            <PageHeader />
            <CharacterDescriptionSection formData={safeFormData} handleInputChange={handleInputChange} />
          </>}
          <CardDeckSection
            formData={safeFormData}
            onCardChange={handleCardChange}
            onInventoryCardChange={handleInventoryCardChange}
          />

          {ruleSet.id === "daggerheart" && !isPrintPreview && <PermanentEffects data={safeFormData} />}
          {ruleSet.id === "daggerheart" && !isPrintPreview && (
            <button type="button" className="dh-upgrades print:hidden" aria-expanded={showUpgrades}
              onClick={() => setShowUpgrades(!showUpgrades)}>
              <span>升级选项 · 等级 2–10</span><span aria-hidden="true">{showUpgrades ? "−" : "＋"}</span>
            </button>
          )}
          <div
            data-dh-upgrades-panel={ruleSet.id === "daggerheart" ? "true" : undefined}
            hidden={ruleSet.id === "daggerheart" && !upgradesExpanded}
            className="mt-3 grid grid-cols-3 gap-3 text-m"
          >
            <UpgradeSection
              tier={1}
              title={ruleSet.capabilities.ancestryExperience ? "T2：等级2-4" : "位阶2 等级 2-4"}
              description={ruleSet.capabilities.ancestryExperience ? "当你到达 2 级时，获得一项额外+2经历，将你的熟练值+1，并提升你的武器原型至正式干员级别（升级你的子职特性）。" : "当你到达 2 级时：获得一项额外 +2 经历，熟练值 +1。"}
              formData={safeFormData}
              isUpgradeChecked={isUpgradeChecked}
              handleUpgradeCheck={handleUpgradeCheck}
              toggleUpgradeCheckbox={toggleUpgradeCheckbox}
              getUpgradeOptions={getUpgradeOptions}
              onCardChange={handleCardChange}
              onOpenCardModal={handleOpenUpgradeDomainModal}
              onOpenSubclassModal={handleOpenUpgradeSubclassModal}
            />

            <UpgradeSection
              tier={2}
              title={ruleSet.capabilities.ancestryExperience ? "T3：等级5-7" : "位阶3 等级 5-7"}
              description={ruleSet.capabilities.ancestryExperience ? "当你到达 5 级时，获得一项额外+2经历，清除你所有角色属性上的标记，将你的熟练值+1，并提升你的武器原型至资深干员级别（升级你的子职特性）。" : "当你到达 5 级时：获得一项额外 +2 经历，清除所有属性升级标记，熟练值 +1。"}
              formData={safeFormData}
              isUpgradeChecked={isUpgradeChecked}
              handleUpgradeCheck={handleUpgradeCheck}
              toggleUpgradeCheckbox={toggleUpgradeCheckbox}
              getUpgradeOptions={getUpgradeOptions}
              onCardChange={handleCardChange}
              onOpenCardModal={handleOpenUpgradeDomainModal}
              onOpenSubclassModal={handleOpenUpgradeSubclassModal}
            />

            <UpgradeSection
              tier={3}
              title={ruleSet.capabilities.ancestryExperience ? "T4：等级8-10" : "位阶4 等级 8-10"}
              description={ruleSet.capabilities.ancestryExperience ? "当你到达 8 级时，获得一项额外+2经历，清除你所有角色属性上的标记，将你的熟练值+1，并提升你的武器调整值+3，解锁一项专属模组器）。" : "当你到达 8 级时：获得一项额外 +2 经历，清除所有属性升级标记，熟练值 +1。"}
              formData={safeFormData}
              isUpgradeChecked={isUpgradeChecked}
              handleUpgradeCheck={handleUpgradeCheck}
              toggleUpgradeCheckbox={toggleUpgradeCheckbox}
              getUpgradeOptions={getUpgradeOptions}
              onCardChange={handleCardChange}
              onOpenCardModal={handleOpenUpgradeDomainModal}
              onOpenSubclassModal={handleOpenUpgradeSubclassModal}
            />
          </div>
          {ruleSet.id === "daggerheart" && <footer className="dh-footer">Daggerheart © Darrington Press 2025</footer>}
        </div>
      </div>

      <CardSelectionModal
        isOpen={upgradeDomainModalOpen}
        onClose={() => setUpgradeDomainModalOpen(false)}
        onSelect={(card) => {
          acceptUpgradeCard(upgradeDomainCardIndex, card)
          setUpgradeDomainModalOpen(false)
        }}
        selectedCardIndex={upgradeDomainCardIndex}
        initialTab="domain"
        initialLevels={upgradeDomainLevels}
      />

      <CardSelectionModal
        isOpen={upgradeSubclassModalOpen}
        onClose={() => {
          setUpgradeSubclassModalOpen(false)
        }}
        onSelect={(card) => {
          acceptUpgradeCard(upgradeSubclassCardIndex, card)
          setUpgradeSubclassModalOpen(false)
        }}
        selectedCardIndex={upgradeSubclassCardIndex}
        initialTab="subclass"
      />

      <RhodesMulticlassModal
        open={multiclassWizardOpen}
        mainProfessionId={safeFormData.professionRef?.id}
        onOpenChange={(open) => {
          setMulticlassWizardOpen(open)
          if (!open) setPendingMulticlassCheck(null)
        }}
        onConfirm={(selection) => {
          const selectedCards = rhodesIslandCards.filter(card =>
            card.id === selection.profession.id ||
            card.id === selection.branch.id ||
            (card.type === "domain" && card.level === 1 && card.class === selection.domain.name)
          ) as StandardCard[]
          setFormData(prev => {
            const cards = [...prev.cards]
            for (const selectedCard of selectedCards) {
              const emptyIndex = cards.findIndex((card, index) => index >= 5 && isEmptyCard(card))
              if (emptyIndex >= 0) cards[emptyIndex] = selectedCard
            }
            return { ...prev, multiclassSelection: selection, cards }
          })
          if (pendingMulticlassCheck) {
            toggleUpgradeCheckbox(pendingMulticlassCheck.key, pendingMulticlassCheck.index, true)
          }
        }}
      />
    </>
  )
}
