import { findPackageConflicts, stagePackageImages, persistPackageChange, cleanupPackageImages, type PackageInstallOptions } from "./package-transaction";
import { isHopeFearBatch } from "../utils/hope-fear-identity";
/**
 * Unified Card Store Actions
 * All business logic and actions for the card system
 */

import {
  UnifiedCardState,
  UnifiedCardActions,
  BatchInfo,
  CustomCardIndex,
  BatchIndexEntry,
  BatchData,
  CustomFieldNamesStore,
  VariantTypesForBatch,
  CustomFieldsForBatch,
  STORAGE_KEYS,
  BUILTIN_BATCH_ID,
  isServer,
  ExtendedStandardCard,
  CardType,
  CardSource,
  ImportData,
  CustomCardStats,
  BatchStats,
  BatchMetadataUpdate,
  BatchActivityLogEntry,
  BatchSourceKind,
  BatchHealthStatus,
  BatchManagementRow,
  BatchDetail,
  createRuleSetTypeKey
} from './store-types';
import type { RuleSetId } from '../../lib/sheet-data';
import { getCardRuleSetId } from '../../lib/ruleset';
import { isVariantCard } from '../card-types';
import { normalizeImportMetadata } from '../import-metadata-normalizer';
import builtinMetadata from '../../data/cards/builtin-metadata.json';
import { CardTypeValidator } from '../type-validators';
import { preprocessVariantFormat } from '../variant-format-preprocessor';
import { createImageServiceActions } from './image-service/actions';

// Type for Zustand's set and get functions
type SetFunction = (partial: Partial<UnifiedCardState> | ((state: UnifiedCardState) => Partial<UnifiedCardState>)) => void;
type GetFunction = () => UnifiedCardState & UnifiedCardActions;

const builtinLoaders = {
  daggerheart: () => import('../../data/cards/builtin-daggerheart.compiled.json'),
  'rhodes-island': () => import('../../data/cards/builtin-rhodes-island.compiled.json'),
} satisfies Record<RuleSetId, () => Promise<unknown>>;
const builtinRuleSets: RuleSetId[] = ['daggerheart', 'rhodes-island'];
const PREINSTALLED_PACKS_KEY = 'p10_preinstalled_packs';
import { HOPE_PACKAGE as HOPE_FEAR_PACK_ID, HOPE_PUBLICATION } from '../market/download'
const HOPE_FEAR_PACK_FILE = '希望与恐惧dhsheet卡包v1.0.json';

function getSeededPackIds(): string[] {
  const stored = localStorage.getItem(PREINSTALLED_PACKS_KEY);
  if (!stored) return [];
  try {
    const ids = JSON.parse(stored);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function markPackSeeded(ids: string[]) {
  localStorage.setItem(PREINSTALLED_PACKS_KEY, JSON.stringify([...new Set([...ids, HOPE_FEAR_PACK_ID])]));
}
const { variantTypes: builtinVariantTypes, ...builtinCustomFields } = builtinMetadata.customFieldDefinitions;

interface BuiltinPayload {
  schemaVersion: number;
  ruleSetId: RuleSetId;
  cards: ExtendedStandardCard[];
  cardIdsByType: Record<string, string[]>;
}

const builtinSummaries = Object.values(builtinMetadata.summaries);
const fullBuiltinSummary = {
  cardCount: builtinSummaries.reduce((total, summary) => total + summary.cardCount, 0),
  cardTypes: [...new Set(builtinSummaries.flatMap(summary => summary.cardTypes))],
  size: builtinSummaries.reduce((total, summary) => total + summary.size - 1, 1),
};

const NORMALIZATION_WARNING_PATTERNS = [
  /^profession\[\d+\]\.名称:/,
  /^profession\[\d+\]\.领域[12]:/,
  /^ancestry\[\d+\]\.种族:/,
  /^community\[\d+\]\.名称:/,
  /^subclass\[\d+\]\.主职:/,
  /^domain\[\d+\]\.领域:/,
  /^variant\[\d+\]\.类型:/,
];

function shouldSuppressValidationWarning(warning: string) {
  return NORMALIZATION_WARNING_PATTERNS.some((pattern) => pattern.test(warning));
}

function mergeImportWarnings(validationWarnings: string[], normalizedWarnings: string[]) {
  return [...new Set([
    ...validationWarnings.filter((warning) => !shouldSuppressValidationWarning(warning)),
    ...normalizedWarnings,
  ])];
}

function dedupeMessages(messages: string[] | undefined) {
  return [...new Set((messages ?? []).filter(Boolean))];
}

function inferSourceKind(fileName: string | undefined, isSystemBatch: boolean | undefined): BatchSourceKind {
  if (isSystemBatch) {
    return 'builtin';
  }

  const normalizedFileName = (fileName ?? '').toLowerCase();
  if (normalizedFileName.endsWith('.json')) {
    return 'json';
  }

  if (normalizedFileName.endsWith('.pbres')) {
    return 'archive';
  }

  return 'unknown';
}

function getHealthStatus(messages: string[] | undefined, loadError?: string): BatchHealthStatus {
  return dedupeMessages([...(messages ?? []), ...(loadError ? [loadError] : [])]).length > 0
    ? 'abnormal'
    : 'normal';
}

function createActivityLogEntry(
  type: BatchActivityLogEntry['type'],
  at: string,
  summary: string
): BatchActivityLogEntry {
  return { type, at, summary };
}

function getDefaultActivityLog(batch: {
  importTime: string;
  cardCount: number;
  healthMessages?: string[];
  activityLog?: BatchActivityLogEntry[];
}) {
  if (batch.activityLog && batch.activityLog.length > 0) {
    return batch.activityLog;
  }

  const summaryParts = [`导入 ${batch.cardCount} 张卡牌`];
  if ((batch.healthMessages?.length ?? 0) > 0) {
    summaryParts.push(`伴随 ${batch.healthMessages!.length} 条提示`);
  }

  return [createActivityLogEntry('imported', batch.importTime, summaryParts.join('，'))];
}

function createBatchIndexEntry(batch: BatchInfo): BatchIndexEntry {
  return {
    packageId: batch.packageId,
    id: batch.id,
    name: batch.name,
    fileName: batch.fileName,
    importTime: batch.importTime,
    version: batch.version,
    cardCount: batch.cardCount,
    cardTypes: batch.cardTypes,
    size: batch.size,
    isSystemBatch: batch.isSystemBatch,
    disabled: batch.disabled,
    lastUpdatedAt: batch.lastUpdatedAt,
    sourceKind: batch.sourceKind,
    healthStatus: batch.healthStatus,
    healthMessages: batch.healthMessages,
    activityLog: batch.activityLog,
    loadError: batch.loadError,
  };
}

function normalizeBatchInfo(batch: BatchInfo): BatchInfo {
  const healthMessages = dedupeMessages([...(batch.healthMessages ?? []), ...(batch.loadError ? [batch.loadError] : [])]);
  const importTime = batch.importTime;
  const lastUpdatedAt = batch.lastUpdatedAt ?? importTime;

  return {
    ...batch,
    lastUpdatedAt,
    sourceKind: batch.sourceKind ?? inferSourceKind(batch.fileName, batch.isSystemBatch),
    healthMessages,
    healthStatus: batch.healthStatus ?? getHealthStatus(healthMessages, batch.loadError),
    activityLog: getDefaultActivityLog({
      importTime,
      cardCount: batch.cardCount,
      healthMessages,
      activityLog: batch.activityLog,
    }),
  };
}

function appendBatchActivityLog(
  existingLog: BatchActivityLogEntry[] | undefined,
  entry: BatchActivityLogEntry
) {
  return [...(existingLog ?? []), entry].sort((a, b) => a.at.localeCompare(b.at));
}

function createBatchPlaceholder(
  batchId: string,
  batchInfo: BatchIndexEntry,
  loadError: string
): BatchInfo {
  const healthMessages = dedupeMessages([...(batchInfo.healthMessages ?? []), loadError]);
  const placeholder = normalizeBatchInfo({
    id: batchId,
    name: batchInfo.name,
    fileName: batchInfo.fileName,
    importTime: batchInfo.importTime,
    lastUpdatedAt: batchInfo.lastUpdatedAt ?? batchInfo.importTime,
    version: batchInfo.version,
    description: undefined,
    author: undefined,
    cardCount: batchInfo.cardCount,
    cardTypes: batchInfo.cardTypes,
    size: batchInfo.size,
    isSystemBatch: batchInfo.isSystemBatch,
    disabled: batchInfo.disabled,
    sourceKind: batchInfo.sourceKind ?? inferSourceKind(batchInfo.fileName, batchInfo.isSystemBatch),
    healthStatus: 'abnormal',
    healthMessages,
    activityLog: batchInfo.activityLog,
    loadError,
    cardIds: [],
    customFieldDefinitions: undefined,
    variantTypes: undefined,
    imageCardIds: undefined,
    imageCount: 0,
    totalImageSize: 0,
  });

  return placeholder;
}

export const createStoreActions = (
  set: SetFunction,
  get: GetFunction,
  getActiveRuleSet: () => RuleSetId | undefined = () => undefined,
): UnifiedCardActions => {
  let initializationPromise: Promise<{ initialized: boolean; migrationResult?: any }> | null = null;
  let initializingRuleSets: readonly RuleSetId[] = [];
  const readyRuleSets = new Set<RuleSetId>();
  const builtinPayloads = new Map<RuleSetId, BuiltinPayload>();
  let customCardsLoaded = false;
  // The baseline belongs to the loaded store, not the start of the latest import.
  let baseline: { index: CustomCardIndex; raw: string | null } | undefined;
  function assertCurrentIndex() {
    if (isServer) return null;
    const actual = localStorage.getItem(STORAGE_KEYS.INDEX);
    // During bootstrap the index can be replaced wholesale. Once initialized,
    // even derived indexes (such as a different rule scope) share the baseline.
    if (baseline && (customCardsLoaded || baseline.index === get().index) && baseline.raw !== actual) {
      throw new Error("卡库已在其他标签页变更，请刷新后重试。");
    }
    return actual;
  }

  function commitIndex(index: CustomCardIndex, batch?: BatchData, retiredId?: string) {
    if (isServer) return;
    const expected = assertCurrentIndex();
    const builtin = index.batches[BUILTIN_BATCH_ID];
    const durable = builtin && builtinPayloads.size > 0 ? {
      ...index, totalCards: index.totalCards - builtin.cardCount + fullBuiltinSummary.cardCount,
      batches: { ...index.batches, [BUILTIN_BATCH_ID]: { ...builtin, ...fullBuiltinSummary } },
    } : index;
    persistPackageChange(durable, expected, batch, retiredId);
    baseline = { index, raw: JSON.stringify(durable) };
    storageSizesLoaded = false;
  }
  let backgroundSetup: ReturnType<typeof setTimeout> | undefined;
  let imageSetupStarted = false;
  const storedBatchSizes = new Map<string, number>();
  let storageSizesLoaded = false;
  let storedIndexSize = 0;
  const byteSize = (value: string) => new TextEncoder().encode(value).length;
  const loadStorageSizes = () => {
    if (storageSizesLoaded || isServer) return;
    storedBatchSizes.clear();
    const index = localStorage.getItem(STORAGE_KEYS.INDEX);
    storedIndexSize = index ? byteSize(index) : 0;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(STORAGE_KEYS.BATCH_PREFIX)) {
        const value = localStorage.getItem(key);
        if (value) storedBatchSizes.set(key, byteSize(value));
      }
    }
    storageSizesLoaded = true;
  };
  if (!isServer && typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (!event.key || event.key === STORAGE_KEYS.INDEX || event.key.startsWith(STORAGE_KEYS.BATCH_PREFIX)) {
        storageSizesLoaded = false;
      }
    });
  }

  return ({
  // Image service actions
  ...createImageServiceActions(set as any, get as any),
  // System lifecycle
  initializeSystem: () => {
    const activeRuleSet = getActiveRuleSet();
    const requestedRuleSets = activeRuleSet ? [activeRuleSet] : builtinRuleSets;
    if (initializationPromise) {
      if (requestedRuleSets.every(id => initializingRuleSets.includes(id))) {
        return initializationPromise;
      }
      return initializationPromise.then(() => get().initializeSystem());
    }
    if (requestedRuleSets.every(id => readyRuleSets.has(id))) {
      if (!get().initialized) set({ initialized: true, error: null });
      return Promise.resolve({ initialized: true });
    }

    initializingRuleSets = requestedRuleSets;
    set({ initialized: false, loading: true, error: null });

    initializationPromise = (async () => {
      try {
        await get()._loadAllCards();
        customCardsLoaded = true;

        get()._recomputeAggregations();
        get()._rebuildCardsByType();
        get()._rebuildSubclassIndex();

        // Import through the normal custom-batch path so the pack remains removable.
        // importCards requires an initialized store; callers still await this promise.
        set({ initialized: true });
        if (!isServer && requestedRuleSets.includes('daggerheart')) {
          const seededIds = getSeededPackIds();
          if (!seededIds.includes(HOPE_FEAR_PACK_ID)) {
            if ([...get().batches.values()].some(batch => !batch.isSystemBatch && isHopeFearBatch(batch))) {
              markPackSeeded(seededIds);
            } else {
              const result = await get().restoreHopeFearPack();
              const savedIndex = localStorage.getItem(STORAGE_KEYS.INDEX);
              const batchIsSaved = !!(result.batchId &&
                localStorage.getItem(`${STORAGE_KEYS.BATCH_PREFIX}${result.batchId}`) &&
                savedIndex && JSON.parse(savedIndex).batches?.[result.batchId]);
              if (result.success && batchIsSaved) {
                markPackSeeded(seededIds);
              } else {
                console.error('[UnifiedCardStore] Failed to preinstall 希望与恐惧:', result.errors);
              }
            }
          }
        }

        requestedRuleSets.forEach(id => readyRuleSets.add(id));
        set({ initialized: true, loading: false, stats: null });
        if (typeof performance !== 'undefined' && !performance.getEntriesByName('card-store-ready', 'mark').length) {
          performance.mark('card-store-ready');
        }

        if (backgroundSetup === undefined) {
          backgroundSetup = setTimeout(() => {
            backgroundSetup = undefined;
            try {
              get()._syncToLocalStorage();
              set({ stats: get()._computeStats() });
              if (!imageSetupStarted) {
                imageSetupStarted = true;
                get()._preprocessCardImages();
                void get().initializeImageService().catch(error => {
                  console.error('[UnifiedCardStore] Image setup failed:', error);
                });
              }
            } catch (error) {
              console.error('[UnifiedCardStore] Background setup failed:', error);
            }
          }, 0);
        }
        return { initialized: true };
      } catch (error) {
        console.error('[UnifiedCardStore] Initialization failed:', error);
        set({
          error: error instanceof Error ? error.message : 'Initialization failed',
          loading: false
        });
        return { initialized: false };
      } finally {
        initializationPromise = null;
        initializingRuleSets = [];
      }
    })();

    return initializationPromise;
  },

  resetSystem: async () => {
    await initializationPromise;
    assertCurrentIndex();
    clearTimeout(backgroundSetup);
    backgroundSetup = undefined;
    imageSetupStarted = false;
    readyRuleSets.clear();
    builtinPayloads.clear();
    customCardsLoaded = false;
    const retiredImages = [...get().batches.values()].flatMap(batch => batch.imageCardIds ?? []);
    // Remove only unused package-scoped images, never a live character image.
    void cleanupPackageImages(retiredImages);

    // Clean up all batch keys from localStorage
    if (typeof window !== 'undefined' && !isServer) {
      try {
        // Get all keys from localStorage
        const keysToRemove: string[] = [];
        for (const key of Object.keys(localStorage)) {
          // Remove all batch data and index
          if (key.startsWith(STORAGE_KEYS.BATCH_PREFIX) || key === STORAGE_KEYS.INDEX || key === PREINSTALLED_PACKS_KEY) {
            keysToRemove.push(key);
          }
        }

        // Remove all identified keys
        keysToRemove.forEach(key => {
          localStorage.removeItem(key);
          storedBatchSizes.delete(key);
          if (key === STORAGE_KEYS.INDEX) storedIndexSize = 0;
          console.log(`[UnifiedCardStore] Removed ${key} from localStorage during system reset`);
        });

        console.log(`[UnifiedCardStore] System reset: removed ${keysToRemove.length} keys from localStorage`);
      } catch (error) {
        console.error('[UnifiedCardStore] Error cleaning localStorage during reset:', error);
      }
    }

    baseline = undefined;
    // Reset in-memory state
    set({
      cards: new Map(),
      batches: new Map(),
      cardsByType: new Map(),
      cardsByRuleSetAndType: new Map(),
      index: {
        batches: {},
        totalCards: 0,
        totalBatches: 0,
        lastUpdate: new Date().toISOString()
      },
      aggregatedCustomFields: null,
      aggregatedVariantTypes: null,
      cacheValid: false,
      initialized: false,
      loading: false,
      error: null,
      stats: null
    });
  },

  // Core data operations
  loadAllCards: () => {
    const state = get();
    const allCards = Array.from(state.cards.values());
    const filteredCards = allCards.filter(card => {
      // Filter out cards from disabled batches
      if (card.batchId) {
        const batch = state.batches.get(card.batchId);
        return !batch?.disabled;
      }
      return true;
    });
    return filteredCards;
  },

  loadCardsByType: (type: CardType) => {
    const state = get();
    // 使用预构建的类型ID Map，性能从 O(n) 提升到 O(m)
    const typeCardIds = state.cardsByType.get(type) || [];

    // 通过ID获取卡牌并筛选禁用批次的卡牌
    return typeCardIds
      .map(cardId => state.cards.get(cardId))
      .filter(card => {
        if (!card) return false;
        if (card.batchId) {
          const batch = state.batches.get(card.batchId);
          return !batch?.disabled;
        }
        return true;
      }) as ExtendedStandardCard[];
  },

  loadCardsByRuleSetAndType: (ruleSetId: RuleSetId, type: CardType) => {
    const state = get();
    const cardIds = state.cardsByRuleSetAndType.get(
      createRuleSetTypeKey(ruleSetId, type),
    ) || [];

    return cardIds
      .map(cardId => state.cards.get(cardId))
      .filter(card => {
        if (!card) return false;
        if (card.batchId) {
          const batch = state.batches.get(card.batchId);
          return !batch?.disabled;
        }
        return true;
      }) as ExtendedStandardCard[];
  },

  getCardById: (cardId: string) => {
    const state = get();
    const card = state.cards.get(cardId);

    // Check if card exists and is not from a disabled batch
    if (!card) return null;

    if (card.batchId) {
      const batch = state.batches.get(card.batchId);
      if (batch?.disabled) return null;
    }

    return card;
  },

  reloadCustomCards: () => {
    // Reload custom cards from localStorage
    get()._loadCustomCardsFromStorage();
    get()._recomputeAggregations();
    get()._rebuildCardsByType();
    get()._rebuildSubclassIndex();
    const newStats = get()._computeStats();
    set({ stats: newStats });
  },

  // Custom card management
  restoreHopeFearPack: async () => {
    const state = get();
    if (!state.initialized) await state.initializeSystem();
    const existing = [...get().batches.values()].find(isHopeFearBatch);
    if (existing) {
      const success = await get().setBatchDisabled(existing.id, false);
      return { batchId: existing.id, success, imported: 0, errors: success ? [] : ["启用失败"] };
    }
    if (typeof window !== 'undefined' && !process.env.VITEST) {
      try {
        const { fetchPackage } = await import('../market/adapter')
        const {data, images, equipment} = await fetchPackage(HOPE_PUBLICATION, 6000)
        const result = await get().importCards(data, HOPE_PUBLICATION+'.pbres', {images, equipment, publicationId: HOPE_PUBLICATION, requireProfessions: true})
        if (result.success) return result
        console.warn(result.errors)
      } catch { console.warn('市场暂不可用，使用本地预装包') }
    }
    const { default: pack } = await import('../../data/cards/preinstalled-hope-fear.json');
    return get().importCards({ ...pack, packageId: HOPE_FEAR_PACK_ID } as ImportData, HOPE_FEAR_PACK_FILE, {publicationId: HOPE_PUBLICATION});
  },

  importCards: async (importData: ImportData, batchName?: string, options?: PackageInstallOptions) => {
    console.log('[UnifiedCardStore] Starting card import...');

    try {
      let state = get();

      // Ensure system is initialized
      if (!state.initialized) {
        const result = await get().initializeSystem();
        if (!result.initialized) {
          throw new Error('Failed to initialize card system');
        }
        state = get();
      }

      // 🎯 预处理新格式：将新的 variants 数组转换为旧的 variantTypes 对象
      if (!importData || typeof importData !== "object" || Array.isArray(importData)) throw new Error("不是有效的卡包对象");
      const processedData = preprocessVariantFormat(importData);

      // Validate import data
      const validation = get()._validateImportData(processedData, 'import_relaxed');
      if (!validation.isValid) {
        return {
          success: false,
          imported: 0,
          errors: validation.errors,
          warnings: validation.warnings,
          batchId: ''
        };
      }

      const builtinKnownDefinitions: Record<string, unknown> = builtinMetadata.customFieldDefinitions;
      const existingCustomFieldDefinitions = get().getAggregatedCustomFields();
      const existingVariantTypes = get().getAggregatedVariantTypes();
      const normalizedMetadata = normalizeImportMetadata(processedData, {
        existingCustomFieldDefinitions: {
          professions: [
            ...new Set([
              ...(Array.isArray(builtinKnownDefinitions.professions) ? builtinKnownDefinitions.professions as string[] : []),
              ...(existingCustomFieldDefinitions.professions ?? []),
            ]),
          ],
          ancestries: [
            ...new Set([
              ...(Array.isArray(builtinKnownDefinitions.ancestries) ? builtinKnownDefinitions.ancestries as string[] : []),
              ...(existingCustomFieldDefinitions.ancestries ?? []),
            ]),
          ],
          communities: [
            ...new Set([
              ...(Array.isArray(builtinKnownDefinitions.communities) ? builtinKnownDefinitions.communities as string[] : []),
              ...(existingCustomFieldDefinitions.communities ?? []),
            ]),
          ],
          domains: [
            ...new Set([
              ...(Array.isArray(builtinKnownDefinitions.domains) ? builtinKnownDefinitions.domains as string[] : []),
              ...(existingCustomFieldDefinitions.domains ?? []),
            ]),
          ],
          variants: [
            ...new Set([
              ...(Array.isArray(builtinKnownDefinitions.variants) ? builtinKnownDefinitions.variants as string[] : []),
              ...(existingCustomFieldDefinitions.variants ?? []),
            ]),
          ],
        },
        existingVariantTypes: {
          ...((builtinKnownDefinitions.variantTypes && typeof builtinKnownDefinitions.variantTypes === 'object')
            ? builtinKnownDefinitions.variantTypes as Record<string, any>
            : {}),
          ...existingVariantTypes,
        },
      });
      const warnings = mergeImportWarnings(validation.warnings, normalizedMetadata.warnings);

      const replacement = options?.replaceBatchId ? state.batches.get(options.replaceBatchId) : undefined;
      if (options?.replaceBatchId && (!replacement || replacement.isSystemBatch
        || (options.replacement && options.replacement !== replacement))) {
        return { success: false, imported: 0, errors: ["待替换的卡包已变更，请重新确认。"], warnings, batchId: "" };
      }

      // Convert import data to standard cards
      const convertResult = await get()._convertImportData(processedData);
      if (!convertResult.success) {
        return {
          success: false,
          imported: 0,
          errors: convertResult.errors || ['Conversion failed'],
          warnings,
          batchId: ''
        };
      }

      if (options?.requireProfessions && processedData.subclass?.length) {
        const professions = new Set(convertResult.cards.filter(c => c.type === CardType.Profession).map(c => c.name))
        for (const card of state.cards.values()) {
          if (card.type !== CardType.Profession || card.ruleset === "rhodes-island") continue
          if (card.batchId && (card.batchId === replacement?.id || state.batches.get(card.batchId)?.disabled)) continue
          professions.add(card.name)
        }
        const missing = processedData.subclass.find(card => card.主职 && !professions.has(card.主职))
        if (missing) return { success: false, imported: 0, errors: ["请先安装并启用职业「" + missing.主职 + "」"], warnings, batchId: "" }
      }
      const batchId = get().generateBatchId();
      const packageId = typeof processedData.packageId === "string" && processedData.packageId.trim()
        ? processedData.packageId.trim() : replacement?.packageId;
      assertCurrentIndex();
      const indexBefore = !isServer ? localStorage.getItem(STORAGE_KEYS.INDEX) : null;
      const check = () => findPackageConflicts(get(), convertResult.cards, packageId, replacement?.id);
      const conflict = check();
      if (conflict.length) return { success: false, imported: 0, errors: conflict, warnings, batchId: "" };

      const imageKeys = await stagePackageImages(batchId, convertResult.cards, options?.images);
      const releaseStaged = () => cleanupPackageImages([...imageKeys.values()], { force: true });
      try {
        const current = get();
        const changedTarget = replacement && current.batches.get(replacement.id) !== replacement;
        if (!isServer && current.index === state.index && localStorage.getItem(STORAGE_KEYS.INDEX) !== indexBefore) {
          return { success: false, imported: 0, errors: ["卡库已在其他标签页变更，请刷新后重试。"], warnings, batchId: "" };
        }
        const errors = changedTarget ? ["待替换的卡包已变更，请重新确认。"] : check();
        if (errors.length) return { success: false, imported: 0, errors, warnings, batchId: "" };

        const importTime = new Date().toISOString();
        const batchInfo = normalizeBatchInfo({
          id: batchId, packageId, publicationId: options?.publicationId, equipment: options?.equipment,
          name: processedData.name || batchName || `Import ${new Date().toLocaleDateString()}`,
          fileName: batchName || "Imported Cards", importTime, lastUpdatedAt: importTime,
          version: processedData.version, description: processedData.description, author: processedData.author,
          cardCount: convertResult.cards.length, cardTypes: [...new Set(convertResult.cards.map(card => card.type))],
          size: JSON.stringify(convertResult.cards).length, isSystemBatch: false, disabled: replacement?.disabled ?? false,
          sourceKind: inferSourceKind(batchName || "Imported Cards", false),
          healthStatus: getHealthStatus(warnings), healthMessages: warnings,
          activityLog: [createActivityLogEntry("imported", importTime, `${replacement ? "更新" : "导入"} ${convertResult.cards.length} 张卡牌`)],
          cardIds: convertResult.cards.map(card => card.id),
          customFieldDefinitions: normalizedMetadata.customFieldDefinitions as CustomFieldsForBatch,
          variantTypes: normalizedMetadata.variantTypes,
          imageCardIds: [...imageKeys.values()], imageCount: imageKeys.size,
          totalImageSize: [...(options?.images?.values() ?? [])].reduce((sum, blob) => sum + blob.size, 0),
        });
        const newBatches = new Map(current.batches);
        const newCards = new Map(current.cards);
        const nextEntries = { ...current.index.batches };
        if (replacement) {
          newBatches.delete(replacement.id);
          delete nextEntries[replacement.id];
          replacement.cardIds.forEach(id => newCards.delete(id));
        }
        newBatches.set(batchId, batchInfo);
        const installedCards = convertResult.cards.map(card => ({
          ...card, packageId, batchId, source: CardSource.CUSTOM, packageImageKey: imageKeys.get(card.id),
          hasLocalImage: imageKeys.has(card.id),
        }));
        installedCards.forEach(card => newCards.set(card.id, card));
        nextEntries[batchId] = createBatchIndexEntry(batchInfo);
        // On a scoped route, the persisted index must still describe both built-in pools.
        const index = { ...current.index, batches: nextEntries, totalCards: newCards.size,
          totalBatches: newBatches.size, lastUpdate: importTime };
        commitIndex(index, { metadata: batchInfo, cards: installedCards,
          customFieldDefinitions: batchInfo.customFieldDefinitions, variantTypes: batchInfo.variantTypes }, replacement?.id);
        set({ batches: newBatches, cards: newCards, index, cacheValid: false });
        if (replacement?.imageCardIds) void cleanupPackageImages(replacement.imageCardIds);
      } finally {
        if (!get().batches.has(batchId)) await releaseStaged();
      }

      // Recompute aggregations
      get()._recomputeAggregations();

      // Rebuild cardsByType map
      get()._rebuildCardsByType();

      // Rebuild subclass count index
      get()._rebuildSubclassIndex();

      // NOTE: 不在这里调用 _preprocessCardImages()，在初始化完成后统一处理

      console.log(`[UnifiedCardStore] Successfully imported ${convertResult.cards.length} cards`);

      return {
        success: true,
        imported: convertResult.cards.length,
        errors: [],
        warnings,
        batchId
      };

    } catch (error) {
      console.error('[UnifiedCardStore] Import failed:', error);
      return {
        success: false,
        imported: 0,
        errors: [error instanceof Error ? error.message : 'Import failed'],
        warnings: [],
        batchId: ''
      };
    }
  },

  removeBatch: (batchId: string) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) return false;
    if (batch.isSystemBatch) {
      console.warn(`[UnifiedCardStore] Refused to remove system batch ${batchId}`);
      return false;
    }

    // Remove batch and its cards
    const newBatches = new Map(state.batches);
    newBatches.delete(batchId);

    const newCards = new Map(state.cards);
    // 通过 cardIds 删除卡牌
    batch.cardIds.forEach(cardId => {
      newCards.delete(cardId);
    });

    // Update index
    const newIndex = { ...state.index, batches: { ...state.index.batches } };
    delete newIndex.batches[batchId];
    newIndex.totalBatches = newBatches.size;
    newIndex.totalCards = newCards.size;
    newIndex.lastUpdate = new Date().toISOString();

    try {
      commitIndex(newIndex, undefined, batchId);
    } catch (error) {
      console.error("[UnifiedCardStore] Could not remove batch", error);
      return false;
    }
    set({ batches: newBatches, cards: newCards, index: newIndex, cacheValid: false });
    if (batch.imageCardIds) void cleanupPackageImages(batch.imageCardIds);

    // Rebuild cardsByType map after removing cards
    get()._rebuildCardsByType();

    // Rebuild subclass count index
    get()._rebuildSubclassIndex();

    return true;
  },

  clearAllCustomCards: async () => {
    const state = get();
    const newBatches = new Map();
    const newCards = new Map();

    // Keep only builtin batch
    const builtinBatch = state.batches.get(BUILTIN_BATCH_ID);
    if (builtinBatch) {
      newBatches.set(BUILTIN_BATCH_ID, builtinBatch);
      // 通过 cardIds 保留内置卡牌
      builtinBatch.cardIds.forEach(cardId => {
        const card = state.cards.get(cardId);
        if (card) {
          newCards.set(cardId, card);
        }
      });
    }

    const newIndex: CustomCardIndex = {
      batches: builtinBatch ? {
        [BUILTIN_BATCH_ID]: createBatchIndexEntry(normalizeBatchInfo(builtinBatch))
      } : {},
      totalCards: newCards.size,
      totalBatches: newBatches.size,
      lastUpdate: new Date().toISOString()
    };

    commitIndex(newIndex);
    set({ batches: newBatches, cards: newCards, index: newIndex, cacheValid: false });
    if (!isServer) for (const id of state.batches.keys()) {
      if (id !== BUILTIN_BATCH_ID) localStorage.removeItem(STORAGE_KEYS.BATCH_PREFIX + id);
    }
    void cleanupPackageImages([...state.batches.values()].flatMap(batch => batch.imageCardIds ?? []));
    get()._rebuildCardsByType();
  },

  getAllBatches: () => {
    const state = get();
    return Array.from(state.batches.entries()).map(([id, batch]) => ({
      id,
      name: batch.name,
      fileName: batch.fileName,
      importTime: batch.importTime,
      lastUpdatedAt: batch.lastUpdatedAt ?? batch.importTime,
      cardCount: batch.cardCount,
      cardTypes: batch.cardTypes,
      storageSize: batch.size,
      isSystemBatch: batch.isSystemBatch || false,
      disabled: batch.disabled || false,
      sourceKind: batch.sourceKind ?? inferSourceKind(batch.fileName, batch.isSystemBatch),
      healthStatus: batch.healthStatus ?? getHealthStatus(batch.healthMessages, batch.loadError),
      healthMessages: batch.healthMessages ?? [],
      loadError: batch.loadError
    } as BatchStats & { id: string; name: string; fileName: string; isSystemBatch: boolean; disabled: boolean }));
  },

  // Aggregated data with smart caching
  getAggregatedCustomFields: () => {
    const state = get();

    if (state.cacheValid && state.aggregatedCustomFields) {
      return state.aggregatedCustomFields;
    }

    get()._recomputeAggregations();
    return get().aggregatedCustomFields || {};
  },

  getAggregatedVariantTypes: () => {
    const state = get();

    if (state.cacheValid && state.aggregatedVariantTypes) {
      return state.aggregatedVariantTypes;
    }

    get()._recomputeAggregations();
    return get().aggregatedVariantTypes || {};
  },

  // Storage management
  getStorageInfo: () => {
    const stats = get().calculateStorageUsage();
    const totalSpace = stats.totalSize + stats.availableSpace;
    const usagePercent = totalSpace > 0 ? (stats.totalSize / totalSpace) * 100 : 0;

    return {
      used: (stats.totalSize / (1024 * 1024)).toFixed(2) + ' MB',
      available: (stats.availableSpace / (1024 * 1024)).toFixed(2) + ' MB',
      total: (totalSpace / (1024 * 1024)).toFixed(2) + ' MB',
      percentage: usagePercent,
      usagePercent: usagePercent  // Add for compatibility
    };
  },

  getStats: () => {
    const state = get();
    return state.stats || (() => {
      const newStats = get()._computeStats();
      set({ stats: newStats });
      return newStats;
    })();
  },

  calculateStorageUsage: () => {
    // Return default values on server-side
    if (isServer) {
      return {
        totalSize: 0,
        indexSize: 0,
        batchesSize: 0,
        configSize: 0,
        availableSpace: get().config.maxStorageSize
      };
    }

    try {
      loadStorageSizes();
      const indexSize = storedIndexSize;
      const batchesSize = [...storedBatchSizes.values()].reduce((sum, size) => sum + size, 0);
      const totalSize = indexSize + batchesSize;

      const maxSize = get().config.maxStorageSize;
      const availableSpace = Math.max(0, maxSize - totalSize);

      return {
        totalSize,
        indexSize,
        batchesSize,
        configSize: 0,
        availableSpace
      };
    } catch (error) {
      console.error('[UnifiedCardStore] Error calculating storage usage:', error);
      return {
        totalSize: 0,
        indexSize: 0,
        batchesSize: 0,
        configSize: 0,
        availableSpace: get().config.maxStorageSize
      };
    }
  },

  checkStorageSpace: (requiredSize: number) => {
    const stats = get().calculateStorageUsage();
    return stats.availableSpace >= requiredSize;
  },

  // Data integrity (simplified implementations)
  validateIntegrity: () => {
    const state = get();
    const issues: string[] = [];
    const orphanedKeys: string[] = [];
    const missingBatches: string[] = [];
    const corruptedBatches: string[] = [];

    // Basic validation
    if (state.cards.size !== state.index.totalCards) {
      issues.push(`Card count mismatch: ${state.cards.size} vs ${state.index.totalCards}`);
    }

    if (state.batches.size !== state.index.totalBatches) {
      issues.push(`Batch count mismatch: ${state.batches.size} vs ${state.index.totalBatches}`);
    }

    // Check for orphaned batch keys in localStorage
    if (typeof window !== 'undefined' && !isServer) {
      try {
        const indexBatchIds = new Set(Object.keys(state.index.batches));
        
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith(STORAGE_KEYS.BATCH_PREFIX)) {
            const batchId = key.replace(STORAGE_KEYS.BATCH_PREFIX, '');
            
            // Check if this batch is not in the index (orphaned)
            if (!indexBatchIds.has(batchId)) {
              orphanedKeys.push(key);
              issues.push(`Orphaned batch found in localStorage: ${batchId}`);
            }
          }
        }

        // Check for missing batches (in index but not in localStorage)
        for (const batchId of indexBatchIds) {
          if (batchId === BUILTIN_BATCH_ID) continue; // Skip builtin batch check
          
          const key = `${STORAGE_KEYS.BATCH_PREFIX}${batchId}`;
          if (!localStorage.getItem(key)) {
            missingBatches.push(batchId);
            issues.push(`Batch in index but missing from localStorage: ${batchId}`);
          }
        }

        // Check for corrupted batches (exists but can't be parsed)
        for (const batchId of indexBatchIds) {
          if (batchId === BUILTIN_BATCH_ID) continue; // Skip builtin batch check
          
          const key = `${STORAGE_KEYS.BATCH_PREFIX}${batchId}`;
          const dataStr = localStorage.getItem(key);
          if (dataStr) {
            try {
              JSON.parse(dataStr);
            } catch {
              corruptedBatches.push(batchId);
              issues.push(`Corrupted batch data in localStorage: ${batchId}`);
            }
          }
        }
      } catch (error) {
        issues.push(`Failed to validate localStorage integrity: ${error}`);
      }
    }

    return {
      isValid: issues.length === 0 && orphanedKeys.length === 0 && missingBatches.length === 0 && corruptedBatches.length === 0,
      issues,
      orphanedKeys,
      missingBatches,
      corruptedBatches
    };
  },

  cleanupOrphanedData: () => {
    const removedKeys: string[] = [];
    const errors: string[] = [];
    let freedSpace = 0;

    if (typeof window === 'undefined' || isServer) {
      return { removedKeys, errors, freedSpace };
    }

    try {
      // Get current index to know which batches are valid
      const indexStr = localStorage.getItem(STORAGE_KEYS.INDEX);
      const index: CustomCardIndex = indexStr ? JSON.parse(indexStr) : { batches: {} };
      const validBatchIds = new Set(Object.keys(index.batches));

      // Scan localStorage for orphaned batch keys
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(STORAGE_KEYS.BATCH_PREFIX)) {
          const batchId = key.replace(STORAGE_KEYS.BATCH_PREFIX, '');
          
          // Check if this batch is not in the index (orphaned)
          if (!validBatchIds.has(batchId)) {
            try {
              // Calculate size before removal
              const dataStr = localStorage.getItem(key);
              if (dataStr) {
                freedSpace += new Blob([dataStr]).size;
              }
              
              // Remove orphaned batch
              localStorage.removeItem(key);
              storedBatchSizes.delete(key);
              removedKeys.push(key);
              console.log(`[UnifiedCardStore] Cleaned up orphaned batch: ${batchId}`);
            } catch (error) {
              const errorMsg = `Failed to remove orphaned batch ${batchId}: ${error}`;
              errors.push(errorMsg);
              console.error(`[UnifiedCardStore] ${errorMsg}`);
            }
          }
        }
      }

      if (removedKeys.length > 0) {
        console.log(`[UnifiedCardStore] Cleanup completed: removed ${removedKeys.length} orphaned keys, freed ${freedSpace} bytes`);
      } else {
        console.log('[UnifiedCardStore] No orphaned data found during cleanup');
      }
    } catch (error) {
      const errorMsg = `Cleanup failed: ${error instanceof Error ? error.message : String(error)}`;
      errors.push(errorMsg);
      console.error(`[UnifiedCardStore] ${errorMsg}`);
    }

    return {
      removedKeys,
      errors,
      freedSpace
    };
  },

  // Batch operations
  updateBatchCustomFields: (batchId: string, definitions: CustomFieldsForBatch) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) return;
    const timestamp = new Date().toISOString();

    const updatedBatch = normalizeBatchInfo({
      ...batch,
      customFieldDefinitions: definitions,
      lastUpdatedAt: timestamp,
      activityLog: appendBatchActivityLog(
        batch.activityLog,
        createActivityLogEntry('config_changed', timestamp, '更新了自定义字段配置')
      ),
    });

    const newBatches = new Map(state.batches);
    newBatches.set(batchId, updatedBatch);
    const newIndex = { ...state.index };
    if (newIndex.batches[batchId]) {
      newIndex.batches[batchId] = createBatchIndexEntry(updatedBatch);
    }

    set({
      batches: newBatches,
      index: newIndex,
      cacheValid: false
    });

    get()._syncToLocalStorage();
  },

  updateBatchVariantTypes: (batchId: string, types: VariantTypesForBatch) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) return;
    const timestamp = new Date().toISOString();

    const updatedBatch = normalizeBatchInfo({
      ...batch,
      variantTypes: types,
      lastUpdatedAt: timestamp,
      activityLog: appendBatchActivityLog(
        batch.activityLog,
        createActivityLogEntry('config_changed', timestamp, '更新了变体类型配置')
      ),
    });

    const newBatches = new Map(state.batches);
    newBatches.set(batchId, updatedBatch);
    const newIndex = { ...state.index };
    if (newIndex.batches[batchId]) {
      newIndex.batches[batchId] = createBatchIndexEntry(updatedBatch);
    }

    set({
      batches: newBatches,
      index: newIndex,
      cacheValid: false
    });

    get()._syncToLocalStorage();
  },

  updateBatchMetadata: (batchId: string, updates: BatchMetadataUpdate) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) return;

    const updatedBatch = normalizeBatchInfo({
      ...batch,
      ...updates,
      healthMessages: updates.healthMessages ? dedupeMessages(updates.healthMessages) : batch.healthMessages,
    });

    const newBatches = new Map(state.batches);
    newBatches.set(batchId, updatedBatch);

    const newIndex = { ...state.index };
    if (newIndex.batches[batchId]) {
      newIndex.batches[batchId] = createBatchIndexEntry(updatedBatch);
    }

    set({
      batches: newBatches,
      index: newIndex,
      cacheValid: false
    });

    get()._syncToLocalStorage();
  },

  setBatchDisabled: async (batchId: string, disabled: boolean) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) {
      console.log(`[UnifiedCardStore] setBatchDisabled: batch ${batchId} not found`);
      return false;
    }

    const oldDisabled = batch.disabled || false;
    if (oldDisabled === disabled) {
      return true;
    }

    const timestamp = new Date().toISOString();

    const updatedBatch = normalizeBatchInfo({
      ...batch,
      disabled,
      lastUpdatedAt: timestamp,
      activityLog: appendBatchActivityLog(
        batch.activityLog,
        createActivityLogEntry(
          disabled ? 'disabled' : 'enabled',
          timestamp,
          disabled ? '批次已停用' : '批次已启用'
        )
      ),
    });

    const newBatches = new Map(state.batches);
    newBatches.set(batchId, updatedBatch);

    const newIndex = { ...state.index, lastUpdate: timestamp,
      batches: { ...state.index.batches, [batchId]: createBatchIndexEntry(updatedBatch) } };
    try {
      commitIndex(newIndex);
    } catch (error) {
      console.error("卡包状态未保存", error);
      return false;
    }
    set({ batches: newBatches, index: newIndex, cacheValid: false });

    // Rebuild subclass count index after toggling batch
    get()._rebuildSubclassIndex();

    // Note: Old card-store cache reset is no longer needed with unified system
    // Cards are automatically updated through the unified store

    return true;
  },

  toggleBatchDisabled: async (batchId: string) => {
    const batch = get().batches.get(batchId);
    if (!batch) {
      console.log(`[UnifiedCardStore] toggleBatchDisabled: batch ${batchId} not found`);
      return false;
    }

    return get().setBatchDisabled(batchId, !(batch.disabled || false));
  },

  removeBatches: (batchIds: string[]) => {
    const removableBatchIds = [...new Set(batchIds)].filter((batchId) => {
      const batch = get().batches.get(batchId);
      return !!batch && !batch.isSystemBatch;
    });

    if (removableBatchIds.length === 0) {
      return false;
    }

    let removedAny = false;
    removableBatchIds.forEach((batchId) => {
      removedAny = get().removeBatch(batchId) || removedAny;
    });

    return removedAny;
  },

  getBatchDisabledStatus: (batchId: string) => {
    const batch = get().batches.get(batchId);
    return batch?.disabled || false;
  },

  getBatchManagementRows: () => {
    const state = get();
    loadStorageSizes();

    return Array.from(state.batches.values()).map((batch): BatchManagementRow => {
      const normalizedBatch = normalizeBatchInfo(batch);

      return {
        id: normalizedBatch.id,
        name: normalizedBatch.name,
        fileName: normalizedBatch.fileName,
        importTime: normalizedBatch.importTime,
        lastUpdatedAt: normalizedBatch.lastUpdatedAt ?? normalizedBatch.importTime,
        cardCount: normalizedBatch.cardCount,
        cardTypes: normalizedBatch.cardTypes,
        storageSize: normalizedBatch.isSystemBatch
          ? normalizedBatch.size
          : storedBatchSizes.get(`${STORAGE_KEYS.BATCH_PREFIX}${normalizedBatch.id}`) ?? normalizedBatch.size,
        isSystemBatch: normalizedBatch.isSystemBatch ?? false,
        disabled: normalizedBatch.disabled ?? false,
        sourceKind: normalizedBatch.sourceKind ?? inferSourceKind(normalizedBatch.fileName, normalizedBatch.isSystemBatch),
        healthStatus: normalizedBatch.healthStatus ?? getHealthStatus(normalizedBatch.healthMessages, normalizedBatch.loadError),
        healthMessages: normalizedBatch.healthMessages ?? [],
        description: normalizedBatch.description,
        author: normalizedBatch.author,
        imageCount: normalizedBatch.imageCount ?? 0,
        totalImageSize: normalizedBatch.totalImageSize ?? 0,
        loadError: normalizedBatch.loadError,
        activityLog: normalizedBatch.activityLog ?? [],
        hasCustomFields: Object.values(normalizedBatch.customFieldDefinitions ?? {}).some((values) => values.length > 0),
        hasVariantTypes: Object.keys(normalizedBatch.variantTypes ?? {}).length > 0,
      };
    });
  },

  getBatchDetail: (batchId: string) => {
    const state = get();
    const batch = state.batches.get(batchId);
    if (!batch) {
      return null;
    }

    const normalizedBatch = normalizeBatchInfo(batch);
    const previewCards = normalizedBatch.cardIds
      .map((cardId) => state.cards.get(cardId))
      .filter((card): card is ExtendedStandardCard => !!card)
      .slice(0, 5);

    return {
      ...get().getBatchManagementRows().find((row) => row.id === batchId)!,
      cardIds: [...normalizedBatch.cardIds],
      previewCards,
    } satisfies BatchDetail;
  },


  // Utilities
  getBatchName: (batchId: string) => {
    const batch = get().batches.get(batchId);
    return batch?.name || null;
  },

  generateBatchId: () => {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 7);
    return `batch_${timestamp}_${random}`;
  },

  invalidateCache: () => {
    set({ cacheValid: false });
  },

  // Image URL preprocessing
  _preprocessCardImages: () => {
    const state = get();
    const updatedCards = new Map(state.cards);
    let processedCount = 0;

    for (const [cardId, card] of state.cards) {
      // SRD mode removes builtin static card art from the default bundle.
      if (card.source === CardSource.BUILTIN) {
        continue;
      }

      // 跳过已有图片URL的卡牌
      if (card.imageUrl) continue;

      const inferredUrl = get()._inferCardImageUrl(card);
      if (inferredUrl) {
        updatedCards.set(cardId, { ...card, imageUrl: inferredUrl });
        processedCount++;
      } else {
        console.log(`[UnifiedCardStore] 无法为卡牌 "${card.name}" (ID: ${cardId}) 推断图片路径`);
      }
    }

    if (processedCount > 0) {
      console.log(`[UnifiedCardStore] Preprocessed ${processedCount} card images`);
      set({ cards: updatedCards });
    }
  },

  _inferCardImageUrl: (card: ExtendedStandardCard): string | null => {
    try {
      if (card.source === CardSource.BUILTIN) {
        return null;
      }

      // 获取batch名称
      let batchName: string | null = null;

      // 如果已经有 batchName，直接使用
      if (card.batchName && typeof card.batchName === 'string') {
        batchName = card.batchName;
      }
      // 如果没有 batchName 但有 batchId，通过 getBatchName 获取名称
      else if (card.batchId && typeof card.batchId === 'string') {
        const batch = get().batches.get(card.batchId);
        batchName = batch?.name || null;
      }

      // 如果获取不到 batchName，就直接返回 null
      if (!batchName) {
        return null;
      }

      // 获取卡片类型
      const cardType = card.type?.toLowerCase() || 'unknown';

      // 获取卡片名称，转换为适合文件名的格式
      let cardName: string;
      if (cardType === 'ancestry' && card.class) {
        cardName = card.class.toLowerCase()
          .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')  // 移除特殊字符，保留中文
          .replace(/\s+/g, '');
      } else {
        cardName = card.name?.toLowerCase()
          .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')  // 移除特殊字符，保留中文
          .replace(/\s+/g, '') || 'unknown';
      }

      // 构建推断的图片路径
      const inferredPath = `/${batchName}/${cardType}/${cardName}.webp`;
      // console.log(`[_inferCardImageUrl] "${card.name}" 推断图片路径: ${inferredPath}`);
      return inferredPath;
    } catch (error) {
      console.warn('[_inferCardImageUrl] 推断图片路径失败:', error);
      return null;
    }
  },

  // Internal helpers
  _rebuildCardsByType: () => {
    const state = get();
    const newCardsByType = new Map<CardType, string[]>();
    const newCardsByRuleSetAndType = new Map<string, string[]>();

    // 初始化所有类型的空数组
    Object.values(CardType).forEach(type => {
      newCardsByType.set(type as CardType, []);
    });

    const indexedBuiltinCards = new Set<string>();
    for (const [ruleSetId, payload] of builtinPayloads) {
      for (const [type, ids] of Object.entries(payload.cardIdsByType)) {
        const present = ids.filter(id => state.cards.get(id)?.batchId === BUILTIN_BATCH_ID);
        present.forEach(id => indexedBuiltinCards.add(id));
        const typeIds = newCardsByType.get(type as CardType) ?? [];
        newCardsByType.set(type as CardType, [...typeIds, ...present]);
        newCardsByRuleSetAndType.set(createRuleSetTypeKey(ruleSetId, type as CardType), present);
      }
    }

    // 遍历所有卡牌，按类型分组卡牌ID
    const unindexedCards = state.cards.size === indexedBuiltinCards.size ? [] : state.cards.values();
    for (const card of unindexedCards) {
      if (indexedBuiltinCards.has(card.id)) continue;
      const type = card.type as CardType;
      const typeCardIds = newCardsByType.get(type) || [];
      typeCardIds.push(card.id);
      newCardsByType.set(type, typeCardIds);

      const ruleSetTypeKey = createRuleSetTypeKey(getCardRuleSetId(card), type);
      const ruleSetTypeCardIds = newCardsByRuleSetAndType.get(ruleSetTypeKey) || [];
      ruleSetTypeCardIds.push(card.id);
      newCardsByRuleSetAndType.set(ruleSetTypeKey, ruleSetTypeCardIds);
    }

    set({
      cardsByType: newCardsByType,
      cardsByRuleSetAndType: newCardsByRuleSetAndType,
    });
  },

  _addCardToTypeMap: (card: ExtendedStandardCard) => {
    const state = get();
    const type = card.type as CardType;
    const newCardsByType = new Map(state.cardsByType);
    newCardsByType.set(type, [...(newCardsByType.get(type) || []), card.id]);

    const ruleSetTypeKey = createRuleSetTypeKey(getCardRuleSetId(card), type);
    const newCardsByRuleSetAndType = new Map(state.cardsByRuleSetAndType);
    newCardsByRuleSetAndType.set(ruleSetTypeKey, [
      ...(newCardsByRuleSetAndType.get(ruleSetTypeKey) || []),
      card.id,
    ]);

    set({ cardsByType: newCardsByType, cardsByRuleSetAndType: newCardsByRuleSetAndType });
  },

  _removeCardFromTypeMap: (card: ExtendedStandardCard) => {
    const state = get();
    const type = card.type as CardType;
    const newCardsByType = new Map(state.cardsByType);
    newCardsByType.set(type, (newCardsByType.get(type) || []).filter(id => id !== card.id));

    const ruleSetTypeKey = createRuleSetTypeKey(getCardRuleSetId(card), type);
    const newCardsByRuleSetAndType = new Map(state.cardsByRuleSetAndType);
    newCardsByRuleSetAndType.set(
      ruleSetTypeKey,
      (newCardsByRuleSetAndType.get(ruleSetTypeKey) || []).filter(id => id !== card.id),
    );

    set({ cardsByType: newCardsByType, cardsByRuleSetAndType: newCardsByRuleSetAndType });
  },

  _recomputeAggregations: () => {
    const state = get();

    // Compute aggregated custom fields
    const aggregatedFields: CustomFieldNamesStore = {};
    const aggregatedVariants: VariantTypesForBatch = {};

    for (const batch of state.batches.values()) {
      if (batch.disabled) continue;

      // Aggregate custom fields
      if (batch.customFieldDefinitions) {
        for (const [category, fields] of Object.entries(batch.customFieldDefinitions)) {
          if (!Array.isArray(fields)) continue; // Skip non-array values
          if (!aggregatedFields[category]) {
            aggregatedFields[category] = [];
          }
          aggregatedFields[category].push(...fields);
        }
      }

      // Aggregate variant types
      if (batch.variantTypes) {
        Object.assign(aggregatedVariants, batch.variantTypes);
      }
    }

    // Remove duplicates from custom fields
    for (const category of Object.keys(aggregatedFields)) {
      aggregatedFields[category] = [...new Set(aggregatedFields[category])];
    }

    set({
      aggregatedCustomFields: aggregatedFields,
      aggregatedVariantTypes: aggregatedVariants,
      cacheValid: true
    });
  },

  _rebuildSubclassIndex: () => {
    const state = get();

    // Initialize the index objects
    const cardIndex: Record<string, Record<string, string[]>> = {};
    const levelIndex: Record<string, Record<string, string[]>> = {};

    // 🚀 New: Batch-specific keyword and level indexes
    const batchKeywordIndex: Record<string, Record<string, Set<string>>> = {};
    const batchLevelIndex: Record<string, Record<string, Set<string>>> = {};

    // Iterate through all cards
    for (const card of state.cards.values()) {
      // Skip cards from disabled batches
      if (card.batchId) {
        const batch = state.batches.get(card.batchId);
        if (batch?.disabled) continue;
      }

      let indexKey: string;
      let subclass: string | undefined;

      if (isVariantCard(card)) {
        // For variant cards:
        // - Use variantSpecial.realType as the index key (e.g., "武器", "护甲", "野兽形态")
        // - Use variantSpecial.subCategory as the subclass (e.g., "长剑", "短剑")
        // - For variant types without subclasses (like 野兽形态), use "__no_subclass__" as placeholder
        indexKey = card.variantSpecial?.realType || '';
        subclass = card.variantSpecial?.subCategory || '__no_subclass__';
      } else {
        // For standard cards:
        // - Use card.type as the index key (e.g., "domain", "profession")
        // - Use card.class as the subclass (e.g., "火焰", "Guardian")
        indexKey = card.type;
        subclass = card.class;
      }

      if (!indexKey || !subclass) continue;

      // 🚀 Build card ID index (for O(1) filtering)
      if (!cardIndex[indexKey]) {
        cardIndex[indexKey] = {};
      }
      if (!cardIndex[indexKey][subclass]) {
        cardIndex[indexKey][subclass] = [];
      }
      cardIndex[indexKey][subclass].push(card.id);

      // 🚀 Build level index (for O(1) level filtering)
      if (card.level) {
        if (!levelIndex[indexKey]) {
          levelIndex[indexKey] = {};
        }
        const levelKey = card.level.toString();
        if (!levelIndex[indexKey][levelKey]) {
          levelIndex[indexKey][levelKey] = [];
        }
        levelIndex[indexKey][levelKey].push(card.id);
      }

      // 🚀 New: Record batch-specific keywords and levels
      if (card.batchId) {
        // Record keywords
        if (!batchKeywordIndex[card.batchId]) {
          batchKeywordIndex[card.batchId] = {};
        }
        if (!batchKeywordIndex[card.batchId][indexKey]) {
          batchKeywordIndex[card.batchId][indexKey] = new Set();
        }
        // Add class/keyword (exclude placeholder)
        if (subclass && subclass !== '__no_subclass__') {
          batchKeywordIndex[card.batchId][indexKey].add(subclass);
        }

        // Record levels
        if (card.level) {
          if (!batchLevelIndex[card.batchId]) {
            batchLevelIndex[card.batchId] = {};
          }
          if (!batchLevelIndex[card.batchId][indexKey]) {
            batchLevelIndex[card.batchId][indexKey] = new Set();
          }
          batchLevelIndex[card.batchId][indexKey].add(card.level.toString());
        }
      }
    }

    // 🚀 Convert Sets to Arrays for serialization
    const finalBatchKeywordIndex: Record<string, Record<string, string[]>> = {};
    const finalBatchLevelIndex: Record<string, Record<string, string[]>> = {};

    for (const [batchId, types] of Object.entries(batchKeywordIndex)) {
      finalBatchKeywordIndex[batchId] = {};
      for (const [type, keywords] of Object.entries(types)) {
        finalBatchKeywordIndex[batchId][type] = Array.from(keywords);
      }
    }

    for (const [batchId, types] of Object.entries(batchLevelIndex)) {
      finalBatchLevelIndex[batchId] = {};
      for (const [type, levels] of Object.entries(types)) {
        finalBatchLevelIndex[batchId][type] = Array.from(levels);
      }
    }

    console.log('[UnifiedCardStore] Rebuilt subclass card index - sample:', Object.keys(cardIndex));
    console.log('[UnifiedCardStore] Rebuilt level card index - sample:', Object.keys(levelIndex));
    console.log('[UnifiedCardStore] Rebuilt batch keyword index - sample:', Object.keys(finalBatchKeywordIndex));
    console.log('[UnifiedCardStore] Rebuilt batch level index - sample:', Object.keys(finalBatchLevelIndex));

    set({
      subclassCardIndex: cardIndex,
      levelCardIndex: levelIndex,
      batchKeywordIndex: finalBatchKeywordIndex,
      batchLevelIndex: finalBatchLevelIndex
    });
  },

  _syncToLocalStorage: () => {
    // Skip on server-side
    if (isServer) return;

    const state = get();

    try {
      assertCurrentIndex();
      loadStorageSizes();
      const existingIndex = localStorage.getItem(STORAGE_KEYS.INDEX);
      let nextIndex = state.index;
      const builtin = nextIndex.batches[BUILTIN_BATCH_ID];
      if (builtin && builtinPayloads.size > 0) {
        // The persisted index represents the entire builtin batch in every route.
        nextIndex = {
          ...nextIndex,
          batches: {
            ...nextIndex.batches,
            [BUILTIN_BATCH_ID]: { ...builtin, ...fullBuiltinSummary },
          },
          totalCards: nextIndex.totalCards - builtin.cardCount + fullBuiltinSummary.cardCount,
        };
      }
      if (existingIndex) {
        try {
          const previous = JSON.parse(existingIndex) as CustomCardIndex;
          const withoutTimestamp = (index: CustomCardIndex) => JSON.stringify({
            batches: index.batches, legacyPackages: index.legacyPackages, totalCards: index.totalCards, totalBatches: index.totalBatches
          });
          if (withoutTimestamp(previous) === withoutTimestamp(nextIndex)) nextIndex = previous;
        } catch { /* Replace invalid index. */ }
      }
      const indexPayload = JSON.stringify(nextIndex);
      if (existingIndex !== indexPayload) {
        localStorage.setItem(STORAGE_KEYS.INDEX, indexPayload);
        storedIndexSize = byteSize(indexPayload);
      }

      baseline = { index: state.index, raw: indexPayload };
      // Retire legacy builtin payloads: metadata, including disabled status, lives in the index.
      const builtinKey = `${STORAGE_KEYS.BATCH_PREFIX}${BUILTIN_BATCH_ID}`;
      if (storedBatchSizes.has(builtinKey) || localStorage.getItem(builtinKey) !== null) {
        localStorage.removeItem(builtinKey);
        storedBatchSizes.delete(builtinKey);
      }

      // Save batches individually (maintain compatibility)
      for (const [batchId, batch] of state.batches) {
        if (batchId === BUILTIN_BATCH_ID) continue;
        // 从全局状态中获取卡牌数据
        const batchCards = batch.cardIds.map(cardId => state.cards.get(cardId)).filter(card => card !== undefined);

        const batchData: BatchData = {
          metadata: {
            publicationId: batch.publicationId,
            equipment: batch.equipment,
            id: batch.id,
            name: batch.name,
            fileName: batch.fileName,
            importTime: batch.importTime,
            version: batch.version,
            description: batch.description,
            author: batch.author,
            imageCardIds: batch.imageCardIds,        // ✅ 保存图片ID列表
            imageCount: batch.imageCount,            // ✅ 保存图片数量
            totalImageSize: batch.totalImageSize,    // ✅ 保存图片总大小
            lastUpdatedAt: batch.lastUpdatedAt,
            sourceKind: batch.sourceKind,
            healthStatus: batch.healthStatus,
            healthMessages: batch.healthMessages,
            activityLog: batch.activityLog,
            loadError: batch.loadError,
          },
          cards: batchCards,
          customFieldDefinitions: batch.customFieldDefinitions,
          variantTypes: batch.variantTypes
        };

        const key = `${STORAGE_KEYS.BATCH_PREFIX}${batchId}`;
        const payload = JSON.stringify(batchData);
        if (localStorage.getItem(key) !== payload) {
          localStorage.setItem(key, payload);
          storedBatchSizes.set(key, byteSize(payload));
        }
      }
    } catch (error) {
      console.error('[UnifiedCardStore] Error syncing to localStorage:', error);
    }
  },

  _loadAllCards: async () => {
    await get()._seedBuiltinCards();
    if (!customCardsLoaded) get()._loadCustomCardsFromStorage();
  },

  _loadCustomCardsFromStorage: () => {
    // Skip on server-side
    if (isServer) return;

    console.log('[UnifiedCardStore] Loading custom cards from localStorage...');

    try {
      // Load index
      const indexStr = localStorage.getItem(STORAGE_KEYS.INDEX);
      if (!indexStr) {
        baseline = { index: get().index, raw: null };
        console.log('[UnifiedCardStore] No custom cards index found');
        return;
      }

      const index: CustomCardIndex = JSON.parse(indexStr);
      const state = get();
      const batches = new Map(state.batches); // Preserve existing batches (builtin already loaded)
      const cards = new Map(state.cards); // Preserve existing cards (builtin already loaded)

      let customBatchCount = 0;
      let customCardCount = 0;

      // Builtin metadata comes from the compiled pack and may be absent from a legacy index.

      const normalizedIndex: CustomCardIndex = {
        ...index,
        batches: { ...index.batches },
      };

      // Load custom batches only (skip builtin which is already loaded)
      for (const batchId of Object.keys(index.batches)) {
        // Skip builtin batch - it's already loaded by _seedBuiltinCards
        if (batchId === BUILTIN_BATCH_ID) {
          console.log('[UnifiedCardStore] Skipping builtin batch - already loaded first');
          continue;
        }

        const batchStr = localStorage.getItem(`${STORAGE_KEYS.BATCH_PREFIX}${batchId}`);
        const batchInfo = normalizedIndex.batches[batchId];

        if (!batchStr) {
          const placeholder = createBatchPlaceholder(batchId, batchInfo, '批次数据缺失，原始卡牌内容无法读取。');
          batches.set(batchId, placeholder);
          normalizedIndex.batches[batchId] = createBatchIndexEntry(placeholder);
          customBatchCount++;
          continue;
        }

        try {
          const batchData: BatchData = JSON.parse(batchStr);
          if (!Array.isArray(batchData.cards)) {
            throw new Error('批次卡牌列表格式无效');
          }

          const batch = normalizeBatchInfo({
            packageId: batchInfo.packageId, publicationId: batchData.metadata.publicationId, equipment: batchData.metadata.equipment,
            id: batchData.metadata.id || batchId,
            name: batchInfo.name,
            fileName: batchInfo.fileName,
            importTime: batchInfo.importTime,
            lastUpdatedAt: batchInfo.lastUpdatedAt ?? batchData.metadata.lastUpdatedAt ?? batchInfo.importTime,
            version: batchData.metadata.version,
            description: batchData.metadata.description,
            author: batchData.metadata.author,
            cardCount: batchInfo.cardCount,
            cardTypes: batchInfo.cardTypes,
            size: batchInfo.size,
            isSystemBatch: batchInfo.isSystemBatch,
            disabled: batchInfo.disabled,
            sourceKind: batchData.metadata.sourceKind ?? batchInfo.sourceKind ?? inferSourceKind(batchInfo.fileName, batchInfo.isSystemBatch),
            healthStatus: batchData.metadata.healthStatus ?? batchInfo.healthStatus,
            healthMessages: batchData.metadata.healthMessages ?? batchInfo.healthMessages ?? [],
            activityLog: batchInfo.activityLog ?? batchData.metadata.activityLog,
            loadError: batchData.metadata.loadError ?? batchInfo.loadError,
            cardIds: batchData.cards.map(card => card.id),
            customFieldDefinitions: batchData.customFieldDefinitions,
            variantTypes: batchData.variantTypes,
            imageCardIds: batchData.metadata.imageCardIds,        // ✅ 读取图片ID列表
            imageCount: batchData.metadata.imageCount ?? 0,       // ✅ 读取图片数量
            totalImageSize: batchData.metadata.totalImageSize ?? 0 // ✅ 读取图片总大小
          });

          batches.set(batchId, batch);
          normalizedIndex.batches[batchId] = createBatchIndexEntry(batch);
          customBatchCount++;

          if (batchInfo.packageId && batchData.cards.some(card => !card.packageId)) {
            normalizedIndex.legacyPackages = { ...normalizedIndex.legacyPackages, [batchId]: batchInfo.packageId };
          }
          // Add cards to the cards map, ensuring they have the correct batchId
          batchData.cards.forEach(card => {
            const cardWithBatchId = {
              ...card,
              batchId: batchId,
              packageId: batchInfo.packageId,
              source: CardSource.CUSTOM // Ensure source is set
            };
            cards.set(card.id, cardWithBatchId);
            customCardCount++;
          });
        } catch (error) {
          const message = error instanceof Error
            ? `批次数据已损坏，无法解析：${error.message}`
            : '批次数据已损坏，无法解析。';
          const placeholder = createBatchPlaceholder(batchId, batchInfo, message);
          batches.set(batchId, placeholder);
          normalizedIndex.batches[batchId] = createBatchIndexEntry(placeholder);
          customBatchCount++;
        }
      }

      const builtin = batches.get(BUILTIN_BATCH_ID);
      if (builtin) normalizedIndex.batches[BUILTIN_BATCH_ID] = createBatchIndexEntry(builtin);
      normalizedIndex.totalCards = cards.size;
      normalizedIndex.totalBatches = batches.size;
      baseline = { index: normalizedIndex, raw: indexStr };
      set({
        index: normalizedIndex,
        batches,
        cards,
        cacheValid: false
      });

      console.log(`[UnifiedCardStore] Loaded ${customBatchCount} custom batches with ${customCardCount} cards`);

    } catch (error) {
      console.error('[UnifiedCardStore] Error loading custom cards from localStorage:', error);
      throw error;
    }
  },


  _seedBuiltinCards: async () => {
    const activeRuleSet = getActiveRuleSet();
    const requested = initializingRuleSets.length > 0
      ? initializingRuleSets
      : activeRuleSet ? [activeRuleSet] : builtinRuleSets;
    const missing = requested.filter(id => !builtinPayloads.has(id));
    if (!missing.length) return;

    const payloads = await Promise.all(missing.map(async id => {
      const { default: data } = await builtinLoaders[id]();
      const payload = data as unknown as BuiltinPayload;
      if (payload.schemaVersion !== 1 || payload.ruleSetId !== id) {
        throw new Error(`Unsupported builtin card payload for ${id}`);
      }
      return payload;
    }));

    let previousEntry = get().index.batches[BUILTIN_BATCH_ID];
    if (!get().batches.has(BUILTIN_BATCH_ID) && !isServer) {
      const storedIndex = localStorage.getItem(STORAGE_KEYS.INDEX);
      if (storedIndex) {
        try {
          previousEntry = (JSON.parse(storedIndex) as CustomCardIndex).batches[BUILTIN_BATCH_ID];
        } catch (error) {
          console.error('[UnifiedCardStore] Error reading builtin batch status:', error);
        }
      }
    }

    await get()._importBuiltinCards(payloads, previousEntry?.disabled, previousEntry);
    for (const payload of payloads) builtinPayloads.set(payload.ruleSetId, payload);
  },


  _computeStats: (): CustomCardStats => {
    const state = get();
    const customCards = Array.from(state.cards.values()).filter(
      card => card.source === CardSource.CUSTOM
    );

    const cardsByType: Record<string, number> = {};
    const cardsByBatch: Record<string, number> = {};

    customCards.forEach(card => {
      cardsByType[card.type] = (cardsByType[card.type] || 0) + 1;
      if (card.batchId) {
        cardsByBatch[card.batchId] = (cardsByBatch[card.batchId] || 0) + 1;
      }
    });

    return {
      totalCards: state.cards.size,
      totalBatches: state.batches.size,
      cardsByType,
      cardsByBatch,
      storageUsed: get().calculateStorageUsage().totalSize
    };
  },


  _importBuiltinCards: async (incoming: BuiltinPayload[], disabled = false, previousEntry?: BatchIndexEntry) => {
    const state = get();
    const payloads = [...builtinPayloads.values(), ...incoming];
    const cardIds = payloads.flatMap(payload => payload.cards.map(card => card.id));
    const loadedSummaries = payloads.map(payload => builtinMetadata.summaries[payload.ruleSetId]);
    const importTime = previousEntry?.importTime ?? new Date().toISOString();
    const batchInfo = normalizeBatchInfo({
      id: BUILTIN_BATCH_ID,
      name: builtinMetadata.name,
      fileName: 'builtin-base.json',
      importTime,
      lastUpdatedAt: previousEntry?.lastUpdatedAt ?? importTime,
      version: builtinMetadata.version,
      description: builtinMetadata.description,
      cardCount: cardIds.length,
      cardTypes: [...new Set(loadedSummaries.flatMap(summary => summary.cardTypes))],
      size: loadedSummaries.reduce((total, summary) => total + summary.size - 1, 1),
      isSystemBatch: true,
      disabled,
      sourceKind: 'builtin',
      healthStatus: previousEntry?.healthStatus,
      healthMessages: previousEntry?.healthMessages,
      activityLog: previousEntry?.activityLog ?? getDefaultActivityLog({
        importTime,
        cardCount: fullBuiltinSummary.cardCount,
        healthMessages: previousEntry?.healthMessages,
      }),
      cardIds,
      customFieldDefinitions: builtinCustomFields,
      variantTypes: builtinVariantTypes as unknown as VariantTypesForBatch,
      imageCount: 0,
      totalImageSize: 0,
    });

    const batches = new Map(state.batches).set(BUILTIN_BATCH_ID, batchInfo);
    const cards = new Map(state.cards);
    for (const payload of incoming) {
      for (const card of payload.cards) {
        if (!cards.has(card.id)) {
          cards.set(card.id, { ...card, batchId: BUILTIN_BATCH_ID, source: CardSource.BUILTIN });
        }
      }
    }

    set({
      batches,
      cards,
      index: {
        batches: { ...state.index.batches, [BUILTIN_BATCH_ID]: createBatchIndexEntry(batchInfo) },
        totalCards: cards.size,
        totalBatches: batches.size,
        lastUpdate: new Date().toISOString(),
      },
      cacheValid: false,
    });
  },

  _convertImportData: async (importData: ImportData) => {
    try {
      const cards: ExtendedStandardCard[] = [];

      // Import converters dynamically to avoid circular dependencies
      const [
        { professionCardConverter }, { ancestryCardConverter }, { communityCardConverter },
        { subclassCardConverter }, { domainCardConverter }, { variantCardConverter }
      ] = await Promise.all([
        import('../profession-card/convert'), import('../ancestry-card/convert'),
        import('../community-card/convert'), import('../subclass-card/convert'),
        import('../domain-card/convert'), import('../variant-card/convert')
      ]);

      // Convert each card type
      if (importData.profession) {
        for (const card of importData.profession) {
          const converted = professionCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      if (importData.ancestry) {
        for (const card of importData.ancestry) {
          const converted = ancestryCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      if (importData.community) {
        for (const card of importData.community) {
          const converted = communityCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      if (importData.subclass) {
        for (const card of importData.subclass) {
          const converted = subclassCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      if (importData.domain) {
        for (const card of importData.domain) {
          const converted = domainCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      if (importData.variant) {
        for (const card of importData.variant) {
          const converted = variantCardConverter.toStandard(card);
          cards.push(converted);
        }
      }

      return {
        success: true,
        cards
      };

    } catch (error) {
      return {
        success: false,
        cards: [],
        errors: [error instanceof Error ? error.message : 'Conversion failed']
      };
    }
  },

  _validateImportData: (importData: ImportData, mode: 'strict' | 'import_relaxed' = 'strict') => {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Basic validation
    if (!importData || typeof importData !== 'object') {
      errors.push('Invalid import data format');
      return { isValid: false, errors, warnings };
    }

    // Check if at least one card type is present
    const cardTypes = ['profession', 'ancestry', 'community', 'subclass', 'domain', 'variant'];
    const hasCards = cardTypes.some(type => {
      const cards = (importData as any)[type];
      return cards && Array.isArray(cards) && cards.length > 0;
    });

    if (!hasCards) {
      errors.push('No valid card data found in import');
    }

    // Use the original validation system for detailed validation
    try {
      // Create validation context from import data (inline implementation to avoid circular dependency)
      const tempCustomFields = importData.customFieldDefinitions ? Object.fromEntries(
        Object.entries(importData.customFieldDefinitions)
          .filter(([key, value]) => Array.isArray(value) && key !== 'variantTypes')
          .map(([key, value]) => [key, value as string[]])
      ) : undefined;

      const tempVariantTypes = importData.customFieldDefinitions?.variantTypes;

      // Merge custom fields (inline implementation)
      const existing = get().getAggregatedCustomFields();
      const builtinFields: CustomFieldNamesStore = {};

      // Get builtin fields
      const builtinCustomFields = builtinMetadata.customFieldDefinitions;
      if (builtinCustomFields) {
        for (const [category, names] of Object.entries(builtinCustomFields)) {
          if (Array.isArray(names) && category !== 'variantTypes') {
            builtinFields[category] = names as string[];
          }
        }
      }

      const mergedCustomFields: CustomFieldNamesStore = { ...builtinFields };
      for (const [category, names] of Object.entries(existing)) {
        if (!mergedCustomFields[category]) {
          mergedCustomFields[category] = [];
        }
        mergedCustomFields[category] = [...new Set([...mergedCustomFields[category], ...names])];
      }

      if (tempCustomFields) {
        for (const [category, names] of Object.entries(tempCustomFields)) {
          if (Array.isArray(names)) {
            if (!mergedCustomFields[category]) {
              mergedCustomFields[category] = [];
            }
            mergedCustomFields[category] = [...new Set([...mergedCustomFields[category], ...names])];
          }
        }
      }

      // Merge variant types (inline implementation)
      const existingVariantTypes = get().getAggregatedVariantTypes();
      const builtinVariantTypes: VariantTypesForBatch = {};
      if (builtinCustomFields?.variantTypes) {
        Object.assign(builtinVariantTypes, builtinCustomFields.variantTypes);
      }
      const mergedVariantTypes = { ...builtinVariantTypes, ...existingVariantTypes };
      if (tempVariantTypes) {
        Object.assign(mergedVariantTypes, tempVariantTypes);
      }

      // Create validation context
      const validationContext = {
        customFields: mergedCustomFields,
        variantTypes: mergedVariantTypes,
        tempBatchId: 'temp_validation'
      };

      // Validate using the original system's validator
      const validationResult = CardTypeValidator.validateImportData(importData, validationContext, { mode });

      validationResult.errors.forEach((error: any) => {
        errors.push(`${error.path}: ${error.message}`);
      });
      validationResult.warnings.forEach((warning: any) => {
        warnings.push(`${warning.path}: ${warning.message}`);
      });
    } catch (error) {
      console.warn('[UnifiedCardStore] Failed to use advanced validation, falling back to basic validation:', error);

      // Fallback: just check for ID field
      cardTypes.forEach(type => {
        const cards = (importData as any)[type];
        if (cards && Array.isArray(cards)) {
          cards.forEach((card: any, index: number) => {
            if (!card.id) {
              errors.push(`${type}[${index}]: Missing card ID`);
            }
          });
        }
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }
  });
};
