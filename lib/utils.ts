import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { StandardCard } from "@/card/card-types";
import { useUnifiedCardStore } from "@/card/stores/unified-card-store";
import { CardSource } from "@/card/card-types";
import { getCardRuleSetId } from "@/lib/ruleset";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getBasePath() {
  // Keep relative image URLs in existing card data and standalone exports.
  return ".";
}

export function navigateToPage(path: "/" | "/card-manager") {
  window.location.href = path;
}

export function getCardImageUrl(
  card: StandardCard | undefined,
  isError: boolean = false
): string {
  const basePath = getBasePath();
  const emptyCardUrl = `${basePath}/image/empty-card.webp`;

  // 如果出错或没有卡片，返回默认图片
  if (isError || !card) {
    return emptyCardUrl;
  }

  // 获取要使用的 imageUrl
  let imageUrl = card.imageUrl;
  
  // 如果当前卡片没有 imageUrl，尝试从 allCards 中查找同 ID 的卡片
  if (/^data:image\/(png|webp|jpeg|gif);base64,/i.test(imageUrl ?? "")) return imageUrl!;
  if (card.editedInSheet && !imageUrl && !card.packageImageKey) return emptyCardUrl;
  if (!imageUrl && card.id && !card.originalCard && !card.packageImageKey) {
    const store = useUnifiedCardStore.getState();
    if (store.initialized) {
      const foundCard = store.getCardById(card.id);
      if (foundCard?.imageUrl) {
        imageUrl = foundCard.imageUrl;
      }
    }
  }

  // 现在 imageUrl 应该已经在加载时预处理过了
  if (!imageUrl) {
    return `${basePath}/image/empty-card.webp`;
  }

  // 检查是否是完整的 HTTP/HTTPS URL
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    // 对于外部 URL，直接返回（但这些 URL 可能无法访问）
    return imageUrl;
  }

  // 确保路径以斜杠开头（用于相对路径）
  const normalizedUrl = imageUrl.startsWith('/') ? imageUrl : '/' + imageUrl;

  // 罗德岛卡图随应用一起发布，不经过原版官方图片包的 /image 路径。
  if (getCardRuleSetId(card) === 'rhodes-island') {
    return `${basePath}${normalizedUrl}`;
  }

  // 返回完整的图片路径
  return `${basePath}/image${normalizedUrl}`;
}

export function getStaticCardImageUrl(card: StandardCard | undefined): string | null {
  if (!card) return null;
  if (card.packageImageKey) return null;
  if (getCardRuleSetId(card) === 'rhodes-island') return getCardImageUrl(card);
  if ((card as StandardCard & { source?: CardSource }).source === CardSource.BUILTIN || card.hasLocalImage) return null;
  return getCardImageUrl(card);
}

/**
 * Get card image URL (async version with IndexedDB support)
 * @param card - Card to get image for
 * @param isError - Whether an error occurred
 * @returns Promise<string> - Image URL or default
 */
export async function getCardImageUrlAsync(
  card: StandardCard | undefined,
  isError: boolean = false,
  onTemporaryUrl?: (url: string) => void
): Promise<string> {
  const basePath = getBasePath();
  const emptyCardUrl = `${basePath}/image/empty-card.webp`;

  // 如果出错或没有卡片，返回默认图片
  if (isError || !card) {
    return emptyCardUrl;
  }

  if (card.packageImageKey) {
    try {
      return await useUnifiedCardStore.getState().getImageUrl(card.packageImageKey) || getCardImageUrl(card);
    } catch {
      return getCardImageUrl(card);
    }
  }
  if (card.editedInSheet && !card.hasLocalImage) return getCardImageUrl(card);

  // 罗德岛内置卡直接使用随应用发布的本地图片。
  if (getCardRuleSetId(card) === 'rhodes-island') {
    return getCardImageUrl(card, false);
  }

  // 原版内置卡优先使用用户导入的官方图片包。
  if ((card as StandardCard & { source?: CardSource }).source === CardSource.BUILTIN && card.id) {
    try {
      const { getOfficialImageUrl } = await import("@/lib/official-image-pack");
      const blobUrl = card.officialImageKey
        ? await getOfficialImageUrl(card.id, card.officialImageKey)
        : await getOfficialImageUrl(card.id);
      if (blobUrl) return blobUrl;
    } catch (error) {
      console.error(`[getCardImageUrlAsync] Failed to load official image:`, error);
    }

    // Avoid probing missing /image/builtin-cards/* assets when the official
    // pack is unavailable or incomplete.
    return emptyCardUrl;
  }

  // Check if card has local image in IndexedDB
  if (card.hasLocalImage && card.id) {
    // Determine which table to query based on batchId
    const extendedCard = card as any;
    if (!extendedCard.batchId) {
      // Editor branch: query editorImages table
      try {
        const { getImageUrlFromDB } = await import('@/card/package-import/image-db-helpers');
        const blobUrl = await getImageUrlFromDB(card.id);
        if (blobUrl) {
          // Editor allocations are caller-owned. Package and official URLs are cached.
          onTemporaryUrl?.(blobUrl)
          return blobUrl
        }
      } catch (error) {
        console.error(`[getCardImageUrlAsync] Failed to load editor image:`, error);
      }
    } else {
      // Real batch branch: query images table via UnifiedStore
      try {
        const store = useUnifiedCardStore.getState();
        if (store.imageService.initialized) {
          const blobUrl = await store.getImageUrl(card.id);
          if (blobUrl) return blobUrl;
        }
      } catch (error) {
        console.error(`[getCardImageUrlAsync] Failed to load batch image:`, error);
      }
    }
  }

  // Fallback to regular imageUrl
  return getCardImageUrl(card, isError);
}
