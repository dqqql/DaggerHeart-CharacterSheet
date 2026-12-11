import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const root = fileURLToPath(new URL("..", import.meta.url))
const require = createRequire(import.meta.url)
const compiled = new Map()

// Use the same converters as runtime imports without running the app or Vitest.
function loadConverterModule(file) {
  if (compiled.has(file)) return compiled.get(file).exports

  const module = { exports: {} }
  compiled.set(file, module)
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  })
  const load = specifier => {
    if (specifier.startsWith("@/")) {
      return loadConverterModule(path.join(root, specifier.slice(2) + ".ts"))
    }
    if (specifier.startsWith(".")) {
      return loadConverterModule(path.resolve(path.dirname(file), specifier + ".ts"))
    }
    return require(specifier)
  }
  new Function("exports", "require", "module", outputText)(module.exports, load, module)
  return module.exports
}

function writeJson(relativePath, value) {
  const file = path.join(root, relativePath)
  const content = JSON.stringify(value) + "\n"
  try {
    if (readFileSync(file, "utf8") === content) return
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  writeFileSync(file, content, "utf8")
}

const raw = require("../data/cards/builtin-base.json")
const types = ["profession", "ancestry", "community", "subclass", "domain", "variant"]
const daggerheartCards = types.flatMap(type => {
  const converter = loadConverterModule(path.join(root, `card/${type}-card/convert.ts`))[`${type}CardConverter`]
  return (raw[type] ?? []).map(card => {
    if (!card.id) throw new Error(`Missing builtin ID for Daggerheart ${type} card`)
    return { ...converter.toStandard(card), ruleset: "daggerheart" }
  })
})
const rhodesCards = require("../data/rhodes-island/cards.json")

const allIds = new Set()
const summaries = {}
for (const [ruleSetId, cards] of [["daggerheart", daggerheartCards], ["rhodes-island", rhodesCards]]) {
  const cardIdsByType = Object.create(null)
  for (const card of cards) {
    if (!card.id || allIds.has(card.id) || card.ruleset !== ruleSetId || !card.type || !card.standarized) {
      throw new Error(`Invalid or duplicate builtin card ${card.id} for ${ruleSetId}`)
    }
    allIds.add(card.id)
    ;(cardIdsByType[card.type] ??= []).push(card.id)
  }
  summaries[ruleSetId] = {
    cardCount: cards.length,
    cardTypes: Object.keys(cardIdsByType),
    size: JSON.stringify(cards).length,
  }
  writeJson(`data/cards/builtin-${ruleSetId}.compiled.json`, {
    schemaVersion: 1,
    ruleSetId,
    cards,
    cardIdsByType,
    ...summaries[ruleSetId],
  })
}

const { name, version, description, customFieldDefinitions } = raw
writeJson("data/cards/builtin-metadata.json", {
  name, version, description, customFieldDefinitions, summaries,
})

const catalog = require("../data/rhodes-island/catalog.json")
writeJson("data/rhodes-island/rules.compiled.json", {
  schemaVersion: 1,
  professions: catalog.professions.map(({ id, classFeature, hopeFeature }) => ({ id, classFeature, hopeFeature })),
  branches: catalog.branches.map(({ id, professionId, profession, name, stages, modules }) => ({
    id, professionId, profession, name, stages, modules,
  })),
  experiencesByAncestryId: Object.fromEntries(catalog.ancestries.map(({ id, recommendedExperiences }) => (
    [id, recommendedExperiences]
  ))),
})
