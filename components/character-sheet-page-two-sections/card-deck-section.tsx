"use client"

import { getDomainCardLabel } from "@/card/display/domain-label"
import { getBasePath } from "@/lib/utils"
import type React from "react"
import { useState, useRef, memo, useCallback } from "react"
import { createPortal } from "react-dom"
import { CirclePlus, RotateCcw, RotateCw, Vault } from "lucide-react"
import { getCardTypeName, convertToStandardCard } from "@/card"
import {
  CardSource,
  createEmptyCard,
  type ExtendedStandardCard,
  StandardCard,
  isEmptyCard,
  type RhodesIslandCounter,
  type RhodesIslandCounterColor,
} from "@/card/card-types"
import { getCardDisplay } from "@/lib/card-display"
import { isVariantCard, getVariantRealType } from "@/card/card-types"
import dynamic from "next/dynamic"
import { sheetResourceId } from "@/card/utils/hope-fear-identity"
import { canUpdateHeldCard, holdCard, restoreHeldCard, updateHeldCard } from "@/lib/held-card"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import { useSheetStore } from "@/lib/sheet-store"
import { confirm } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CardSelectionModal } from "@/components/modals/card-selection-modal"
import { CardHoverPreview } from "@/components/ui/card-hover-preview"
import { useTextModeStore } from "@/lib/text-mode-store"
import { showFadeNotification } from "@/components/ui/fade-notification"
import type { SheetData } from "@/lib/sheet-data"
import type { CSSProperties, MouseEvent } from "react"
import { usePinnedCardsStore } from "@/lib/pinned-cards-store"
import { useCardActions } from "@/lib/sheet-store"
import { useIsMobile } from "@/hooks/use-mobile"
import { getDisplayedCharacterCards } from "@/lib/ancestry-utils"
import { formatRhodesSubclassDomainRecommendation } from "@/lib/rulesets/rhodes-island/card-display"
import { getRuleSetModule } from "@/lib/rulesets/registry"
import {
  addRhodesIslandCounter,
  canAddRhodesIslandCounter,
  changeRhodesIslandCounter,
  toggleRhodesIslandCardFace,
} from "@/lib/rulesets/rhodes-island/card-play-state"
import { isRhodesDamageCard } from "@/lib/rulesets/rhodes-island/damage-cards"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"

const CustomCardCreatorModal = dynamic(
  () => import("@/components/modals/custom-card-creator-modal").then(mod => mod.CustomCardCreatorModal),
  { ssr: false },
)

interface CardDeckSectionProps {
  formData: SheetData
  onCardChange: (index: number, card: StandardCard) => void
  onInventoryCardChange: (index: number, card: StandardCard) => void
}

// Utility function for border color
const getBorderColor = (isSpecial = false): string => {
  if (isSpecial) return "border-yellow-400"
  return "border-gray-300"
}

// Utility function for special slot label
const getSpecialSlotLabel = (index: number, subclassLabel: string, card?: StandardCard): string => {
  if (isRhodesDamageCard(card)) return "损伤"

  switch (index) {
    case 0:
      return "职业";
    case 1:
      return subclassLabel;
    case 2:
      return "种族";
    case 3:
      return "种族二";
    case 4:
      return "社群";
    default:
      return "普通";
  }
};

interface CardProps {
  card: StandardCard;
  index: number;
  isSelected: boolean;
  isSpecial: boolean;
  daggerheart: boolean;
  onCardClick: (index: number) => void;
  onCardRightClick?: (index: number, e: MouseEvent<HTMLDivElement>) => void;
  onCounterChange?: (index: number, counterId: string, delta: 1 | -1) => void;
  onHover: (index: number | null) => void;
  getPreviewPosition: (index: number) => CSSProperties;
  hoveredCard: number | null;
  onPinCard: (card: StandardCard) => void;
  onCardDelete: (index: number) => void;
  isTextMode: boolean;
  isMobile: boolean;
  isSuppressed?: boolean;
  useRulesetCardLayout?: boolean;
  enableRhodesIslandPlayState?: boolean;
  subclassLabel: string;
}

const COUNTER_COLOR_CLASSES: Record<RhodesIslandCounterColor, string> = {
  red: "border-red-700 bg-red-600",
  amber: "border-amber-700 bg-amber-500",
  emerald: "border-emerald-700 bg-emerald-600",
  sky: "border-sky-700 bg-sky-500",
  violet: "border-violet-700 bg-violet-600",
  pink: "border-pink-700 bg-pink-500",
  orange: "border-orange-700 bg-orange-500",
  slate: "border-slate-700 bg-slate-600",
}

const COUNTER_COLOR_LABELS: Record<RhodesIslandCounterColor, string> = {
  red: "红色",
  amber: "琥珀色",
  emerald: "翠绿色",
  sky: "天蓝色",
  violet: "紫色",
  pink: "粉色",
  orange: "橙色",
  slate: "灰色",
}

function RhodesIslandCounterToken({
  counter,
  onChange,
}: {
  counter: RhodesIslandCounter
  onChange: (delta: 1 | -1) => void
}) {
  const label = `${COUNTER_COLOR_LABELS[counter.color]}指示物，当前数值 ${counter.value}`

  return (
    <button
      type="button"
      aria-label={`${label}；左键增加，右键减少`}
      title={`${label}（左键 +1，右键 -1）`}
      className={`flex h-6 min-w-6 items-center justify-center rounded-full border-2 px-1 text-[11px] font-bold leading-none text-white shadow-sm transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1 ${COUNTER_COLOR_CLASSES[counter.color]}`}
      onClick={(event) => {
        event.stopPropagation()
        onChange(1)
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onChange(-1)
      }}
    >
      {counter.value}
    </button>
  )
}

function Card({
  card,
  index,
  isSelected,
  isSpecial,
  daggerheart,
  onCardClick,
  onCardRightClick,
  onCounterChange,
  onHover,
  getPreviewPosition,
  hoveredCard,
  onPinCard,
  onCardDelete,
  isTextMode,
  isMobile,
  isSuppressed = false,
  useRulesetCardLayout = false,
  enableRhodesIslandPlayState = false,
  subclassLabel,
}: CardProps) {
  // Optimize: avoid unnecessary conversion if already StandardCard
  const standardCard = card && typeof card === 'object' && 'type' in card && 'name' in card 
    ? card as StandardCard 
    : convertToStandardCard(card);
  const ribbon = daggerheart && card?.name ? getDomainCardLabel(standardCard) : undefined
  const usesRhodesSubclassLayout = useRulesetCardLayout && standardCard?.type === "subclass"

  const metadata = daggerheart && card?.name && standardCard && !isSpecial
    && (standardCard.type === "variant" || standardCard.type === "domain")
    ? getCardDisplay(standardCard) : undefined
  const compactLabels = metadata && [
    ...metadata.tags,
    !ribbon && metadata.level !== undefined && "Lv." + metadata.level,
    metadata.recallCost !== undefined && "RC." + metadata.recallCost,
  ].filter(Boolean)

  // Enhanced card type name display for variants
  const displayTypeName = (() => {
    if (metadata) return metadata.typeLabel
    if (standardCard && isVariantCard(standardCard)) {
      const realType = getVariantRealType(standardCard);
      if (realType) {
        return getCardTypeName(realType);
      }
    }

    if (standardCard) {
      const typeName = getCardTypeName(standardCard.type);
      // 如果是领域卡且有等级信息，添加等级显示
      if (standardCard.type.includes("domain") && standardCard.level) {
        return `${typeName} Lv.${standardCard.level}`;
      }
      return typeName;
    }

    return "";
  })();

  return (
    <div
      data-dh-ribbon={ribbon ? "" : undefined}
      data-ri-card-slot={useRulesetCardLayout ? "" : undefined}
      className={`relative cursor-pointer transition-colors rounded-md p-1 h-16 group ${isSelected ? "border-3" : "border"
      } ${getBorderColor(isSpecial)} ${isSuppressed ? "border-dashed opacity-60" : ""}`}
      onClick={() => onCardClick(index)}
      onContextMenu={onCardRightClick ? (e) => onCardRightClick(index, e) : undefined}
      onMouseEnter={() => {
        if (card?.name) {
          onHover(index);
        }
      }}
      onMouseLeave={() => {
        onHover(null);
      }}
    >
      {ribbon && (
        <span className="dh-ribbon" aria-label={`${ribbon.name} 等级 ${ribbon.level ?? "—"}`}
          style={{ backgroundColor: ribbon.color, color: ribbon.id === "bone" || ribbon.id === "splendor" ? "#292929" : "white" }}>
          {ribbon.asset && <img src={getBasePath() + ribbon.asset} alt="" />}
          <b>{ribbon.level ?? "—"}</b>
        </span>
      )}
      {/* 卡牌标题 */}
      {card?.name && (
        <div className="group flex items-center justify-between !text-sm font-medium">
          <span
            className={`truncate ${!isMobile ? 'cursor-pointer hover:text-blue-600 transition-colors' : ''}`}
            onClick={(e) => {
              if (!isMobile) {
                e.stopPropagation();
                if (standardCard) {
                  onPinCard(standardCard);
                }
              }
            }}
            title={!isMobile ? "点击钉住卡牌" : undefined}
          >
            {standardCard?.name || card.name}
          </span>
          <div className="flex-1"></div>
          {!isSpecial && (
            <button
              className="ml-2 text-gray-400 hover:text-red-500 transition-[color,opacity] duration-200 !text-sm opacity-0 group-hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onCardDelete(index);
              }}
              title="删除卡牌"
            >
              ×
            </button>
          )}
        </div>
      )}

      {/* 分隔线 */}
      {(!daggerheart || card?.name) && <div className="h-px bg-gray-300 w-full my-0.5"></div>}

      {/* 卡牌底部信息 */}
      {compactLabels ? (
        <div className="flex flex-wrap gap-x-2 text-xs text-gray-600 [overflow-wrap:anywhere]">
          {compactLabels.map((value, i) => <span key={i}>{value}</span>)}
        </div>
      ) : card?.name && (
        <div className={usesRhodesSubclassLayout
          ? "flex items-center gap-x-4 !text-xs text-gray-500"
          : "flex items-center justify-between !text-xs text-gray-500"}>
          <span className={usesRhodesSubclassLayout ? "shrink-0 truncate" : "max-w-[33%] truncate"}>
            {ribbon?.name || standardCard?.cardSelectDisplay?.item1 || ""}
          </span>
          <span className={usesRhodesSubclassLayout ? "shrink-0 truncate" : "max-w-[33%] truncate"}>
            {standardCard?.cardSelectDisplay?.item2 || ""}
          </span>
          <span className={usesRhodesSubclassLayout ? "min-w-0 truncate" : "max-w-[33%] truncate"}>
            {formatRhodesSubclassDomainRecommendation(standardCard)}
          </span>
        </div>
      )}

      {isSuppressed && !card?.name && (
        <div className="flex h-full items-center justify-center text-[10px] text-gray-400">
          混血关闭时隐藏
        </div>
      )}

      {/* 特殊卡位标签 */}
      {isSpecial && (
        <div className="absolute -top-4 left-0 right-0 text-center">
          <span className="text-[10px] font-medium bg-yellow-100 px-1 py-0 rounded-t-sm border border-yellow-300 border-b-0">
            {daggerheart && index === 2 ? "种族一" : getSpecialSlotLabel(index, subclassLabel, standardCard)}
          </span>
        </div>
      )}

      {/* 卡牌类型标签 */}
      {!ribbon && !isSpecial && card?.name && standardCard?.type && (
        <div className={metadata && displayTypeName.length > 8 ? "text-center [overflow-wrap:anywhere]" : "absolute -top-4 left-0 right-0 text-center"}>
          <span
            className={`text-[10px] font-medium px-1 py-0 rounded-t-sm border border-b-0 ${isVariantCard(standardCard)
              ? "bg-green-100 border-green-300"
              : standardCard.type.includes("ancestry")
                ? "bg-gray-100 border-gray-300"
                : standardCard.type.includes("community")
                  ? "bg-teal-100 border-teal-300"
                  : standardCard.type.includes("profession")
                    ? "bg-blue-100 border-blue-300"
                    : standardCard.type.includes("subclass")
                      ? "bg-purple-100 border-purple-300"
                      : standardCard.type.includes("domain")
                        ? "bg-red-100 border-red-300"
                        : "bg-gray-100 border-gray-300"
              }`}
          >
            {displayTypeName}
          </span>
        </div>
      )}

      {enableRhodesIslandPlayState && standardCard?.rhodesIslandState?.flipped && card?.name && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden rounded-[5px] bg-slate-950/85 text-slate-100"
          aria-hidden="true"
        >
          <div className="absolute h-16 w-16 rotate-45 border border-cyan-300/25" />
          <div className="absolute h-9 w-9 rotate-45 border border-cyan-200/35" />
          <span className="relative text-[10px] font-semibold tracking-[0.24em] text-cyan-100/90">已翻面</span>
        </div>
      )}

      {enableRhodesIslandPlayState && !!standardCard?.rhodesIslandState?.counters?.length && (
        <div className="absolute bottom-0.5 left-1 right-1 z-20 flex flex-wrap items-end gap-0.5" aria-label="卡牌指示物">
          {standardCard.rhodesIslandState.counters.map((counter) => (
            <RhodesIslandCounterToken
              key={counter.id}
              counter={counter}
              onChange={(delta) => onCounterChange?.(index, counter.id, delta)}
            />
          ))}
        </div>
      )}

      {/* Hover preview */}
      {hoveredCard === index && card?.name && typeof document !== "undefined" && createPortal(
        <div className="pointer-events-none" style={getPreviewPosition(index)}>
          <CardHoverPreview card={standardCard} isTextMode={isTextMode} />
        </div>,
        document.body,
      )}
    </div>
  )
}

const MemoizedCard = memo(Card)

export function CardDeckSection({
  formData,
  onCardChange,
  onInventoryCardChange,
}: CardDeckSectionProps) {
  const ruleSet = getRuleSetModule(formData.ruleSetId)
  // 钉住卡牌功能
  const { pinCard } = usePinnedCardsStore();
  // 卡牌操作方法
  const { deleteCard, moveCard } = useCardActions();
  // 文字模式状态
  const { isTextMode } = useTextModeStore();
  // 移动端检测
  const isMobile = useIsMobile();
  // 卡组视图状态
  const [activeDeck, setActiveDeck] = useState<'focused' | 'inventory'>('focused');

  const daggerheart = ruleSet.id === "daggerheart"
  const [expanded, setExpanded] = useState(false)
  const [hoveredCard, setHoveredCard] = useState<number | null>(null)

  // 优化的hover处理函数，确保立即响应
  const handleCardHover = useCallback((cardIndex: number | null) => {
    setHoveredCard(cardIndex);
  }, []);

  // 移除：selectedCards 状态和聚焦逻辑
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const [cardSelectionModalOpen, setCardSelectionModalOpen] = useState(false)
  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null)
  const [privateCard, setPrivateCard] = useState<{ index: number; deck: "cards" | "inventory_cards"; expected?: StandardCard; editing: boolean }>()
  const editTarget = (index: number, editing: boolean) => {
    const deck = activeDeck === "focused" ? "cards" : "inventory_cards"
    return { index, deck, expected: useSheetStore.getState().sheetData[deck]?.[index], editing } as const
  }
  const savePrivateCard = (target: NonNullable<typeof privateCard>, card: StandardCard) => {
    const store = useSheetStore.getState()
    if (store.sheetData[target.deck]?.[target.index] !== target.expected) {
      showFadeNotification({ message: "卡位已变动，未覆盖其他卡牌。", type: "error" })
      return
    }
    store.updateCard(target.index, card.instanceId ? card : holdCard(card), target.deck === "inventory_cards")
  }

  const getActualDeckCards = (deckType: 'focused' | 'inventory'): StandardCard[] => {
    return deckType === 'focused'
      ? (formData?.cards || [])
      : (formData?.inventory_cards || [])
  }

  // 获取当前卡组数据的辅助函数
  const getCurrentDeckCards = (deckType: 'focused' | 'inventory'): StandardCard[] => {
    const sourceCards = deckType === 'focused'
      ? getDisplayedCharacterCards(formData)
      : getActualDeckCards(deckType);
    
    // 确保数组长度为20，不足的用空卡填充
    const result = Array(20).fill(0).map((_, index) => 
      sourceCards[index] || createEmptyCard()
    );
    
    return result;
  };

  // 确保 formData 和当前卡组存在
  const cards: StandardCard[] = getCurrentDeckCards(activeDeck);

  // 移除：所有与 selectedCards 和 focused_card_ids 相关的逻辑

  // 移除：Alt键监听逻辑，已不需要

  // 配置卡组的前五个位置，以及规则自动加入的损伤卡，都是只读特殊卡位。
  const isSpecialSlot = (index: number, card?: StandardCard): boolean => {
    return activeDeck === 'focused' && (index < 5 || isRhodesDamageCard(card));
  }

  const firstEmpty = daggerheart ? cards.findIndex((card, i) => !isSpecialSlot(i, card) && isEmptyCard(card)) : -1

  // 处理卡牌右键点击事件 - 使用 store 方法
  const handleCardRightClick = (index: number, e: React.MouseEvent) => {
    e.preventDefault(); // 阻止默认右键菜单

    handleMoveCard(index)
  }

  const handleMoveCard = (index: number) => {
    const isFromFocused = activeDeck === 'focused';
    const fromInventory = activeDeck === 'inventory';
    const toInventory = !fromInventory;
    
    const success = moveCard(index, fromInventory, toInventory);
    
    if (success) {
      showFadeNotification({
        message: `卡牌已移动到${isFromFocused ? '宝库' : '配置'}卡组`,
        type: "success"
      });
    } else {
      // 移动失败，可能是特殊卡位保护或目标卡组已满
      if (isFromFocused && index < 5) {
        showFadeNotification({
          message: "特殊卡位不能移动到宝库卡组",
          type: "error"
        });
      } else {
        showFadeNotification({
          message: `移动失败，目标卡组可能已满或卡牌为空`,
          type: "error"
        });
      }
    }
  }

  const updateRhodesIslandCard = (
    displayedIndex: number,
    updater: (card: StandardCard) => StandardCard,
  ) => {
    const displayedCard = cards[displayedIndex]
    if (isEmptyCard(displayedCard)) return

    const actualCards = getActualDeckCards(activeDeck)
    const actualIndex = actualCards.findIndex((candidate) => candidate?.id === displayedCard.id)
    if (actualIndex < 0) return

    const updatedCard = updater(actualCards[actualIndex])
    if (activeDeck === "focused") {
      onCardChange(actualIndex, updatedCard)
    } else {
      onInventoryCardChange(actualIndex, updatedCard)
    }
  }

  // 处理卡牌点击事件
  const handleCardClick = (index: number) => {
    // 特殊卡位不允许修改
    if (isSpecialSlot(index, cards[index])) return

    // 对于普通卡牌，打开卡牌选择模态框
    setSelectedCardIndex(index)
    setCardSelectionModalOpen(true)
  }

  // 处理卡牌选择
  const handleCardSelect = (card: StandardCard) => {
    if (selectedCardIndex !== null) {
      if (activeDeck === 'focused') {
        onCardChange(selectedCardIndex, card);
      } else {
        onInventoryCardChange(selectedCardIndex, card);
      }
      setCardSelectionModalOpen(false);
      setSelectedCardIndex(null);
    }
  }

  // 处理卡牌删除 - 使用 store 方法
  const handleCardDelete = (index: number) => {
    // 特殊卡位不允许删除
    if (isSpecialSlot(index, cards[index])) return

    deleteCard(index, activeDeck === 'inventory');
  }

  // 计算悬浮窗位置 - 智能定位
  const getPreviewPosition = (index: number): React.CSSProperties => {
    if (!cardRefs.current[index]) return {}

    const card = cardRefs.current[index]
    if (!card) return {}

    const rect = card.getBoundingClientRect()
    const isDomainImagePreview = cards[index]?.type === "domain"
    const previewWidth = isDomainImagePreview ? 240 : 520
    const previewHeight = isDomainImagePreview ? 336 : 450
    const gap = 10 // 间距

    // 计算各个方向的可用空间
    const spaceLeft = rect.left
    const spaceRight = window.innerWidth - rect.right
    const spaceTop = rect.top
    const spaceBottom = window.innerHeight - rect.bottom

    // 优先选择左右侧面，然后是上下
    let position: React.CSSProperties = {
      position: "fixed",
      zIndex: 9999, // 确保最高优先级
      maxHeight: "80vh",
      overflowY: "auto",
    }

    // 辅助函数：计算水平定位时的垂直位置，确保不超出屏幕
    const getVerticalPositionForHorizontal = (): number => {
      // 理想情况：垂直居中对齐触发元素
      let idealTop = rect.top - (previewHeight - rect.height) / 2

      // 检查底部是否会超出
      if (idealTop + previewHeight > window.innerHeight - gap) {
        // 底部会超出，调整为贴近底部
        idealTop = window.innerHeight - previewHeight - gap
      }

      // 确保顶部也不会超出
      idealTop = Math.max(gap, idealTop)

      return idealTop
    }

    // 1. 优先尝试右侧
    if (spaceRight >= previewWidth + gap) {
      position.left = `${rect.right + gap}px`
      position.top = `${getVerticalPositionForHorizontal()}px`
    }
    // 2. 其次尝试左侧
    else if (spaceLeft >= previewWidth + gap) {
      position.right = `${window.innerWidth - rect.left + gap}px`
      position.top = `${getVerticalPositionForHorizontal()}px`
    }
    // 3. 再尝试上方
    else if (spaceTop >= previewHeight + gap) {
      position.bottom = `${window.innerHeight - rect.top + gap}px`
      position.left = `${Math.max(gap, Math.min(window.innerWidth - previewWidth - gap, rect.left - (previewWidth - rect.width) / 2))}px`
    }
    // 4. 最后尝试下方
    else if (spaceBottom >= previewHeight + gap) {
      position.top = `${rect.bottom + gap}px`
      position.left = `${Math.max(gap, Math.min(window.innerWidth - previewWidth - gap, rect.left - (previewWidth - rect.width) / 2))}px`
    }
    // 5. 如果都不够，选择空间最大的方向
    else {
      const maxSpace = Math.max(spaceLeft, spaceRight, spaceTop, spaceBottom)

      if (maxSpace === spaceRight) {
        position.left = `${rect.right + gap}px`
        position.top = `${getVerticalPositionForHorizontal()}px`
      } else if (maxSpace === spaceLeft) {
        position.right = `${window.innerWidth - rect.left + gap}px`
        position.top = `${getVerticalPositionForHorizontal()}px`
      } else if (maxSpace === spaceTop) {
        position.bottom = `${window.innerHeight - rect.top + gap}px`
        position.left = `${Math.max(gap, Math.min(window.innerWidth - previewWidth - gap, rect.left - (previewWidth - rect.width) / 2))}px`
      } else {
        position.top = `${rect.bottom + gap}px`
        position.left = `${Math.max(gap, Math.min(window.innerWidth - previewWidth - gap, rect.left - (previewWidth - rect.width) / 2))}px`
      }
    }

    return position
  }

  return (
    <div className={daggerheart ? "dh-deck" : "mt-2"}>
      <div className="flex items-center justify-between mb-1">
        <div className="h-px bg-gray-800 flex-grow"></div>
        <h3 className="!text-sm font-bold text-center mx-2 print:mb-4">卡组</h3>
        <div className="h-px bg-gray-800 flex-grow"></div>
      </div>

      {/* 卡组切换标签和操作提示 - 打印时隐藏 */}
      <div className="flex items-center justify-between mb-4 border-b border-gray-200 print:hidden">
        <div className="flex">
          <button
            className={`px-3 py-1.5 text-sm font-medium border-b-2 transition-colors ${activeDeck === 'focused'
              ? 'border-blue-500 text-blue-600 bg-blue-50'
              : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            onClick={() => setActiveDeck('focused')}
          >
            配置卡组 ({getActualDeckCards('focused').filter(card => !isEmptyCard(card)).length}/20)
          </button>
          <button
            className={`px-3 py-1.5 text-sm font-medium border-b-2 transition-colors ${activeDeck === 'inventory'
              ? 'border-green-500 text-green-600 bg-green-50'
              : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            onClick={() => setActiveDeck('inventory')}
          >
            宝库卡组 ({getActualDeckCards('inventory').filter(card => !isEmptyCard(card)).length}/20)
          </button>
        </div>

        {daggerheart && <button type="button" disabled={firstEmpty < 0} className="underline text-xs"
          onClick={() => setPrivateCard(editTarget(firstEmpty, false))}>创建私有卡牌</button>}
        {/* 操作提示 */}
        <div className="!text-xs text-gray-500">
          💡 {daggerheart ? "左键进入卡牌选择，右键移动卡牌到其他卡组" : "左键选择卡牌，右键打开卡牌操作"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1">
        {cards &&
          Array.isArray(cards) &&
          cards.map((card: StandardCard, index: number) => {
            if (activeDeck === "focused" && ruleSet.layout.hiddenFocusedCardSlots.includes(index)) {
              return null
            }
            if (!card) {
              card = createEmptyCard();
            }

            const isSpecial = isSpecialSlot(index, card);
            if (daggerheart && !isSpecial && isEmptyCard(card)) {
              if (!expanded) return null
              return <button key={index} type="button" className="dh-add-card print:hidden"
                onClick={() => handleCardClick(index)}>
                <span aria-hidden="true">＋</span> 点击添加卡牌
              </button>
            }
            const isSelected = false; // 移除选中状态，双卡组系统不需要此功能
            const isSuppressed = !daggerheart && activeDeck === 'focused'
              && !formData.mixedAncestryEnabled
              && index === 3

            const cardElement = (
              <div
                className="h-full"
                ref={(el) => {
                  cardRefs.current[index] = el;
                }}
              >
                <MemoizedCard
                  card={card}
                  index={index}
                  isSelected={isSelected}
                  daggerheart={daggerheart}
                  isSpecial={isSpecial}
                  onCardClick={handleCardClick}
                  onCardRightClick={formData.ruleSetId === "rhodes-island" ? undefined : handleCardRightClick}
                  onCounterChange={formData.ruleSetId === "rhodes-island"
                    ? (cardIndex, counterId, delta) => updateRhodesIslandCard(
                        cardIndex,
                        (currentCard) => changeRhodesIslandCounter(currentCard, counterId, delta),
                      )
                    : undefined}
                  onHover={handleCardHover}
                  getPreviewPosition={getPreviewPosition}
                  hoveredCard={hoveredCard}
                  onPinCard={pinCard}
                  onCardDelete={handleCardDelete}
                  isTextMode={isTextMode}
                  isMobile={isMobile}
                  isSuppressed={isSuppressed}
                  useRulesetCardLayout={ruleSet.capabilities.ancestryExperience}
                  enableRhodesIslandPlayState={formData.ruleSetId === "rhodes-island"}
                  subclassLabel={ruleSet.labels.subclass}
                />
              </div>
            )

            if (daggerheart && !isEmptyCard(card) && getActualDeckCards(activeDeck)[index]?.id === card.id) {
              return <div key={`card-${activeDeck}-${index}`} className="relative">
                {cardElement}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="absolute right-1 bottom-1 z-10 bg-white/95 rounded px-1 print:hidden"
                      aria-label={`${card.name}的副本操作`}>⋯</button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => setPrivateCard(editTarget(index, true))}>编辑当前卡片</DropdownMenuItem>
                    <DropdownMenuItem disabled={!card.originalCard || (!card.editedInSheet && !card.updatedFromLibrary)}
                      onSelect={() => savePrivateCard(editTarget(index, true), restoreHeldCard(card))}>恢复选入时原版</DropdownMenuItem>
                    {(card as ExtendedStandardCard).source !== CardSource.BUILTIN && <DropdownMenuItem onSelect={async () => {
                      const target = editTarget(index, true)
                      const { getCardById } = useUnifiedCardStore.getState()
                      const newest = getCardById(sheetResourceId(card.packageId, card.type, card.id)) ?? getCardById(card.id)
                      if (!newest || !canUpdateHeldCard(card, newest)) {
                        showFadeNotification({ message: "卡库中找不到原卡，当前副本仍保留。", type: "info" }); return
                      }
                      if (await confirm({ title: "更新到卡包最新版？", description: "更新后会清除当前卡片的手动修改。", confirmText: "确认更新" })) {
                        savePrivateCard(target, updateHeldCard(card, newest))
                      }
                    }}>更新到卡包最新版</DropdownMenuItem>}
                    {!isSpecial && <>
                      <DropdownMenuItem onSelect={() => handleMoveCard(index)}>移动到另一卡组</DropdownMenuItem>
                      <DropdownMenuItem className="text-red-700" onSelect={() => handleCardDelete(index)}>删除卡牌</DropdownMenuItem>
                    </>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            }

            if (formData.ruleSetId !== "rhodes-island" || isEmptyCard(card)) {
              return <div key={`card-${activeDeck}-${index}`}>{cardElement}</div>
            }

            const isFlipped = !!card.rhodesIslandState?.flipped
            const cannotMove = isSpecial || isSuppressed

            return (
              <ContextMenu
                key={`card-${activeDeck}-${index}`}
                onOpenChange={(open) => {
                  if (open) handleCardHover(null)
                }}
              >
                <ContextMenuTrigger asChild>{cardElement}</ContextMenuTrigger>
                <ContextMenuContent className="z-[10000] min-w-[10rem] border-slate-700 bg-slate-900 text-slate-100 shadow-xl">
                  <ContextMenuItem
                    disabled={cannotMove}
                    className="gap-2 focus:bg-cyan-950 focus:text-cyan-100"
                    onSelect={() => handleMoveCard(index)}
                  >
                    <Vault className="h-4 w-4 text-cyan-300" />
                    {activeDeck === "focused" ? "移动到宝库" : "移动到配置卡组"}
                  </ContextMenuItem>
                  <ContextMenuItem
                    className="gap-2 focus:bg-cyan-950 focus:text-cyan-100"
                    onSelect={() => updateRhodesIslandCard(index, toggleRhodesIslandCardFace)}
                  >
                    {isFlipped
                      ? <RotateCcw className="h-4 w-4 text-cyan-300" />
                      : <RotateCw className="h-4 w-4 text-cyan-300" />}
                    {isFlipped ? "翻回正面" : "翻面"}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={!canAddRhodesIslandCounter(card)}
                    className="gap-2 focus:bg-cyan-950 focus:text-cyan-100"
                    onSelect={() => updateRhodesIslandCard(index, addRhodesIslandCounter)}
                  >
                    <CirclePlus className="h-4 w-4 text-amber-300" />
                    添加指示物
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            )
          })}
        {daggerheart && !expanded && firstEmpty >= 0 && (
          <button
            key={`add-card-${firstEmpty}`}
            type="button"
            className="dh-add-card print:hidden"
            onClick={() => handleCardClick(firstEmpty)}
          >
            <span aria-hidden="true">＋</span> 点击添加卡牌
          </button>
        )}
      </div>

      {firstEmpty >= 0 && <button type="button" className="dh-expand print:hidden"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "收起空白卡位" : "展开空白卡位"}
      </button>}

      {privateCard && <CustomCardCreatorModal isOpen characterId="private"
        editCard={privateCard.editing ? privateCard.expected : undefined}
        onClose={() => setPrivateCard(undefined)}
        onCreate={card => { savePrivateCard(privateCard, card); setPrivateCard(undefined) }} />}
      {/* 卡牌选择模态框 */}
      {selectedCardIndex !== null && (
        <CardSelectionModal
          isOpen={cardSelectionModalOpen}
          onClose={() => setCardSelectionModalOpen(false)}
          onSelect={handleCardSelect}
          selectedCardIndex={selectedCardIndex}
          initialTab="domain"
        />
      )}

      {/* 添加自定义边框宽度样式 */}
      <style>{`
        .border-3 {
          border-width: 3px;
        }
      `}</style>
    </div>
  )
}
