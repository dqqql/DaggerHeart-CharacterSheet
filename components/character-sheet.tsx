"use client"
import { DaggerheartTypeface, Panel, sheetStyle } from "./layout/daggerheart-paper"

import { memo, useCallback, useState, useEffect, useRef } from "react"
import { primaryWeapons, Weapon } from "@/data/list/primary-weapon"
import { secondaryWeapons } from "@/data/list/secondary-weapon"
import { hopeFearPrimaryWeapons, hopeFearSecondaryWeapons } from "@/data/list/hope-fear-equipment"
import {
  CardType, // Import CardType
  getStandardCardsByType,
} from "@/card"
import { useCardStore } from "@/card/stores/unified-card-store"
import {
  useSheetStore,
  useSheetFields,
  useSheetArmorBoxes,
  useSheetProficiency,
  useSheetEvasionBreakdown,
  useSheetArmorBreakdown,
} from "@/lib/sheet-store"
import { useExpressionInput } from "@/components/character-sheet-sections/use-composed-input"
import { defaultSheetData } from "@/lib/default-sheet-data"
import {
  buildSingleAncestrySelection,
  clearAncestrySelection,
  normalizeSingleAncestrySelection,
} from "@/lib/ancestry-utils"

import {
  CharacterSheetSelectionModals,
  type CharacterSheetSelectionModalsHandle,
} from "@/components/character-sheet-selection-modals"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

// Import sections
import { HeaderSection } from "@/components/character-sheet-sections/header-section"
import { AttributesSection } from "@/components/character-sheet-sections/attributes-section"
import { HitPointsSection } from "@/components/character-sheet-sections/hit-points-section"
import { HopeSection } from "@/components/character-sheet-sections/hope-section"
import { ExperienceSection } from "@/components/character-sheet-sections/experience-section"
import { GoldSection } from "@/components/character-sheet-sections/gold-section"
import { WeaponSection } from "@/components/character-sheet-sections/weapon-section"
import { ArmorSection } from "@/components/character-sheet-sections/armor-section"
import { InventorySection } from "@/components/character-sheet-sections/inventory-section"
import { InventoryWeaponSection } from "@/components/character-sheet-sections/inventory-weapon-section"
import ProfessionDescriptionSection from "@/components/character-sheet-sections/profession-description-section"
import dynamic from "next/dynamic"
import { createEmptyCard, type StandardCard } from "@/card/card-types";
import { ImageUploadCrop } from "@/components/ui/image-upload-crop"
import { StatSourcePopover } from "@/components/ui/stat-source-popover"
import {
  convertDisplayedArmorValueToManualModifier,
  convertDisplayedEvasionToManualModifier,
} from "@/lib/domain-card-derived-stats"
import { getRuleSetModule } from "@/lib/rulesets/registry"

const SrdProfessionDescription = dynamic(() => import("./character-sheet-sections/srd-profession-description"))

function DaggerheartReserve({ children }: { children: React.ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const hasEquipment = useSheetStore(({ sheetData: s }) => Boolean(
    s.inventoryWeapon1Name || s.inventoryWeapon1Damage || s.inventoryWeapon1Trait ||
    s.inventoryWeapon1Feature || s.inventoryWeapon1Primary || s.inventoryWeapon1Secondary ||
    s.inventoryWeapon2Name || s.inventoryWeapon2Damage || s.inventoryWeapon2Trait ||
    s.inventoryWeapon2Feature || s.inventoryWeapon2Primary || s.inventoryWeapon2Secondary
  ))
  return <Panel title="备用武器">
    {!hasEquipment && <button type="button" className="dh-reserve-toggle print:hidden"
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "收起备用武器" : "展开备用武器"}
    </button>}
    <div className={!expanded && !hasEquipment ? "hidden print:block" : undefined}>{children}</div>
  </Panel>
}

export default memo(function CharacterSheet() {
  const setFormData = useSheetStore(state => state.setSheetData)
  const updateArmorBox = useSheetStore(state => state.updateArmorBox)
  const updateProficiency = useSheetStore(state => state.updateProficiency)
  const selectArmor = useSheetStore(state => state.selectArmor)
  const autofillProfessionData = useSheetStore(state => state.handleProfessionChange)
  const armorBoxes = useSheetArmorBoxes()
  const proficiency = useSheetProficiency()
  const formData = useSheetFields(
    "ruleSetId", "cards", "characterImage", "evasion", "armorValue", "armorBaseScore",
    "professionRef", "subclassRef", "ancestry1Ref", "ancestry2Ref", "communityRef",
  )
  const cards = formData.cards ?? defaultSheetData.cards
  const mixedAncestryEnabled = useSheetStore(state => state.sheetData.mixedAncestryEnabled)
  const evasionBreakdown = useSheetEvasionBreakdown()
  const armorValueBreakdown = useSheetArmorBreakdown()
  const ruleSet = getRuleSetModule(formData.ruleSetId)

  // 添加一个安全的表达式计算函数
  const safeEvaluateExpression = (expression: string): number => {
    if (!expression || typeof expression !== 'string') {
      return 0;
    }

    // 移除空格
    const cleanExpression = expression.replace(/\s/g, '');

    // 只允许数字、+、-、*、/、()和小数点
    if (!/^[0-9+\-*/().]+$/.test(cleanExpression)) {
      // 如果包含非法字符，尝试解析为普通数字
      const parsed = parseInt(cleanExpression, 10);
      return isNaN(parsed) ? 0 : parsed;
    }

    try {
      // 使用 Function 构造函数来安全地计算表达式
      const result = new Function(`return ${cleanExpression}`)();

      // 确保结果是有效数字
      if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
        return Math.ceil(result); // 向上取整，确保是整数
      }

      return 0;
    } catch {
      // 如果计算失败，尝试解析为普通数字
      const parsed = parseInt(expression, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
  };

  // 使用全局卡牌Store
  const cardsLoading = useCardStore(state => state.loading)
  const cardsInitialized = useCardStore(state => state.initialized)
  const initializeCards = useCardStore(state => state.initializeSystem)
  const getCardById = useCardStore(state => state.getCardById)

  useEffect(() => {
    if (!cardsInitialized) initializeCards()
  }, [cardsInitialized, initializeCards])

  const [mixedAncestryNoticeOpen, setMixedAncestryNoticeOpen] = useState(false)
  const [hasShownMixedAncestryNotice, setHasShownMixedAncestryNotice] = useState(false)
  const [professionAnimationReplayKey, setProfessionAnimationReplayKey] = useState(0)

  const needsSyncRef = useRef(true)
  const selectionModalsRef = useRef<CharacterSheetSelectionModalsHandle>(null)


  // 同步特殊卡牌与角色选择 - 不直接修改状态，而是返回新的卡牌数组
  const getUpdatedSpecialCards = () => {
    console.log(`getUpdatedSpecialCards: Called. Profession ID: ${formData.professionRef?.id}`);
    const newCards = [...cards];

    while (newCards.length < 5) {
      newCards.push(createEmptyCard("unknown"));
    }

    // 同步职业卡（位置0）
    if (formData.professionRef?.id) {
      // 仅在ID不匹配时才更新
      if (newCards[0]?.id !== formData.professionRef.id) {
        const professionCard = getProfessionById(formData.professionRef.id);
        newCards[0] = professionCard;
      }
    } else {
      newCards[0] = createEmptyCard();
    }

    // 同步子职业卡（位置1）
    if (formData.subclassRef?.id) {
      // 仅在ID不匹配时才更新
      if (newCards[1]?.id !== formData.subclassRef.id) {
        const subclassCard = getSubclassById(formData.subclassRef.id);
        newCards[1] = subclassCard;
      }
    } else {
      newCards[1] = createEmptyCard();
    }

    // 同步种族卡1（位置2）
    if (formData.ancestry1Ref?.id) {
      // 仅在ID不匹配时才更新
      if (newCards[2]?.id !== formData.ancestry1Ref.id) {
        const ancestry1Card = getAncestryById(formData.ancestry1Ref.id);
        newCards[2] = ancestry1Card;
      }
    } else {
      newCards[2] = createEmptyCard();
    }

    // 同步种族卡2（位置3）
    if (formData.ancestry2Ref?.id) {
      // 仅在ID不匹配时才更新
      if (newCards[3]?.id !== formData.ancestry2Ref.id) {
        const ancestry2Card = getAncestryById(formData.ancestry2Ref.id);
        newCards[3] = ancestry2Card;
      }
    } else {
      newCards[3] = createEmptyCard();
    }

    // 同步社群卡（位置4）
    if (formData.communityRef?.id) {
      // 仅在ID不匹配时才更新
      if (newCards[4]?.id !== formData.communityRef.id) {
        const communityCard = getCommunityById(formData.communityRef.id);
        newCards[4] = communityCard;
      }
    } else {
      newCards[4] = createEmptyCard();
    }
    console.log(`getUpdatedSpecialCards: Returning newCards IDs: ${newCards.slice(0, 5).map(c => c.id)}`);
    return newCards;
  }

  // 同步特殊卡牌 - 仅在需要时更新状态
  const syncSpecialCardsWithCharacterChoices = () => {
    try {
      console.log(`syncSpecialCardsWithCharacterChoices: Called. Profession ID: ${formData.professionRef?.id}`);
      // 获取更新后的卡牌
      const updatedCards = getUpdatedSpecialCards()

      // 检查是否需要更新
      let needsUpdate = false

      // 只检查前5张特殊卡牌
      for (let i = 0; i < 5; i++) {
        if (
          !cards[i] ||
          !updatedCards[i] ||
          (updatedCards[i].name && cards[i].id !== updatedCards[i].id) ||
          cards[i].name !== updatedCards[i].name ||
          cards[i].type !== updatedCards[i].type
        ) {
          needsUpdate = true
          break
        }
      }

      // 只有在需要更新时才调用setFormData
      if (needsUpdate) {
        setFormData((prev) => ({
          ...prev,
          cards: updatedCards,
        }))
      } else {
        // console.log("No card updates needed") // Kept commented out as per previous logic
      }
    } catch (error) {
      console.error("Error syncing special cards:", error)
    }
  }

  // 根据ID获取职业名称
  const getProfessionById = (id: string): StandardCard => {
    if (cardsLoading) {
      return createEmptyCard();
    }
    const card = getCardById(id);
    return (card && card.type === CardType.Profession) ? card : createEmptyCard();
  }

  // 根据ID获取种族名称
  const getAncestryById = (id: string): StandardCard => {
    if (cardsLoading) {
      return createEmptyCard();
    }
    const card = getCardById(id);
    return (card && card.type === CardType.Ancestry) ? card : createEmptyCard();
  }

  // 根据ID获取社群名称
  const getCommunityById = (id: string): StandardCard => {
    if (cardsLoading) {
      return createEmptyCard();
    }
    const card = getCardById(id);
    return (card && card.type === CardType.Community) ? card : createEmptyCard();
  }

  // 根据ID获取子职业名称
  const getSubclassById = (id: string): StandardCard => {
    if (cardsLoading) {
      return createEmptyCard();
    }
    const card = getCardById(id);
    return (card && card.type === CardType.Subclass) ? card : createEmptyCard();
  }

  const evasionInput = useExpressionInput(formData.evasion ?? "", value => {
    setFormData(prev => ({
      evasion: value,
      evasionManualModifier: convertDisplayedEvasionToManualModifier(prev, value),
    }))
  })
  const armorInput = useExpressionInput(formData.armorValue ?? "", value => {
    setFormData(prev => ({
      armorValue: value,
      armorValueManualModifier: convertDisplayedArmorValueToManualModifier(prev, value),
    }))
  })

  const handleProfessionChange = (value: string) => {
    if (formData.ruleSetId === "daggerheart") {
      if ((value === "none" ? "" : value) === (formData.professionRef?.id || "")) return
      if (value === "none") {
        autofillProfessionData(undefined, undefined)
      } else {
        const card = !cardsLoading && getCardById(value)
        if (!card || card.type !== CardType.Profession) return
        const display = card.cardSelectDisplay
        const name = display?.item1 && display.item2 ? `${card.name}  -  ${display.item1}&${display.item2}` : card.name
        autofillProfessionData({ id: card.id, name }, card)
      }
      setProfessionAnimationReplayKey(current => current + 1)
      return
    }

    if (value === "none") {
      // console.log("Clearing profession selection"); // Removed this log
      setFormData((prev) => {
        const updatedFormData = {
          ...prev,
          profession: "",
          professionRef: { id: "", name: "" },
          subclass: "",
          subclassRef: { id: "", name: "" },
        };
        return updatedFormData;
      });

      // 清空职业时调用自动填写（会重置为默认值）
      autofillProfessionData(undefined, undefined);
    } else {
      if (cardsLoading) {
        console.warn('handleProfessionChange: Cards not loaded yet');
        return;
      }
      const professionCard = getCardById(value);
      if (professionCard && professionCard.type === CardType.Profession) {
        // 构建完整的职业名称，包含卡牌选择信息
        let fullName = professionCard.name;
        if (professionCard.cardSelectDisplay?.item1 && professionCard.cardSelectDisplay?.item2) {
          fullName = `${professionCard.name}  -  ${professionCard.cardSelectDisplay.item1}&${professionCard.cardSelectDisplay.item2}`;
        }

        const newRef = { id: professionCard.id, name: fullName };

        setFormData((prev) => {
          const updatedFormData = {
            ...prev,
            profession: professionCard.id,
            professionRef: newRef,
            subclass: "",
            subclassRef: { id: "", name: "" },
          };
          return updatedFormData;
        });

        // 选择职业时调用自动填写
        autofillProfessionData(newRef, professionCard);
        setProfessionAnimationReplayKey((current) => current + 1)
      } else {
        console.warn(`handleProfessionChange: Profession card not found for ID: ${value}`);
      }
    }
    needsSyncRef.current = true;
  }

  const handleAncestryChange = (field: string, value: string) => {
    console.log(`handleAncestryChange called for field: ${field}, ID: ${value}`);
    const refField = field === "ancestry1" ? "ancestry1Ref" : "ancestry2Ref";

    if (value === "none" || !value) {
      setFormData((prev) => {
        const updatedFormData = prev.mixedAncestryEnabled
          ? {
            ...prev,
            [field]: "",
            [refField]: { id: "", name: "" },
          }
          : {
            ...prev,
            ...clearAncestrySelection(),
          };
        return updatedFormData;
      })
    } else {
      if (cardsLoading) {
        console.warn('handleAncestryChange: Cards not loaded yet');
        return;
      }
      const ancestryCard = getCardById(value);
      if (ancestryCard && ancestryCard.type === CardType.Ancestry) {
        setFormData((prev) => {
          const updatedFormData = ruleSet.capabilities.ancestryExperience
            ? {
              ...prev,
              ancestry1: ancestryCard.id,
              ancestry1Ref: { id: ancestryCard.id, name: ancestryCard.name },
              ancestry2: "",
              ancestry2Ref: { id: "", name: "" },
              mixedAncestryEnabled: false,
              ancestryExperience: [""],
              ancestryExperienceValues: ["2"],
            }
            : prev.mixedAncestryEnabled
            ? {
              ...prev,
              [field]: ancestryCard.id,
              [refField]: { id: ancestryCard.id, name: ancestryCard.name },
            }
            : {
              ...prev,
              ...buildSingleAncestrySelection(ancestryCard, getStandardCardsByType(CardType.Ancestry)),
            };
          return updatedFormData;
        })
      } else {
        console.warn(`handleAncestryChange: Ancestry card not found for ID: ${value} in field: ${field}`);
      }
    }
    needsSyncRef.current = true
  }

  const handleMixedAncestryToggle = useCallback((enabled: boolean) => {
    if (enabled && !useSheetStore.getState().sheetData.mixedAncestryEnabled && !hasShownMixedAncestryNotice) {
      setMixedAncestryNoticeOpen(true)
      return
    }

    setFormData((prev) => {
      if (enabled) {
        return {
          ...prev,
          mixedAncestryEnabled: true,
        }
      }

      return {
        ...prev,
        mixedAncestryEnabled: false,
        ...normalizeSingleAncestrySelection(prev, getStandardCardsByType(CardType.Ancestry)),
      }
    })
    needsSyncRef.current = true
  }, [hasShownMixedAncestryNotice, setFormData])

  const confirmEnableMixedAncestry = () => {
    setHasShownMixedAncestryNotice(true)
    setMixedAncestryNoticeOpen(false)
    setFormData((prev) => ({
      ...prev,
      mixedAncestryEnabled: true,
    }))
    needsSyncRef.current = true
  }

  const handleCommunityChange = (value: string) => {
    console.log(`handleCommunityChange called with ID: ${value}`);
    if (value === "none" || !value) {
      setFormData((prev) => {
        const updatedFormData = {
          ...prev,
          community: "",
          communityRef: { id: "", name: "" },
        };
        return updatedFormData;
      })
    } else {
      if (cardsLoading) {
        console.warn('handleCommunityChange: Cards not loaded yet');
        return;
      }
      const communityCard = getCardById(value);
      if (communityCard && communityCard.type === CardType.Community) {
        setFormData((prev) => {
          const updatedFormData = {
            ...prev,
            community: communityCard.id,
            communityRef: { id: communityCard.id, name: communityCard.name },
          };
          return updatedFormData;
        })
      } else {
        console.warn(`handleCommunityChange: Community card not found for ID: ${value}`);
      }
    }
    needsSyncRef.current = true
  }

  const handleWeaponChange = (field: string, weaponId: string, weaponType: "primary" | "secondary") => {
    const weaponList = weaponType === "primary" ? [...primaryWeapons, ...hopeFearPrimaryWeapons] : [...secondaryWeapons, ...hopeFearSecondaryWeapons]
    const weapon = weaponList.find((w: Weapon) => w.名称 === weaponId)
    const selectionField =
      field === "primaryWeaponName"
        ? "primaryWeaponSelection"
        : field === "secondaryWeaponName"
          ? "secondaryWeaponSelection"
          : null

    const applyWeaponFields = (weaponDetails: { name: string; trait: string; damage: string; feature: string }, selectionMode: "preset" | "custom") => {
      const selection = selectionField
        ? { [selectionField]: { mode: selectionMode, id: weaponDetails.name, weaponType } }
        : {}

      if (field === "primaryWeaponName") {
        setFormData((prev) => ({
          ...prev,
          primaryWeaponName: weaponDetails.name,
          primaryWeaponTrait: weaponDetails.trait,
          primaryWeaponDamage: weaponDetails.damage,
          primaryWeaponFeature: weaponDetails.feature,
          ...selection,
        }))
      } else if (field === "secondaryWeaponName") {
        setFormData((prev) => ({
          ...prev,
          secondaryWeaponName: weaponDetails.name,
          secondaryWeaponTrait: weaponDetails.trait,
          secondaryWeaponDamage: weaponDetails.damage,
          secondaryWeaponFeature: weaponDetails.feature,
          ...selection,
        }))
      } else if (field.startsWith("inventoryWeapon")) {
        const inventoryFieldPrefix = field.replace("Name", "")
        setFormData((prev) => ({
          ...prev,
          [`${inventoryFieldPrefix}Selection`]: { mode: selectionMode, id: weaponDetails.name, weaponType },
          [`${inventoryFieldPrefix}Name`]: weaponDetails.name,
          [`${inventoryFieldPrefix}Trait`]: weaponDetails.trait,
          [`${inventoryFieldPrefix}Damage`]: weaponDetails.damage,
          [`${inventoryFieldPrefix}Feature`]: weaponDetails.feature,
        }))
      }
    }

    const clearWeaponFields = () => {
      const selection = selectionField
        ? { [selectionField]: { mode: "none" } }
        : {}

      if (field === "primaryWeaponName") {
        setFormData((prev) => ({
          ...prev,
          primaryWeaponName: "",
          primaryWeaponTrait: "",
          primaryWeaponDamage: "",
          primaryWeaponFeature: "",
          ...selection,
        }))
      } else if (field === "secondaryWeaponName") {
        setFormData((prev) => ({
          ...prev,
          secondaryWeaponName: "",
          secondaryWeaponTrait: "",
          secondaryWeaponDamage: "",
          secondaryWeaponFeature: "",
          ...selection,
        }))
      } else if (field.startsWith("inventoryWeapon")) {
        const prefix = field.replace("Name", "")
        setFormData((prev) => ({
          ...prev,
          [`${prefix}Selection`]: { mode: "none" },
          [`${prefix}Name`]: "",
          [`${prefix}Trait`]: "",
          [`${prefix}Damage`]: "",
          [`${prefix}Feature`]: "",
        }))
      }
    }

    if (weapon) {
      applyWeaponFields({
        name: weapon.名称,
        trait: `${weapon.伤害类型 || ""}/${weapon.负荷 || ""}/${weapon.范围 || ""}`,
        damage: `${weapon.属性 || ""}: ${weapon.伤害 || ""}`,
        feature: weapon.特性名称 ? `${weapon.特性名称}: ${weapon.描述}` : weapon.描述,
      }, "preset")
    } else if (weaponId === "none") {
      clearWeaponFields()
    } else if (weaponId) { // 处理自定义武器
      let weaponDetails;

      // 尝试解析JSON格式的自定义武器数据
      try {
        const customWeaponData = JSON.parse(weaponId);
        weaponDetails = {
          name: customWeaponData.名称 || weaponId,
          trait: `${customWeaponData.伤害类型 || ""}/${customWeaponData.负荷 || ""}/${customWeaponData.范围 || ""}`.replace(/\/+$/, '').replace(/^\/+/, ''),
          damage: customWeaponData.属性 && customWeaponData.伤害 ? `${customWeaponData.属性}: ${customWeaponData.伤害}` : (customWeaponData.伤害 || ""),
          feature: `${customWeaponData.特性名称 ? customWeaponData.特性名称 + ': ' : ''}${customWeaponData.描述 || ''}`.trim(),
        };
      } catch {
        // 如果不是JSON格式，按旧方式处理（只有名称）
        weaponDetails = {
          name: weaponId,
          trait: "",
          damage: "",
          feature: "",
        };
      }


      applyWeaponFields(weaponDetails, "custom")
    }
  }

  // 使用useEffect监听特殊字段的变化，并在需要时同步卡牌
  useEffect(() => {
    // 关键修复：如果卡牌数据仍在加载，则直接返回，不执行任何同步操作。
    // 这可以防止在卡牌数据加载完成之前尝试查找卡牌，从而避免了将卡牌替换为空白卡的问题。
    if (!cardsInitialized || cardsLoading) {
      return;
    }

    // 只有在首次渲染完成且卡牌加载完毕后，或者在角色选择（如职业）发生变化需要同步时，才执行同步。
    if (needsSyncRef.current) {
      syncSpecialCardsWithCharacterChoices()
      needsSyncRef.current = false
    }
  }, [
    cardsInitialized, cardsLoading, mixedAncestryEnabled,
    formData.professionRef, formData.subclassRef, formData.ancestry1Ref, formData.ancestry2Ref, formData.communityRef,
  ])

  // 模态框控制函数
  const openWeaponModal = useCallback((fieldName: string, slotType: "primary" | "secondary" | "inventory") => {
    selectionModalsRef.current?.openWeapon(fieldName, slotType)
  }, [])

  const openArmorModal = useCallback(() => {
    selectionModalsRef.current?.openArmor()
  }, [])

  const openProfessionModal = useCallback(() => {
    selectionModalsRef.current?.openGeneric({ type: "profession" })
  }, [])
  const openAncestryModalForCurrentMode = useCallback((field: string) => {
    const { mixedAncestryEnabled } = useSheetStore.getState().sheetData
    const levelFilter = mixedAncestryEnabled ? (field === "ancestry1" ? 1 : 2) : undefined
    selectionModalsRef.current?.openGeneric({ type: "ancestry", field, levelFilter })
  }, [])
  const openCommunityModal = useCallback(() => {
    selectionModalsRef.current?.openGeneric({ type: "community" })
  }, [])
  const openSubclassModal = useCallback(() => {
    selectionModalsRef.current?.openGeneric({ type: "subclass" })
  }, [])

  const handleSubclassChange = (value: string) => {
    if (formData.ruleSetId === "daggerheart") {
      const id = value === "none" ? "" : value
      if (id === (formData.subclassRef?.id ?? "")) return
      const card = id ? getCardById(id) : createEmptyCard()
      if (!card || (id && card.type !== CardType.Subclass)) return
      setFormData(prev => {
        const cards = [...prev.cards]
        cards[1] = card
        return { cards, subclass: id, subclassRef: { id, name: card.name } }
      })
      return
    }
    if (value === "none" || !value) {
      setFormData((prev) => {
        const updatedFormData = {
          ...prev,
          subclass: "",
          subclassRef: { id: "", name: "" },
        };
        return updatedFormData;
      })
    } else {
      if (cardsLoading) {
        console.warn('handleSubclassChange: Cards not loaded yet');
        return;
      }
      const subclassCard = getCardById(value);
      if (subclassCard && (subclassCard.type === CardType.Subclass || subclassCard.type === CardType.Profession)) {
        setFormData((prev) => {
          const updatedFormData = {
            ...prev,
            subclass: subclassCard.id,
            subclassRef: { id: subclassCard.id, name: subclassCard.name },
          };
          return updatedFormData;
        })
      } else {
        console.warn(`handleSubclassChange: Subclass card not found for ID: ${value}`);
      }
    }
    needsSyncRef.current = true;
  }


  const daggerheart = ruleSet.id === "daggerheart"
  const defenses = (
    <div className="dh-defenses flex gap-4">
      {!daggerheart && (
        <div className="flex flex-col items-center">
          <ImageUploadCrop
            currentImage={formData.characterImage}
            onImageChange={(imageBase64) =>
              setFormData({ characterImage: imageBase64 })
            }
            width="6rem"
            height="6rem"
            placeholder={{ title: "角色图像", subtitle: "点击上传" }}
            inputId="character-image-upload"
          />
        </div>

      )}
      {/* Evasion Box */}
      <div className="flex flex-col items-center justify-start">
        <div className="w-24 h-24 flex flex-col rounded-lg overflow-hidden border border-gray-800">
          <div className="bg-gray-800 text-white text-center py-1">
            <div className="flex items-center justify-center gap-1">
              <div className="text-ms font-bold">闪避值</div>
              <StatSourcePopover
                title="闪避值"
                value={evasionBreakdown.display}
                sources={evasionBreakdown.sources}
                onReset={() => setFormData({ evasionManualModifier: "" })}
              />
            </div>
          </div>
          <div className="flex-1 bg-white flex flex-col items-center justify-end pb-2 px-1">
            <input
              type="text"
              name="evasion"
              {...evasionInput}
              placeholder={cards[0]?.professionSpecial?.["起始闪避"]?.toString() || ""}
              className="w-16 text-center bg-transparent border-b border-gray-400 focus:outline-none text-xl font-bold text-gray-800 placeholder-gray-400 print-empty-hide pb-1"
            />
            {cards[0]?.professionSpecial?.["起始闪避"] !== undefined ? (
              <div className="text-[8px] text-gray-600">
                职业初始：{cards[0].professionSpecial["起始闪避"]}
              </div>
            ) : (
              <div className="text-[8px] text-transparent">占位</div>
            )}
          </div>
        </div>
      </div>

      {/* Armor Box and Grid */}
      <div className="flex flex-col">
        <div className="flex gap-2">
          <div className="w-24 h-24 flex flex-col rounded-lg overflow-hidden border border-gray-800">
            <div className="bg-gray-800 text-white text-center py-1">
              <div className="flex items-center justify-center gap-1">
                <div className="text-ms font-bold">护甲值</div>
                <StatSourcePopover
                  title="护甲值"
                  value={armorValueBreakdown.display}
                  sources={armorValueBreakdown.sources}
                onReset={() => setFormData({ armorValueManualModifier: "" })}
                />
              </div>
            </div>
            <div className="flex-1 bg-white flex flex-col items-center justify-end pb-2 px-1">
              <input
                type="text"
                name="armorValue"
                {...armorInput}
                placeholder={formData.armorBaseScore || ""}
                className="w-16 text-center bg-transparent border-b border-gray-400 focus:outline-none text-xl font-bold text-gray-800 placeholder-gray-400 print-empty-hide pb-1"
              />
              <div className="text-[8px] text-transparent">占位</div>
            </div>
          </div>
          <div className="flex flex-col">
            <div className="flex items-center">
              <span className="test-center text-[10px] mr-1">护甲槽</span>
            </div>
            {/* Armor Boxes - 3 per row, 4 rows */}
            <div className="grid grid-cols-3 gap-1">
              {(() => {
                const calculatedArmorValue = safeEvaluateExpression(formData.armorValue || "0");
                return Array(12)
                  .fill(0)
                  .map((_, i) => (
                    <div
                      key={`armor-box-${i}`}
                      role="checkbox" aria-label={`护甲第 ${i + 1} 格`}
                      aria-checked={!!armorBoxes?.[i] && i < calculatedArmorValue}
                      tabIndex={i < calculatedArmorValue ? 0 : -1}
                      aria-disabled={i >= calculatedArmorValue}
                      onKeyDown={event => {
                        if (event.key === " " && i < calculatedArmorValue) {
                          event.preventDefault()
                          updateArmorBox(i)
                        }
                      }}
                      className={`w-4 h-4 border ${i < calculatedArmorValue
                        ? "border-gray-800 cursor-pointer"
                        : "border-gray-400 border-dashed"
                        } ${armorBoxes?.[i] && i < calculatedArmorValue ? "bg-gray-800" : "bg-white"}`}
                      onClick={() => i < calculatedArmorValue && updateArmorBox(i)}
                    ></div>
                  ));
              })()}
            </div>
          </div>
        </div>
      </div>
    </div>
  )

  const proficiencyTrack = (
    <div className="flex items-center gap-0.5 mb-1">
      <span className="text-[10px]">熟练值</span>
      {Array(6)
        .fill(0)
        .map((_, i) => (
          <button type="button" role="checkbox" aria-label={`熟练第 ${i + 1} 格`}
            aria-checked={!!(Array.isArray(proficiency) && proficiency[i])}
            key={`prof-${i}`}
            className={`w-3 h-3 rounded-full border-2 border-gray-800 cursor-pointer ${Array.isArray(proficiency) && proficiency[i] ? "bg-gray-800" : "bg-white"
              }`}
            onClick={() => updateProficiency(i)}
          />
        ))}
    </div>
  )

  return (
    <>
      {/* 固定位置的按钮 - 移除建卡指引按钮，因为已经移到父组件 */}
      <div></div>

      <div className="w-full max-w-[210mm] mx-auto">
        <div
          className="a4-page p-2 bg-white text-gray-800 shadow-lg print:shadow-none rounded-md"
          data-dh-page={daggerheart ? "front" : undefined}
          style={daggerheart ? sheetStyle(cards[0]) : { width: "210mm" }}
        >
          {/* Header Section */}
          {daggerheart && <DaggerheartTypeface />}
          <HeaderSection
            onOpenProfessionModal={openProfessionModal}
            onOpenAncestryModal={openAncestryModalForCurrentMode}
            onOpenCommunityModal={openCommunityModal}
            onOpenSubclassModal={openSubclassModal}
            onToggleMixedAncestry={handleMixedAncestryToggle}
            professionAnimationReplayKey={professionAnimationReplayKey}
          />

          {daggerheart ? <>
            <div className="dh-summary">{defenses}<AttributesSection /></div>
            <div className="dh-columns">
              <div>
                <Panel title="生命值与压力"><HitPointsSection /></Panel>
                <Panel title="希望点"><HopeSection /></Panel>
                <Panel title="经历"><ExperienceSection /></Panel>
                <Panel title="金币"><GoldSection /></Panel>
                <Panel title="职业特性">{cards[0]?.name && <SrdProfessionDescription card={cards[0]} />}</Panel>
              </div>
              <div>
                <Panel title="装备武器">
                  {proficiencyTrack}
                  <WeaponSection isPrimary fieldPrefix="primaryWeapon" onOpenWeaponModal={openWeaponModal} />
                  <WeaponSection isPrimary={false} fieldPrefix="secondaryWeapon" onOpenWeaponModal={openWeaponModal} />
                </Panel>
                <Panel title="装备护甲"><ArmorSection onOpenArmorModal={openArmorModal} /></Panel>
                <Panel title="背包"><InventorySection /></Panel>
                <DaggerheartReserve>
                  <InventoryWeaponSection index={1} onOpenWeaponModal={openWeaponModal} />
                  <InventoryWeaponSection index={2} onOpenWeaponModal={openWeaponModal} />
                </DaggerheartReserve>
              </div>
            </div>
            <footer className="dh-footer">Daggerheart © Darrington Press 2025</footer>
          </> : (
          <div className="mt-1 grid grid-cols-2 items-stretch gap-2 p-1">
              {/* Left column */}
              <div className="flex h-full flex-col gap-1">
                {defenses}
                {/* Attributes Section */}
                <AttributesSection />

                {/* Hit Points & Stress */}
                <HitPointsSection />

                {/* Hope */}
                <HopeSection />

                {/* Experience */}
                <ExperienceSection />

                {/* Standard rules keep the profession description in the left column. */}
                {ruleSet.layout.professionFeaturePlacement === "left" && (
                  <div className="mt-auto">
                    <h3 className="text-xs font-bold text-center">职业特性</h3>
                    <ProfessionDescriptionSection description={cards[0]?.description} />
                  </div>
                )}
              </div>

              {/* Right column */}
              <div className="flex h-full flex-col gap-1.5">
                {/* Active Weapons */}
                <div className="py-0">
                  <h3 className="text-xs font-bold text-center print:mb-1">装备</h3>

                  {proficiencyTrack}
                  <WeaponSection
                    isPrimary={true}
                    fieldPrefix="primaryWeapon"
                    onOpenWeaponModal={openWeaponModal}
                  />

                  {ruleSet.capabilities.secondaryWeapon && <WeaponSection
                    isPrimary={false}
                    fieldPrefix="secondaryWeapon"
                    onOpenWeaponModal={openWeaponModal}
                  />}
                </div>

                {/* Active Armor */}
                <ArmorSection onOpenArmorModal={openArmorModal} />

                {/* Inventory */}
                <InventorySection />

                {/* Inventory Weapons */}
                {ruleSet.capabilities.inventoryWeapons && <h3 className="text-xs font-bold text-center">备用武器</h3>}
                {ruleSet.capabilities.inventoryWeapons && <InventoryWeaponSection
                  index={1}
                  onOpenWeaponModal={openWeaponModal}
                />}

                {ruleSet.capabilities.inventoryWeapons && <InventoryWeaponSection
                  index={2}
                  onOpenWeaponModal={openWeaponModal}
                />}

                {/* Gold sits directly below inventory in the tttri layout. */}
                <div className={ruleSet.layout.professionFeaturePlacement === "right" ? undefined : "mt-auto"}>
                  <GoldSection />
                </div>

                {/* tttri moves the profession description below gold. */}
                {ruleSet.layout.professionFeaturePlacement === "right" && (
                  <div>
                    <h3 className="text-xs font-bold text-center">职业特性</h3>
                    <ProfessionDescriptionSection
                      description={cards[0]?.description}
                      subclassDescription={cards[1]?.description}
                      heightClassName="h-[230px]"
                      printHeightClassName="print:h-[230px]"
                    />
                  </div>
                )}
              </div>
          </div>
          )}
        </div>
      </div>

      <CharacterSheetSelectionModals
        ref={selectionModalsRef}
        ruleSetId={ruleSet.id}
        onWeaponSelect={handleWeaponChange}
        onArmorSelect={selectArmor}
        onGenericSelect={(request, cardId, field) => {
            console.log(`GenericModal onSelect: Type: ${request.type}, ID: ${cardId}, Field: ${field}`);
            if (request.type === "profession") {
              handleProfessionChange(cardId)
            } else if (request.type === "ancestry" && field) {
              handleAncestryChange(field, cardId)
            } else if (request.type === "community") {
              handleCommunityChange(cardId)
            } else if (request.type === "subclass") {
              handleSubclassChange(cardId)
            }
        }}
      />

      <Dialog open={mixedAncestryNoticeOpen} onOpenChange={setMixedAncestryNoticeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>开启混血规则</DialogTitle>
            <DialogDescription>
              请向GM确认开启了混血规则。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMixedAncestryNoticeOpen(false)}>
              取消
            </Button>
            <Button onClick={confirmEnableMixedAncestry}>
              确认开启
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
})
