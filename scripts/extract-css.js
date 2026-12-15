#!/usr/bin/env node
// Read only the files published by this export. Next has already bundled JS,
// so generating a TS module here would ship the previous build's styles.
const fs = require("node:fs")
const path = require("node:path")
const assert = require("node:assert/strict")

const out = path.resolve(__dirname, "../out")
const cssDir = path.join(out, "_next/static/css")
const files = fs.readdirSync(cssDir).filter(file => file.endsWith(".css")).sort()
const css = files.map(file => fs.readFileSync(path.join(cssDir, file), "utf8")).join("\n")

for (const selector of [
  "[data-dh-page", "[data-dh-upgrades-panel]", ".dh-profession-editor",
  ".beast-form-sheet", ".rhodes-island-shell",
]) {
  assert(css.includes(selector), "Missing print style: " + selector)
}
assert(!css.includes(".dh-upgrades+div{display:none}"), "Hidden upgrade panel")
fs.writeFileSync(path.join(out, "export-styles.css"), css)
console.log("Export fallback CSS:", files.length, "stylesheets,", Buffer.byteLength(css), "bytes")
