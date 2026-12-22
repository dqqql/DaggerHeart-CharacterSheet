import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { unzipSync, strFromU8 } from "fflate"

// Only read our pinned release asset at build time. User files always go
// through the capped streaming archive reader in the browser.
const archive = readFileSync(new URL("../data/cards/hope-fear.pbres", import.meta.url))
if (createHash("sha256").update(archive).digest("hex") !== "ab53b0a5bbee725abb3f74fc2d94b6adf8ee48ce0e4fbe4bceedd14ff8db5e59")
  throw new Error("Review Hope & Fear rules and update the pinned release hash")
const effects = JSON.parse(readFileSync(new URL("../data/list/hope-fear-effects.json", import.meta.url), "utf8"))
const files = unzipSync(archive, { filter: file => file.name.endsWith(".json") })
const { package: metadata } = JSON.parse(strFromU8(files["package.json"]))
// Only these records are needed synchronously for saved sheets, even when
// the package has been disabled or removed. The full archive loads lazily.
const resources = []
for (const [path, bytes] of Object.entries(files)) {
  if (path === "package.json") continue
  const { id, template, data } = JSON.parse(strFromU8(bytes))
  if (template.id === "职业" || (["武器", "护甲"].includes(template.id) && Object.hasOwn(effects, data.名称)))
    resources.push({ id, path, template, data, media: {} })
}
export const hopeDefines = {
  __HOPE_PRESETS__: JSON.stringify({ package: metadata, resources }),
}
