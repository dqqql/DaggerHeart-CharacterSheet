#!/usr/bin/env node

const assert = require("node:assert/strict")
const fs = require("fs")
const path = require("path")
const { spawnSync } = require("child_process")

const rootDir = path.resolve(__dirname, "..")
const outDir = path.join(rootDir, "out")
const nextCli = path.join(
  rootDir,
  "node_modules",
  "next",
  "dist",
  "bin",
  "next",
)

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: "inherit",
  })

  if (result.error) {
    throw result.error
  }

  if (result.status !== 0) {
    process.exit(result.status || 1)
  }
}

function removeRootTextFiles() {
  if (!fs.existsSync(outDir)) {
    return
  }

  for (const entry of fs.readdirSync(outDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".txt") && entry.name !== "robots.txt") {
      fs.rmSync(path.join(outDir, entry.name), { force: true })
    }
  }
}

function buildStatic() {
  run(process.execPath, [path.join(__dirname, "precompile-builtin-cards.mjs")])
  run(process.execPath, [path.join(__dirname, "optimize-images.js")])
  run(process.execPath, [nextCli, "build"])
  removeRootTextFiles()
  for (const file of ["index.html", "card-manager.html"]) {
    const html = fs.readFileSync(path.join(outDir, file), "utf8")
    assert(html.includes('src="/_next/'), file + " must load scripts from the site root")
    assert(!html.includes("/DaggerHeart-CharacterSheet/_next/"), file + " uses the old Pages prefix")
  }
  for (const file of ["gm-panel.html", "card-editor.html"]) {
    assert(!fs.existsSync(path.join(outDir, file)), "Retired route: " + file)
  }
  run(process.execPath, [path.join(__dirname, "extract-css.js")])
}

buildStatic()
