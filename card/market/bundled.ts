import { readPackage } from "./adapter"
import { HOPE_PACKAGE } from "./download"
import archive from "@/data/cards/hope-fear.pbres?inline"

export async function readBundledHopeFear() {
  const bytes = Uint8Array.from(atob(archive.slice(archive.indexOf(",") + 1)), c => c.charCodeAt(0))
  const pack = await readPackage(new File([bytes], "hope-fear.pbres"))
  if (pack.data.packageId !== HOPE_PACKAGE || !pack.equipment)
    throw Error("内置《希望与恐惧》资源包身份不符")
  return pack
}
