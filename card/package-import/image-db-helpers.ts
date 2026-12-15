import { db, ImageRecord, isIndexedDBAvailable } from '@/card/stores/image-service/database';

export interface EditorImageReplacement {
  key: string;
  blob: Blob | File;
}

/**
 * Get image Blob URL from IndexedDB (editorImages table)
 * @param cardId - Card identifier
 * @returns Promise<string | null> - Blob URL or null if not found
 */
export async function getImageUrlFromDB(cardId: string): Promise<string | null> {
  if (!isIndexedDBAvailable()) {
    return null;
  }

  try {
    const record = await db.editorImages.get(cardId);
    if (!record) {
      return null;
    }

    return URL.createObjectURL(record.blob);
  } catch (error) {
    console.error(`[ImageDB] Failed to get image for card ${cardId}:`, error);
    return null;
  }
}
/**
 * Replace all editor images in a single transaction.
 * @param images - Complete next image set for the editor
 * @returns Promise<void>
 */
export async function replaceAllEditorImages(images: EditorImageReplacement[]): Promise<void> {
  if (!isIndexedDBAvailable()) {
    return;
  }

  const records: ImageRecord[] = images.map(({ key, blob }) => ({
    key,
    blob,
    mimeType: blob.type,
    size: blob.size,
    createdAt: Date.now()
  }));

  await db.transaction('rw', db.editorImages, async () => {
    await db.editorImages.clear();

    for (const record of records) {
      await db.editorImages.put(record);
    }
  });
}
