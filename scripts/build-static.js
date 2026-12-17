#!/usr/bin/env node

const checkStaticOutput = require("./check-static-output")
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
  run(process.execPath, [path.join(__dirname, "extract-css.js")])
  checkStaticOutput()
}

buildStatic()
