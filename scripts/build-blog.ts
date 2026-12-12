// Build the GitHub Pages blog (docs/index.md) from README.md, so the two never drift apart.
//   bun run scripts/build-blog.ts
// The text is copied as is; only links into the repo are rewritten to absolute GitHub URLs,
// because the blog is served from /docs where relative links would break.
// The left-side section menu is in docs/_layouts/default.html: update its links if a heading changes.
import { readFileSync, writeFileSync } from "fs"

const REPO = "https://github.com/mitishraina/memorybench"
const readme = readFileSync("README.md", "utf8")

const body = readme.replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, path: string) => {
  const kind = path.endsWith("/") ? "tree" : "blob"
  return `](${REPO}/${kind}/main/${path})`
})

const header = `---
layout: default
title: "Where Agent Memory Breaks"
description: "A failure study of Supermemory on LongMemEval"
---

<!-- Generated from README.md by scripts/build-blog.ts. Edit README.md, then rebuild. -->

`
writeFileSync("docs/index.md", header + body)
console.log("Wrote docs/index.md")
