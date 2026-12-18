import type { StandardCard } from "@/card/card-types"
import { professionCopy } from "@/character/appearance/profession-copy"
import ProfessionDescriptionSection from "./profession-description-section"

export default function SrdProfessionDescription({ card }: { card: StandardCard }) {
  return <ProfessionDescriptionSection description={professionCopy(card).description} />
}
