const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const root = path.resolve(__dirname, "..")
const out = path.join(root, "out")
const read = (file) => fs.readFileSync(file, "utf8")
const required = (file) => assert(fs.statSync(path.join(out, file)).size > 0, file + " is empty")

function checkStaticOutput() {
  const routes = { "index.html": "/", "card-manager.html": "/card-manager" }
  const sitemap = read(path.join(out, "sitemap.xml"))
  for (const [file, route] of Object.entries(routes)) {
    const html = read(path.join(out, file))
    const url = "https://dhsheet.top" + route
    assert(sitemap.includes("<loc>" + url + "</loc>"), "Missing sitemap entry for " + file)
    assert(html.includes('property="og:url" content="' + url + '"'), file + " shares the wrong URL")
    assert(html.includes('rel="canonical" href="' + url + '"'), file + " needs its own canonical URL")
    assert(html.includes('src="/_next/'), file + " must load scripts from the site root")
    assert(!html.includes("/DaggerHeart-CharacterSheet/_next/"), file + " uses the old Pages prefix")
    for (const [, asset] of html.matchAll(/(?:href|src)="(\/_next\/[^"?]+)(?:\?[^"]*)?"/g)) required(asset)
  }
  for (const file of ["gm-panel.html", "card-editor.html"]) {
    assert(!fs.existsSync(path.join(out, file)), "Retired route: " + file)
  }
  const presets = require("../data/character/profession-presets.json")
  for (const id of Object.keys(presets)) {
    required("profession-headers/" + id + ".webp")
    for (const side of [1, 2]) required("print-templates/" + id + "-" + side + ".webp")
  }
  for (const side of [1, 2]) required("print-templates/neutral-" + side + ".webp")
  for (const file of ["export-styles.css", "print-templates/form-ink.woff2", "print-templates/ranger-companion.webp"])
    required(file)
  const dir = path.join(root, "docs/announcements")
  const index = JSON.parse(read(path.join(dir, "index.json")))
  assert.equal(new Set(index.map((item) => item.id)).size, index.length, "Duplicate announcement IDs")
  assert.deepEqual(
    index.map((item) => item.file).sort(),
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".md"))
      .sort(),
  )
  console.log("Verified static routes, assets, print templates and announcements")
}

if (require.main === module) checkStaticOutput()
module.exports = checkStaticOutput
