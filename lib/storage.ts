import { BackupCancelled, exportCardImageAttachments } from "@/character/storage/card-image-backup"
import { portableSheet } from "@/character/storage/portable"
import {
  getStandardCardsByTypeAsync,
  CardType, // Import CardType
} from "@/card";
import type { SheetData, SheetCardReference } from "./sheet-data";

// Moved getCardClass to module scope - now async
const getCardClass = async (cardId: string | undefined, cardType: CardType): Promise<string> => {
  if (!cardId) return '()';
  try {
    const cardsOfType = await getStandardCardsByTypeAsync(cardType);
    const card = cardsOfType.find((c) => c.id === cardId);
    // Assuming card.class is a string. If it can be a number, convert to String.
    return card && card.class ? String(card.class) : '()';
  } catch (error) {
    console.error('Error getting card class:', error);
    return '()';
  }
};

export async function exportCharacterData(formData: SheetData): Promise<void> {
  try {
    if (!formData) {
      alert("没有可导出的角色数据");
      return;
    }

    // getCardClass is now defined at module scope and is async

    const name = formData.name || '()';
    // Use ...Ref.id for getting card class - now with await
    const ancestry1Class = await getCardClass(formData.ancestry1Ref?.id, CardType.Ancestry);
    const professionClass = await getCardClass(formData.professionRef?.id, CardType.Profession);
    const ancestry2Class = await getCardClass(formData.ancestry2Ref?.id, CardType.Ancestry);
    const communityClass = await getCardClass(formData.communityRef?.id, CardType.Community);
    const level = formData.level ? String(formData.level) : '()';

    const exportFileDefaultName = `${name}-${professionClass}-${ancestry1Class}-${ancestry2Class}-${communityClass}-LV${level}.json`;

    const dataStr = JSON.stringify(await exportCardImageAttachments(portableSheet(formData)), null, 2);
    const dataUri = URL.createObjectURL(new Blob([dataStr], { type: "application/json" }));

    const linkElement = document.createElement("a");
    linkElement.setAttribute("href", dataUri);
    linkElement.setAttribute("download", exportFileDefaultName);
    linkElement.click();
    setTimeout(() => URL.revokeObjectURL(dataUri), 1000);
  } catch (error) {
    if (error instanceof BackupCancelled) return
    console.error("导出角色数据失败:", error)
    alert("导出角色数据失败")
  }
}

export async function exportCharacterDataForMultiCharacter(data: SheetData): Promise<void> {
  let backup: SheetData
  try {
    backup = await exportCardImageAttachments(portableSheet(data))
  } catch (error) {
    if (error instanceof BackupCancelled) return
    throw error
  }
  const jsonString = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonString], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement("a");
  link.href = url;
  link.download = `${data.name || "character"}_${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  
  URL.revokeObjectURL(url);
}
