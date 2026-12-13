// What the tracking build reads: the feeds as the committed seed holds them (packages/seed/data/
// feeds), and the source-panel tables it checks them against (the register, the backbone and the
// CMS certificates), so a material never disagrees with another panel unseen.
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  FEED_FILES,
  type BackboneTag,
  type CmsCertificate,
  type Feeds,
  type RegisterObject,
  type SeedMeta,
} from "@capitcalc/seed"

export const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../.."
)
const seedDir = join(repoRoot, "packages/seed/data")

function rows<T>(dir: string, file: string): T[] {
  return readFileSync(join(seedDir, dir, `${file}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T)
}

export interface Inputs {
  meta: SeedMeta
  feeds: Feeds
  register: RegisterObject[]
  backbone: BackboneTag[]
  certificates: CmsCertificate[]
}

export function loadInputs(): Inputs {
  return {
    meta: JSON.parse(
      readFileSync(join(seedDir, "meta.json"), "utf8")
    ) as SeedMeta,
    feeds: Object.fromEntries(
      Object.entries(FEED_FILES).map(([key, file]) => [
        key,
        rows("feeds", file),
      ])
    ) as unknown as Feeds,
    register: rows("register", "register_objects"),
    backbone: rows("backbone", "backbone_tags"),
    certificates: rows("cms", "cms_certificates"),
  }
}
