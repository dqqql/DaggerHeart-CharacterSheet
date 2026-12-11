"use client";

import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { shallow } from "zustand/shallow";
import { createDefaultSheetData, defaultSheetData } from "./default-sheet-data";
import type { SheetData, AttributeValue, ArmorTemplateData, SheetCardReference } from "./sheet-data";
import { createEmptyCard, type StandardCard } from "@/card/card-types";
import { showFadeNotification } from "@/components/ui/fade-notification";
import { parseToNumber } from "./number-utils";
import {
    convertDisplayedAttributeToStoredBase,
    resolvePresetArmor,
} from "@/lib/preset-equipment";
import {
    calculateEvasionBreakdown,
    convertDisplayedEvasionToManualModifier,
} from "@/lib/domain-card-derived-stats";
import {
    equalSheetValue,
    finalizeSheetData,
    finalizeSheetEdit,
    getExplicitlyClearedDerivedFields,
    getSheetCombatBreakdowns,
} from "@/lib/sheet-finalization";
import { splitTextAtBoundary } from "@/lib/text-layout";

// 按显示长度智能分割文本到两行，优先在标点或空格后换行
const splitFeatureText = (text: string): [string, string] => {
    return splitTextAtBoundary(text, 29)
};

const normalizePresetArmorFeature = (data: SheetData): SheetData => {
    if (data.armorSelection?.mode !== "preset") return data

    const armor = resolvePresetArmor(data.armorName, data.ruleSetId)
    if (!armor) return data

    const featureText = `${armor.特性名称}${armor.特性名称 && armor.描述 ? ": " : ""}${armor.描述}`
    const [feature1, feature2] = splitFeatureText(featureText)
    const armorFeature = feature2 ? `${feature1}\n${feature2}` : feature1

    return armorFeature === data.armorFeature ? data : { ...data, armorFeature }
}

// 属性升级记录接口（用于回滚功能）
interface AttributeUpgradeRecord {
    tierKey: string  // 格式："tier1-0-2"（tier-optionIndex-boxIndex）
    timestamp: number
    beforeState: {
        agility: AttributeValue
        strength: AttributeValue
        finesse: AttributeValue
        instinct: AttributeValue
        presence: AttributeValue
        knowledge: AttributeValue
    }
    afterState: {
        agility: AttributeValue
        strength: AttributeValue
        finesse: AttributeValue
        instinct: AttributeValue
        presence: AttributeValue
        knowledge: AttributeValue
    }
}

const AUTO_CALC_ATTRIBUTE_KEYS: Array<keyof Pick<SheetData, "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge">> = [
    "agility",
    "strength",
    "finesse",
    "instinct",
    "presence",
    "knowledge",
];

interface SheetState {
    sheetData: SheetData;
    /**
     * 仅在整份角色数据被替换时递增。外部订阅（例如自动保存）
     * 可据此区分“加载/切换角色”和用户编辑，避免把刚加载的数据写回旧存档。
     */
    sheetDataGeneration: number;
    setSheetData: (data: Partial<SheetData> | ((prevState: SheetData) => Partial<SheetData>)) => void;
    replaceSheetData: (data: SheetData) => void;

    // Granular actions for better performance and cleaner code
    updateAttribute: (attribute: keyof SheetData, value: string) => void;
    toggleAttributeChecked: (attribute: keyof SheetData) => void;
    updateGold: (index: number) => void;
    updateHope: (index: number) => void;
    updateArmorBox: (index: number) => void;
    updateProficiency: (index: number) => void;
    updateExperience: (index: number, value: string) => void;
    updateExperienceValues: (index: number, value: string) => void;
    updateHP: (index: number, checked: boolean) => void;
    updateName: (name: string) => void;
    updateHPMax: (value: number) => void;
    updateStressMax: (value: number) => void;

    // Threshold calculation actions
    updateLevel: (level: string, oldLevel?: string) => void;
    updateArmorThresholdWithDamage: (armorThreshold: string) => void;
    updateArmorBaseScore: (armorBaseScore: string) => void;
    selectArmor: (armorId: string) => void;

    // Card management actions
    deleteCard: (index: number, isInventory: boolean) => void;
    moveCard: (fromIndex: number, fromInventory: boolean, toInventory: boolean) => boolean;
    updateCard: (index: number, card: StandardCard, isInventory: boolean) => void;

    // Armor template actions
    updateArmorTemplateField: (field: keyof ArmorTemplateData, value: any) => void;
    updateUpgradeSlot: (index: number, checked: boolean, text: string) => void;
    updateUpgradeSlotText: (index: number, text: string) => void;
    updateUpgrade: (tier: string, upgradeName: string, value: boolean | boolean[]) => void;
    updateScrapMaterial: (category: string, index: number, value: number | string) => void;

    // Attribute upgrade rollback actions
    attributeUpgradeHistory: Record<string, AttributeUpgradeRecord>;
    saveAttributeUpgradeRecord: (tierKey: string, beforeState: Record<string, AttributeValue>, afterState: Record<string, AttributeValue>) => void;
    rollbackAttributeUpgrade: (tierKey: string) => { success: boolean; reason?: 'no-record' | 'conflict' | 'success' };

    // Experience values upgrade snapshot (not in sheetData, won't be persisted)
    experienceValuesSnapshot?: {
        before: Record<number, string>;
        after: Record<number, string>;
    };
    createExperienceValuesSnapshot: (modifiedIndices: number[], afterValues: Record<number, string>) => void;
    restoreExperienceValuesSnapshot: () => { success: boolean; reason?: 'no-snapshot' | 'conflict' | 'success' };

    // Evasion upgrade snapshot (not in sheetData, won't be persisted)
    evasionSnapshot?: {
        before: string;
        after: string;
    };
    createEvasionSnapshot: (afterValue: string) => void;
    restoreEvasionSnapshot: () => { success: boolean; reason?: 'no-snapshot' | 'conflict' | 'success' };

    // Profession change handler
    handleProfessionChange: (newProfessionRef: SheetCardReference | undefined, newProfessionCard: StandardCard | undefined) => void;
}

// Preserve references when callers send equivalent arrays or field objects.
function getChangedSheetFields(updates: Partial<SheetData>, previous: SheetData): Partial<SheetData> {
    const changes: Partial<SheetData> = {};
    for (const key of Object.keys(updates) as (keyof SheetData)[]) {
        if (!equalSheetValue(updates[key], previous[key])) {
            Object.assign(changes, { [key]: updates[key] });
        }
    }
    return changes;
}

function commitSheetEdit(state: SheetState, updates: Partial<SheetData>): SheetState | Partial<SheetState> {
    const previous = state.sheetData;
    const changes = getChangedSheetFields(updates, previous);
    if (Object.keys(changes).length === 0) return state;

    const clearedFields = getExplicitlyClearedDerivedFields(updates);
    for (const field of clearedFields) {
        if (!(field in changes) && !(`${field}ManualModifier` in changes)) clearedFields.delete(field);
    }

    const finalized = finalizeSheetEdit(changes, previous, clearedFields);
    if (finalized.armorValue !== previous.armorValue) {
        return { sheetData: { ...finalized, armorBoxes: Array(12).fill(false) } };
    }
    return shallow(previous, finalized) ? state : { sheetData: finalized };
}

export const useSheetStore = create<SheetState>((set) => ({
    sheetData: createDefaultSheetData(),
    sheetDataGeneration: 0,
    setSheetData: (updater) => {
        set(state => commitSheetEdit(state, typeof updater === "function" ? updater(state.sheetData) : updater));
    },
    replaceSheetData: (newData) => set((state) => {
        const finalData = finalizeSheetData(
            normalizePresetArmorFeature(newData),
            state.sheetData,
        );

        // 清空所有撤回快照，防止跨角色混淆
        // 当切换角色或导入数据时，旧角色的升级快照不应该影响新角色
        return {
            sheetData: finalData,
            sheetDataGeneration: state.sheetDataGeneration + 1,
            attributeUpgradeHistory: {},
            experienceValuesSnapshot: undefined,
            evasionSnapshot: undefined,
        };
    }),

    // Granular actions
    updateAttribute: (attribute, value) => set((state) => {
        const currentAttribute = state.sheetData[attribute];
        if (typeof currentAttribute === "object" && currentAttribute !== null && "checked" in currentAttribute) {
            const normalizedValue = AUTO_CALC_ATTRIBUTE_KEYS.includes(attribute as keyof Pick<SheetData, "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge">)
                ? convertDisplayedAttributeToStoredBase(state.sheetData, attribute as keyof Pick<SheetData, "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge">, value)
                : value;

            return commitSheetEdit(state, { [attribute]: { ...currentAttribute, value: normalizedValue } });
        }
        return state;
    }),

    toggleAttributeChecked: (attribute) => set((state) => {
        const currentAttribute = state.sheetData[attribute];
        if (typeof currentAttribute === "object" && currentAttribute !== null && "checked" in currentAttribute) {
            return {
                sheetData: {
                    ...state.sheetData,
                    [attribute]: {
                        ...currentAttribute,
                        checked: !currentAttribute.checked
                    },
                }
            };
        }
        return state;
    }),

    updateGold: (index: number) => set((state) => {
        const gold = state.sheetData.gold || [];

        if (index == 20) {
            // 特殊处理：如果点击的是第 20 个金币（最后一个），只反转20的状态
            const newGold = [...gold];
            newGold[20] = !newGold[20];
            return {
                sheetData: {
                    ...state.sheetData,
                    gold: newGold
                }
            };
        }

        // 计算属于哪一段
        const segment = Math.floor(index / 10); // 0, 1, 2
        const start = segment * 10;
        const end = Math.min(start + 10, gold.length); // 修正：防止越界
        const segmentGold = gold.slice(start, end);

        // 找到该段最后一个被点亮的金币
        const lastLit = segmentGold.lastIndexOf(true);

        let newSegmentGold: boolean[];
        if ((index - start) === lastLit && segmentGold[index - start]) {
            // 如果点击的是该段最后一个被点亮的金币，则该段全部熄灭
            newSegmentGold = segmentGold.map(() => false);
        } else {
            // 否则点亮前 n 个
            newSegmentGold = segmentGold.map((_, i) => i <= (index - start));
        }

        // 拼接新金币数组
        const newGold = [
            ...gold.slice(0, start),
            ...newSegmentGold,
            ...gold.slice(end)
        ];

        return commitSheetEdit(state, { gold: newGold });
    }),

    updateHope: (index) => set((state) => {
        const currentHope = typeof state.sheetData.hope === "number" ? state.sheetData.hope : 0;
        const hopeMax = state.sheetData.hopeMax || 6;
        return commitSheetEdit(state, { hope: index === currentHope - 1 ? 0 : Math.min(index + 1, hopeMax) });
    }),

    updateArmorBox: (index) => set((state) => {
        const current = state.sheetData.armorBoxes || [];
        const clear = index === current.lastIndexOf(true) && current[index];
        return commitSheetEdit(state, { armorBoxes: current.map((_, i) => !clear && i <= index) });
    }),

    updateProficiency: (index) => set((state) => {
        const current = Array.isArray(state.sheetData.proficiency) ? state.sheetData.proficiency : [];
        const clear = index === current.lastIndexOf(true) && current[index];
        return commitSheetEdit(state, { proficiency: current.map((_, i) => !clear && i <= index) });
    }),

    updateExperience: (index, value) => set((state) => {
        const experience = [...(state.sheetData.experience || [])];
        experience[index] = value;
        return commitSheetEdit(state, { experience });
    }),

    updateExperienceValues: (index, value) => set((state) => {
        const experienceValues = [...(state.sheetData.experienceValues || [])];
        experienceValues[index] = value;
        return commitSheetEdit(state, { experienceValues });
    }),

    updateHP: (index, checked) => set((state) => {
        const hp = [...(state.sheetData.hp || [])];
        hp[index] = checked;
        return commitSheetEdit(state, { hp });
    }),

    updateName: (name) => set(state => commitSheetEdit(state, { name })),
    updateHPMax: (hpMax) => set(state => commitSheetEdit(state, { hpMax })),
    updateStressMax: (stressMax) => set(state => commitSheetEdit(state, { stressMax })),

    // Threshold calculation actions
    updateLevel: (level, oldLevel) => set((state) => {
        if (level === state.sheetData.level && (oldLevel === undefined || oldLevel === level)) return state;
        const updates: Partial<SheetData> = { level };

        // 检查是否需要增加熟练度（当达到2、5、8级时）
        // 使用传入的 oldLevel，如果未提供则从 store 读取
        const prevLevel = parseToNumber(oldLevel ?? state.sheetData.level, 1)
        const newLevel = parseToNumber(level, 1)

        const proficiencyLevels = [2, 5, 8]

        // 计算跨越了多少个熟练度阈值
        let proficiencyIncrements = 0
        for (const threshold of proficiencyLevels) {
            if (prevLevel < threshold && newLevel >= threshold) {
                proficiencyIncrements++  // 累加，不 break
            }
        }

        // 如果需要增加熟练度
        if (proficiencyIncrements > 0) {
            const currentProficiency = Array.isArray(state.sheetData.proficiency)
                ? state.sheetData.proficiency
                : Array(6).fill(false)

            // 计算当前熟练度数量
            const currentCount = currentProficiency.filter(v => v === true).length

            // 计算可以增加的数量（不超过上限6）
            const actualIncrements = Math.min(proficiencyIncrements, 6 - currentCount)

            if (actualIncrements > 0) {
                const newProficiency = [...currentProficiency]

                // 批量添加熟练度
                for (let i = 0; i < actualIncrements; i++) {
                    newProficiency[currentCount + i] = true
                }

                updates.proficiency = newProficiency

                // 清空所有属性的升级标记
                type AttributeKey = 'agility' | 'strength' | 'finesse' | 'instinct' | 'presence' | 'knowledge'
                const attributeKeys: AttributeKey[] = [
                    'agility', 'strength', 'finesse',
                    'instinct', 'presence', 'knowledge'
                ]

                attributeKeys.forEach(key => {
                    const attr = state.sheetData[key]
                    if (attr && typeof attr === 'object' && 'checked' in attr) {
                        updates[key] = { ...attr, checked: false }
                    }
                })

                // 更新通知消息，显示实际增加的数量
                const message = actualIncrements === 1
                    ? `等级提升至${newLevel}级，熟练度+1（${currentCount} → ${currentCount + actualIncrements}），属性升级标记已重置`
                    : `等级提升至${newLevel}级，熟练度+${actualIncrements}（${currentCount} → ${currentCount + actualIncrements}），属性升级标记已重置`

                showFadeNotification({
                    message,
                    type: "success"
                })
            }
        }

        // 如果等级为空字符串，只更新等级和熟练度，不计算阈值
        if (level === "") {
            const finalData = finalizeSheetData({
                ...state.sheetData,
                ...updates
            }, state.sheetData);

            return {
                sheetData: {
                    ...finalData,
                    minorThreshold: state.sheetData.minorThreshold,
                    majorThreshold: state.sheetData.majorThreshold,
                }
            };
        }

        const levelNum = parseInt(level);

        // 验证等级范围 (1-10)，如果无效则只更新等级值和熟练度，不计算阈值
        if (isNaN(levelNum) || levelNum < 1 || levelNum > 10) {
            const finalData = finalizeSheetData({
                ...state.sheetData,
                ...updates
            }, state.sheetData);

            return {
                sheetData: finalData
            };
        }

        // 如果有护甲阈值，计算伤害阈值
        if (state.sheetData.armorThreshold) {
            const thresholds = state.sheetData.armorThreshold.split('/');
            if (thresholds.length === 2) {
                const minor = parseInt(thresholds[0]?.trim());
                const major = parseInt(thresholds[1]?.trim());

                if (!isNaN(minor) && !isNaN(major)) {
                    const newMinor = minor + levelNum;
                    const newMajor = major + levelNum;
                    updates.minorThreshold = String(newMinor);
                    updates.majorThreshold = String(newMajor);

                    // 显示通知
                    showFadeNotification({
                        message: `因等级更新，自动更新伤害阈值`,
                        type: "success"
                    });
                }
            }
        }

        const finalData = finalizeSheetData({
            ...state.sheetData,
            ...getChangedSheetFields(updates, state.sheetData)
        }, state.sheetData);

        return {
            sheetData: state.sheetData.armorThreshold
                ? finalData
                : {
                    ...finalData,
                    minorThreshold: state.sheetData.minorThreshold,
                    majorThreshold: state.sheetData.majorThreshold,
                }
        };
    }),

    updateArmorThresholdWithDamage: (armorThreshold) => set((state) => {
        if (armorThreshold === state.sheetData.armorThreshold) return state;
        const updates: Partial<SheetData> = { armorThreshold };

        // 解析护甲阈值
        const thresholds = armorThreshold.split('/');
        if (thresholds.length !== 2) {
            // 无效格式，只更新护甲阈值
            const finalData = finalizeSheetData({
                ...state.sheetData,
                ...updates
            }, state.sheetData);

            return {
                sheetData: finalData
            };
        }

        const minor = parseInt(thresholds[0]?.trim());
        const major = parseInt(thresholds[1]?.trim());

        if (isNaN(minor) || isNaN(major)) {
            // 无效数字，只更新护甲阈值
            const finalData = finalizeSheetData({
                ...state.sheetData,
                ...updates
            }, state.sheetData);

            return {
                sheetData: finalData
            };
        }

        // 如果有等级，计算伤害阈值
        const levelNum = parseInt(state.sheetData.level);
        if (!isNaN(levelNum) && levelNum >= 1 && levelNum <= 10) {
            const newMinor = minor + levelNum;
            const newMajor = major + levelNum;
            updates.minorThreshold = String(newMinor);
            updates.majorThreshold = String(newMajor);

            // 显示通知
            showFadeNotification({
                message: `因护甲信息更新，自动更新伤害阈值`,
                type: "success"
            });
        }

        const finalData = finalizeSheetData({
            ...state.sheetData,
            ...updates
        }, state.sheetData);

        return {
            sheetData: finalData
        };
    }),

    updateArmorBaseScore: (armorBaseScore) => set((state) => {
        if (armorBaseScore === state.sheetData.armorBaseScore) return state;
        const updates: Partial<SheetData> = {
            armorBaseScore,
        };

        // 显示通知
        if (armorBaseScore) {
            showFadeNotification({
                message: `因护甲基础值更新，护甲值已重新计算`,
                type: "success"
            });
        }

        const finalData = finalizeSheetData({
            ...state.sheetData,
            ...updates
        }, state.sheetData);

        if (shallow(finalData, state.sheetData)) return state;
        return {
            sheetData: finalData.armorValue !== state.sheetData.armorValue
                ? { ...finalData, armorBoxes: Array(12).fill(false) }
                : finalData,
        };
    }),

    selectArmor: (armorId: string) => set((state) => {
        const updates: Partial<SheetData> = {};

        if (armorId === "none") {
            // 清空所有护甲相关字段
            updates.armorName = "";
            updates.armorSelection = { mode: "none" };
            updates.armorBaseScore = "";
            updates.armorThreshold = "";
            updates.armorFeature = "";
            updates.minorThreshold = "";
            updates.majorThreshold = "";
            updates.armorValue = "";  // 清空护甲值
            updates.armorMax = 0;      // 清空护甲上限

            // 显示通知
            showFadeNotification({
                message: "护甲信息无效或清空，伤害阈值已重置",
                type: "info"
            });
        } else {
            // 首先检查是否为JSON格式（自定义护甲）
            let isCustomArmor = false;
            let customArmorData: any = null;

            try {
                customArmorData = JSON.parse(armorId);
                isCustomArmor = true;
            } catch {
                // 不是JSON格式，继续处理
            }

            if (isCustomArmor && customArmorData) {
                // 处理自定义护甲
                updates.armorName = customArmorData.名称 || armorId;
                updates.armorSelection = { mode: "custom", id: customArmorData.名称 || armorId };
                updates.armorBaseScore = String(customArmorData.护甲值 || "");
                updates.armorThreshold = customArmorData.伤害阈值 || "";
                const featureText = `${customArmorData.特性名称 ? customArmorData.特性名称 + ': ' : ''}${customArmorData.描述 || ''}`.trim();
                const [feature1, feature2] = splitFeatureText(featureText);
                updates.armorFeature = feature2 ? `${feature1}\n${feature2}` : feature1;

                // 自动更新护甲值和护甲上限
                const armorValueStr = String(customArmorData.护甲值 || "");
                updates.armorValue = armorValueStr;
                updates.armorMax = parseToNumber(armorValueStr, 0);

                // 计算伤害阈值
                if (customArmorData.伤害阈值) {
                    const thresholds = customArmorData.伤害阈值.split('/');
                    if (thresholds.length === 2) {
                        const minor = parseInt(thresholds[0]?.trim());
                        const major = parseInt(thresholds[1]?.trim());
                        const levelNum = parseInt(state.sheetData.level);

                        if (!isNaN(minor) && !isNaN(major) && !isNaN(levelNum) && levelNum >= 1 && levelNum <= 10) {
                            const newMinor = minor + levelNum;
                            const newMajor = major + levelNum;
                            updates.minorThreshold = String(newMinor);
                            updates.majorThreshold = String(newMajor);

                            // 显示通知
                            showFadeNotification({
                                message: `因护甲信息更新，自动更新护甲值和伤害阈值`,
                                type: "success"
                            });
                        } else {
                            // 如果没有等级或等级无效，仍然提示护甲值已更新
                            showFadeNotification({
                                message: `因护甲信息更新，自动更新护甲值`,
                                type: "success"
                            });
                        }
                    } else {
                        // 如果护甲阈值格式不正确，仅提示护甲值已更新
                        showFadeNotification({
                            message: `因护甲信息更新，自动更新护甲值`,
                            type: "success"
                        });
                    }
                } else {
                    // 如果没有护甲阈值，仅提示护甲值已更新
                    showFadeNotification({
                        message: `因护甲信息更新，自动更新护甲值`,
                        type: "success"
                    });
                }
            } else {
                // 尝试从预设护甲列表中查找
                const armor = resolvePresetArmor(armorId, state.sheetData.ruleSetId);

                if (armor) {
                    // 使用预设护甲
                    updates.armorName = armor.名称;
                    updates.armorSelection = { mode: "preset", id: armor.名称 };
                    updates.armorBaseScore = String(armor.护甲值);
                    updates.armorThreshold = armor.伤害阈值;
                    const featureText = `${armor.特性名称}${armor.特性名称 && armor.描述 ? ": " : ""}${armor.描述}`;
                    const [feature1, feature2] = splitFeatureText(featureText);
                    updates.armorFeature = feature2 ? `${feature1}\n${feature2}` : feature1;

                    // 自动更新护甲值和护甲上限
                    const armorValueStr = String(armor.护甲值);
                    updates.armorValue = armorValueStr;
                    updates.armorMax = parseToNumber(armorValueStr, 0);

                    // 计算伤害阈值
                    const thresholds = armor.伤害阈值.split('/');
                    if (thresholds.length === 2) {
                        const minor = parseInt(thresholds[0]?.trim());
                        const major = parseInt(thresholds[1]?.trim());
                        const levelNum = parseInt(state.sheetData.level);

                        if (!isNaN(minor) && !isNaN(major) && !isNaN(levelNum) && levelNum >= 1 && levelNum <= 10) {
                            const newMinor = minor + levelNum;
                            const newMajor = major + levelNum;
                            updates.minorThreshold = String(newMinor);
                            updates.majorThreshold = String(newMajor);

                            // 显示通知
                            showFadeNotification({
                                message: `因护甲信息更新，自动更新护甲值和伤害阈值`,
                                type: "success"
                            });
                        } else {
                            // 如果没有等级或等级无效，仍然提示护甲值已更新
                            showFadeNotification({
                                message: `因护甲信息更新，自动更新护甲值`,
                                type: "success"
                            });
                        }
                    } else {
                        // 如果护甲阈值格式不正确，仅提示护甲值已更新
                        showFadeNotification({
                            message: `因护甲信息更新，自动更新护甲值`,
                            type: "success"
                        });
                    }
                } else {
                    // 既不是JSON也不在预设列表中，作为纯文本名称处理
                    updates.armorName = armorId;
                    updates.armorSelection = armorId ? { mode: "custom", id: armorId } : { mode: "none" };
                    updates.armorBaseScore = "";
                    updates.armorThreshold = "";
                    updates.armorFeature = "";
                    updates.armorValue = "";  // 清空护甲值
                    updates.armorMax = 0;      // 清空护甲上限
                }
            }
        }

        const finalData = finalizeSheetData({
            ...state.sheetData,
            ...getChangedSheetFields(updates, state.sheetData)
        }, state.sheetData);

        if (shallow(finalData, state.sheetData)) return state;
        return {
            sheetData: finalData.armorValue !== state.sheetData.armorValue
                ? { ...finalData, armorBoxes: Array(12).fill(false) }
                : finalData,
        };
    }),

    // Card management actions
    deleteCard: (index, isInventory) => set((state) => {
        // 检查特殊卡位保护：聚焦卡组的前5个位置不能删除
        if (!isInventory && index < 5) {
            console.log('[Store] 特殊卡位不能删除');
            return state;
        }

        const emptyCard = createEmptyCard();

        if (isInventory) {
            // 删除库存卡牌
            const newInventoryCards = [...(state.sheetData.inventory_cards || [])];
            // 确保数组长度为20
            while (newInventoryCards.length < 20) {
                newInventoryCards.push(createEmptyCard());
            }
            newInventoryCards[index] = emptyCard;

            return commitSheetEdit(state, { inventory_cards: newInventoryCards });
        } else {
            // 删除主卡组卡牌
            const newCards = [...(state.sheetData.cards || [])];
            // 确保数组长度为20
            while (newCards.length < 20) {
                newCards.push(createEmptyCard());
            }
            newCards[index] = emptyCard;

            const finalData = finalizeSheetData({
                ...state.sheetData,
                cards: newCards
            }, state.sheetData);
            const shouldResetArmorBoxes = finalData.armorValue !== state.sheetData.armorValue;

            return {
                sheetData: shouldResetArmorBoxes
                    ? { ...finalData, armorBoxes: Array(12).fill(false) }
                    : finalData
            };
        }
    }),

    moveCard: (fromIndex, fromInventory, toInventory) => {
        let success = false;

        set((state) => {
            if (fromInventory === toInventory) {
                success = false;
                return state; // 不需要移动
            }

            // 确保两个卡组都存在且长度为20
            const newFocusedCards = [...(state.sheetData.cards || [])];
            const newInventoryCards = [...(state.sheetData.inventory_cards || [])];

            while (newFocusedCards.length < 20) {
                newFocusedCards.push(createEmptyCard());
            }
            while (newInventoryCards.length < 20) {
                newInventoryCards.push(createEmptyCard());
            }

            // 获取要移动的卡牌
            const sourceCards = fromInventory ? newInventoryCards : newFocusedCards;
            const targetCards = toInventory ? newInventoryCards : newFocusedCards;
            const cardToMove = sourceCards[fromIndex];

            if (!cardToMove || cardToMove.name === '') {
                success = false;
                return state; // 空卡不能移动
            }

            // 检查特殊卡位保护：不能从聚焦卡组的特殊卡位(前5位)移动出去
            if (!fromInventory && fromIndex < 5) {
                console.log('[Store] 特殊卡位不能移动到库存卡组');
                success = false;
                return state;
            }

            // 检查特殊卡位保护：不能移动到聚焦卡组的特殊卡位(前5位)
            // 从库存移动到聚焦卡组时，不能放入特殊卡位
            if (!toInventory && fromInventory) {
                console.log('[Store] 从库存移动到聚焦卡组，不能占用特殊卡位');
                // 这种情况下会在后面的逻辑中自动跳过特殊卡位，从第6位开始查找
            }

            // 找到目标卡组中第一个空位（跳过特殊卡位）
            let targetIndex = -1;
            const startIndex = toInventory ? 0 : 5; // 移动到聚焦卡组时从第6位开始查找

            for (let i = startIndex; i < targetCards.length; i++) {
                if (!targetCards[i] || targetCards[i].name === '') {
                    targetIndex = i;
                    break;
                }
            }

            if (targetIndex === -1) {
                success = false;
                return state; // 目标卡组已满
            }

            // 执行移动：源位置用空卡替换，目标位置放入卡牌
            sourceCards[fromIndex] = createEmptyCard();
            targetCards[targetIndex] = cardToMove;

            success = true;
            const finalData = finalizeSheetData({
                ...state.sheetData,
                cards: newFocusedCards,
                inventory_cards: newInventoryCards
            }, state.sheetData);
            const shouldResetArmorBoxes = finalData.armorValue !== state.sheetData.armorValue;

            return {
                sheetData: shouldResetArmorBoxes
                    ? { ...finalData, armorBoxes: Array(12).fill(false) }
                    : finalData
            };
        });

        return success;
    },

    // Armor template actions
    updateArmorTemplateField: (field, value) => set(state => commitSheetEdit(state, {
        armorTemplate: { ...state.sheetData.armorTemplate, [field]: value },
    })),

    updateUpgradeSlot: (index, checked, text) => set((state) => {
        const current = [...(state.sheetData.armorTemplate?.upgradeSlots || [])];

        // 复选框逻辑：实现与其他组件相同的行为
        // 找到最后一个被点亮的插槽的下标
        let lastLit = -1;
        for (let i = current.length - 1; i >= 0; i--) {
            if (current[i]?.checked === true) {
                lastLit = i;
                break;
            }
        }

        // 如果点击的正好是最后一个被点亮的插槽，则全部熄灭
        if (index === lastLit && current[index]?.checked) {
            const slots = current.map(slot => ({
                checked: false,
                text: slot?.text || ''
            }));
            return {
                sheetData: {
                    ...state.sheetData,
                    armorTemplate: {
                        ...state.sheetData.armorTemplate,
                        upgradeSlots: slots
                    }
                }
            };
        }

        // 其它情况，点亮前 n+1 个插槽
        const slots = current.map((slot, i) => ({
            checked: i <= index,
            text: slot?.text || ''
        }));

        return {
            sheetData: {
                ...state.sheetData,
                armorTemplate: {
                    ...state.sheetData.armorTemplate,
                    upgradeSlots: slots
                }
            }
        };
    }),

    updateUpgradeSlotText: (index, text) => set((state) => {
        if (state.sheetData.armorTemplate?.upgradeSlots?.[index]?.text === text) return state;
        const slots = [...(state.sheetData.armorTemplate?.upgradeSlots || [])];
        slots[index] = { checked: slots[index]?.checked || false, text };
        return {
            sheetData: {
                ...state.sheetData,
                armorTemplate: {
                    ...state.sheetData.armorTemplate,
                    upgradeSlots: slots
                }
            }
        };
    }),

    updateUpgrade: (tier, upgradeName, value) => set((state) => {
        const currentArmor = state.sheetData.armorTemplate || {};
        const currentUpgrades = currentArmor.upgrades || { basic: {}, tier2: {}, tier3: {}, tier4: {} };
        const currentTierUpgrades: Record<string, boolean | boolean[]> = currentUpgrades[tier as keyof typeof currentUpgrades] || {};
        if (equalSheetValue(currentTierUpgrades[upgradeName], value)) return state;

        return {
            sheetData: {
                ...state.sheetData,
                armorTemplate: {
                    ...currentArmor,
                    upgrades: {
                        ...currentUpgrades,
                        [tier]: {
                            ...currentTierUpgrades,
                            [upgradeName]: value
                        }
                    }
                }
            }
        };
    }),

    updateScrapMaterial: (category, index, value) => set((state) => {
        const currentArmor = state.sheetData.armorTemplate || {};
        const currentMaterials = currentArmor.scrapMaterials || {
            fragments: [],
            metals: [],
            components: [],
            relics: []
        };

        const updatedMaterials = { ...currentMaterials };

        if (category === 'fragments' || category === 'metals' || category === 'components') {
            const array = [...(updatedMaterials[category] || [])];
            if (Object.is(array[index], value)) return state;
            array[index] = value as number;
            updatedMaterials[category] = array;
        } else if (category === 'relics') {
            const array = [...(updatedMaterials[category] || [])];
            if (Object.is(array[index], value)) return state;
            array[index] = value as string;
            updatedMaterials[category] = array;
        } else {
            return state;
        }

        return {
            sheetData: {
                ...state.sheetData,
                armorTemplate: {
                    ...currentArmor,
                    scrapMaterials: updatedMaterials
                }
            }
        };
    }),

    updateCard: (index, card, isInventory) => set((state) => {
        const currentCards = isInventory ? state.sheetData.inventory_cards : state.sheetData.cards;
        if (equalSheetValue(currentCards?.[index], card)) return state;
        if (isInventory) {
            // 更新库存卡牌
            const newInventoryCards = [...(state.sheetData.inventory_cards || [])];
            // 确保数组长度为20
            while (newInventoryCards.length < 20) {
                newInventoryCards.push(createEmptyCard());
            }
            newInventoryCards[index] = card;

            return commitSheetEdit(state, { inventory_cards: newInventoryCards });
        } else {
            // 更新主卡组卡牌
            const newCards = [...(state.sheetData.cards || [])];
            // 确保数组长度为20
            while (newCards.length < 20) {
                newCards.push(createEmptyCard());
            }
            newCards[index] = card;

            const finalData = finalizeSheetData({
                ...state.sheetData,
                cards: newCards
            }, state.sheetData);
            const shouldResetArmorBoxes = finalData.armorValue !== state.sheetData.armorValue;

            return {
                sheetData: shouldResetArmorBoxes
                    ? { ...finalData, armorBoxes: Array(12).fill(false) }
                    : finalData
            };
        }
    }),

    // Attribute upgrade rollback system
    attributeUpgradeHistory: {},

    // Experience values snapshot (not persisted)
    experienceValuesSnapshot: undefined,

    // Evasion snapshot (not persisted)
    evasionSnapshot: undefined,

    saveAttributeUpgradeRecord: (tierKey, beforeState, afterState) => {
        set((state) => ({
            attributeUpgradeHistory: {
                ...state.attributeUpgradeHistory,
                [tierKey]: {
                    tierKey,
                    timestamp: Date.now(),
                    beforeState: beforeState as any,
                    afterState: afterState as any,
                },
            },
        }));
    },

    rollbackAttributeUpgrade: (tierKey) => {
        const state = useSheetStore.getState();
        const record = state.attributeUpgradeHistory[tierKey];

        if (!record) {
            return { success: false, reason: 'no-record' as const };
        }

        const attributeKeys = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
        const currentState = state.sheetData;

        // Check for conflicts
        const hasConflict = attributeKeys.some(key => {
            const current = currentState[key as keyof SheetData] as AttributeValue;
            const recorded = record.afterState[key as keyof typeof record.afterState];
            return (
                current.value !== recorded.value ||
                current.checked !== recorded.checked ||
                current.spellcasting !== recorded.spellcasting
            );
        });

        if (hasConflict) {
            // Delete record and return conflict
            const newHistory = { ...state.attributeUpgradeHistory };
            delete newHistory[tierKey];
            set({ attributeUpgradeHistory: newHistory });
            return { success: false, reason: 'conflict' as const };
        }

        // Apply rollback
        const updates: any = {};
        attributeKeys.forEach(key => {
            updates[key] = { ...record.beforeState[key as keyof typeof record.beforeState] };
        });

        set((state) => ({
            sheetData: {
                ...state.sheetData,
                ...updates,
            },
        }));

        // Delete record
        const newHistory = { ...state.attributeUpgradeHistory };
        delete newHistory[tierKey];
        set({ attributeUpgradeHistory: newHistory });

        return { success: true, reason: 'success' as const };
    },

    // Experience values upgrade snapshot actions
    createExperienceValuesSnapshot: (modifiedIndices, afterValues) => {
        const state = useSheetStore.getState();
        const before: Record<number, string> = {};
        const experienceValues = state.sheetData.experienceValues || [];

        // 保存修改前的值
        modifiedIndices.forEach(index => {
            before[index] = experienceValues[index] || '';
        });

        set({
            experienceValuesSnapshot: {
                before,
                after: afterValues,
            },
        });
    },

    restoreExperienceValuesSnapshot: () => {
        const state = useSheetStore.getState();
        const snapshot = state.experienceValuesSnapshot;

        // 没有快照记录
        if (!snapshot) {
            return { success: false, reason: 'no-snapshot' as const };
        }

        const currentValues = state.sheetData.experienceValues || [];

        // 检查冲突：当前值是否与记录的 after 状态一致
        const hasConflict = Object.entries(snapshot.after).some(([indexStr, afterValue]) => {
            const index = parseInt(indexStr);
            const currentValue = currentValues[index] || '';
            return currentValue !== afterValue;
        });

        if (hasConflict) {
            // 发现冲突，删除快照但不恢复
            set({ experienceValuesSnapshot: undefined });
            return { success: false, reason: 'conflict' as const };
        }

        // 无冲突，执行恢复
        const experienceValues = [...currentValues];
        Object.entries(snapshot.before).forEach(([indexStr, beforeValue]) => {
            const index = parseInt(indexStr);
            experienceValues[index] = beforeValue;
        });

        set((state) => ({
            sheetData: {
                ...state.sheetData,
                experienceValues,
            },
            experienceValuesSnapshot: undefined,
        }));

        return { success: true, reason: 'success' as const };
    },

    // Evasion upgrade snapshot actions
    createEvasionSnapshot: (afterValue) => {
        const state = useSheetStore.getState();
        const currentBreakdown = calculateEvasionBreakdown(state.sheetData);
        set({
            evasionSnapshot: {
                before: currentBreakdown.display || '0',
                after: afterValue,
            },
        });
    },

    restoreEvasionSnapshot: () => {
        const state = useSheetStore.getState();
        const snapshot = state.evasionSnapshot;

        // 没有快照记录
        if (!snapshot) {
            return { success: false, reason: 'no-snapshot' as const };
        }

        const currentEvasion = calculateEvasionBreakdown(state.sheetData).display || '0';

        // 检查冲突：当前值是否与记录的 after 状态一致
        if (currentEvasion !== snapshot.after) {
            // 发现冲突，删除快照但不恢复
            set({ evasionSnapshot: undefined });
            return { success: false, reason: 'conflict' as const };
        }

        // 无冲突，执行恢复
        const restoredManualModifier = convertDisplayedEvasionToManualModifier(state.sheetData, snapshot.before);
        set((state) => ({
            sheetData: {
                ...finalizeSheetData({
                    ...state.sheetData,
                    evasionManualModifier: restoredManualModifier,
                }, state.sheetData),
            },
            evasionSnapshot: undefined,
        }));

        return { success: true, reason: 'success' as const };
    },

    // Handle profession change - auto-fill evasion and max HP at level 1
    handleProfessionChange: (newProfessionRef, newProfessionCard) => {
        const state = useSheetStore.getState();
        const currentLevel = state.sheetData.level;

        // Only handle at level 1 (or empty level which defaults to 1)
        if (currentLevel !== "1" && currentLevel !== "") {
            return;
        }

        // Handle profession deletion
        if (!newProfessionRef || !newProfessionRef.id) {
            const clearedData = finalizeSheetData({
                ...state.sheetData,
                evasionManualModifier: "",
                hpMax: 6,
            }, state.sheetData);

            set(() => ({
                sheetData: clearedData
            }));

            showFadeNotification({
                message: "职业已清空，闪避值和最大生命值回到初始值。",
                type: "info"
            });
            return;
        }

        // Handle profession selection/change
        if (newProfessionCard && newProfessionCard.professionSpecial) {
            const evasion = newProfessionCard.professionSpecial["起始闪避"];
            const hp = newProfessionCard.professionSpecial["起始生命"];

            if (evasion !== undefined && hp !== undefined) {
                const updatedData = finalizeSheetData({
                    ...state.sheetData,
                    evasionManualModifier: "",
                    hpMax: hp,
                }, state.sheetData);

                set(() => ({
                    sheetData: updatedData
                }));

                showFadeNotification({
                    message: `因职业更新，已自动填写闪避值 ${evasion} 和最大生命值 ${hp}`,
                    type: "success"
                });
            }
        }
    },
}));

// Selector functions for better performance
export const useSheetName = () => useSheetStore(state => state.sheetData.name);
export const useSheetLevel = () => useSheetStore(state => state.sheetData.level);
export const useSheetGold = () => useSheetStore(state => state.sheetData.gold);
export const useSheetHope = () => useSheetStore(state => state.sheetData.hope);
export const useSheetArmorBoxes = () => useSheetStore(state => state.sheetData.armorBoxes);
export const useSheetProficiency = () => useSheetStore(state => state.sheetData.proficiency);
export const useSheetHP = () => useSheetStore(state => state.sheetData.hp);
export const useSheetExperience = () => useSheetStore(state => state.sheetData.experience);

export function useSheetFields<Key extends keyof SheetData>(...keys: Key[]): Pick<SheetData, Key> {
    return useSheetStore(useShallow(state => {
        const fields = {} as Pick<SheetData, Key>;
        for (const key of keys) fields[key] = state.sheetData[key];
        return fields;
    }));
}

export const useSheetEvasionBreakdown = () => useSheetStore(state => getSheetCombatBreakdowns(state.sheetData).evasion);
export const useSheetArmorBreakdown = () => useSheetStore(state => getSheetCombatBreakdowns(state.sheetData).armor);
export const useSheetThresholdBreakdown = () => useSheetStore(state => getSheetCombatBreakdowns(state.sheetData).thresholds);

// Helper function to safely merge data, filtering out undefined values
const safelyMergeData = (defaultData: SheetData, userData: Partial<SheetData>): SheetData => {
    const result = { ...defaultData };

    // Only copy defined values from userData
    Object.keys(userData).forEach(key => {
        const value = userData[key as keyof SheetData];
        if (value !== undefined) {
            (result as any)[key] = value;
        }
    });

    return result;
};

// Safe data selector with default values - using a memoized approach
let cachedSafeData: SheetData | null = null;
let lastSheetData: SheetData | null = null;

export const useSafeSheetData = () => useSheetStore(state => {
    // Only recalculate if sheetData has changed
    if (state.sheetData !== lastSheetData) {
        lastSheetData = state.sheetData;
        cachedSafeData = safelyMergeData(defaultSheetData, state.sheetData);
    }
    return cachedSafeData!;
});
export const useSheetAttributes = () => useSheetStore(useShallow(state => ({
    agility: state.sheetData.agility,
    finesse: state.sheetData.finesse,
    knowledge: state.sheetData.knowledge,
    strength: state.sheetData.strength,
    instinct: state.sheetData.instinct,
    presence: state.sheetData.presence,
})));

// Card-specific selectors
export const useSheetCards = () => useSheetStore(state => state.sheetData.cards);
export const useSheetInventoryCards = () => useSheetStore(state => state.sheetData.inventory_cards);

export const useCardActions = () => useSheetStore(useShallow((state) => ({
    deleteCard: state.deleteCard,
    moveCard: state.moveCard,
    updateCard: state.updateCard,
})));
