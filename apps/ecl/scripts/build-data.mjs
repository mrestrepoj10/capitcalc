#!/usr/bin/env node
// Builds data/ecl.json, what the ECL's server serves: the JIC model's equipment class library
// and data dictionary at the commit the seed was built from (packages/seed/data/meta.json),
// read through `git show` so a newer jic-model working tree never leaks in, and the class
// applicability of every tag from the committed seed's register objects.
//
// It fails when the class library at that commit is not the file the seed hashed, or when a
// register object's required attributes differ from its class (key, order, label, unit,
// critical): the ECL and the register must say the same thing about every attribute.
//
//   node scripts/build-data.mjs             write data/ecl.json
//   node scripts/build-data.mjs --check     exit 1 if data/ecl.json is not what it would write
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
const here = dirname(fileURLToPath(import.meta.url))
const seed = join(here, "../../../packages/seed/data")
const target = join(here, "../data/ecl.json")

const meta = JSON.parse(readFileSync(join(seed, "meta.json"), "utf8"))
const modelFile = (file) => {
  const text = execFileSync("git", ["-C", MODEL_REPO, "show", `${meta.model.commit}:out/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 })
  const hash = createHash("sha256").update(text).digest("hex")
  if (hash !== meta.files[file]) throw new Error(`${file} at ${meta.model.commit.slice(0, 7)} is not the file the seed was built from`)
  return JSON.parse(text).records
}
const ecl = modelFile("ecl.json")
const dictionary = modelFile("data-dictionary.json")
const objects = readFileSync(join(seed, "register/register_objects.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))

/** The seed's label rule (packages/seed/src/derive.ts labelOf): "DischargePressure_barg" -> "Discharge pressure". */
const labelOf = (property) =>
  property
    .split("_")[0]
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(" ")
    .map((w, i) => (i === 0 ? w : w.toLowerCase()))
    .join(" ")

const dataType = new Map(dictionary.property_sets.flatMap((set) => set.properties.map((p) => [p.name, p.type])))
const versions = new Set(ecl.map((c) => c.ecl_version))
if (versions.size !== 1 || versions.has(undefined)) throw new Error(`class library versions: ${[...versions].join(", ")}`)

// Class applicability: the class the register assigns each tag. A tag with two classes fails.
const tags = {}
const tagCount = new Map()
const failures = []
const classes = new Map(ecl.map((c) => [c.equipment_class, c]))
for (const o of objects) {
  const cls = classes.get(o.equipmentClass)
  if (!cls) {
    failures.push(`${o.tag}: class ${o.equipmentClass} is not in the class library`)
    continue
  }
  const seen = tags[o.tag]
  if (seen && seen[0] !== cls.equipment_class) failures.push(`${o.tag}: classed ${seen[0]} and ${cls.equipment_class}`)
  if (!seen) {
    tags[o.tag] = [cls.equipment_class, o.description]
    tagCount.set(cls.equipment_class, (tagCount.get(cls.equipment_class) ?? 0) + 1)
  }
  const want = cls.required_attributes.map((a) => [a.key, labelOf(a.property), a.unit ?? null, a.critical === true].join("|"))
  const got = o.attributes.filter((a) => a.required).map((a) => [a.key, a.label, a.unit, a.critical].join("|"))
  if (want.join(",") !== got.join(",")) failures.push(`${o.objectId} ${o.tag}: register says ${got.join(",")}; class ${cls.equipment_class} says ${want.join(",")}`)
}
if (failures.length) throw new Error(`the register and the class library disagree:\n${failures.slice(0, 20).join("\n")}`)

const data = {
  notice: "Synthetic demo data, not project data",
  version: [...versions][0],
  source: { model: meta.model.commit, dataDate: meta.model.dataDate },
  classes: ecl.map((c) => ({
    id: c.equipment_class,
    name: c.name,
    discipline: c.discipline,
    codes: c.tag_class_codes,
    itrs: c.itr_count,
    tags: tagCount.get(c.equipment_class) ?? 0,
    attributes: c.required_attributes.map((a) => ({
      key: a.key,
      property: a.property,
      label: labelOf(a.property),
      unit: a.unit ?? null,
      dataType: dataType.get(a.property) ?? null,
      critical: a.critical === true,
      source: a.authoritative_source ?? null,
      basis: a.basis ?? null,
    })),
  })),
  tags,
}

const text = JSON.stringify(data) + "\n"
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== text) {
    console.error("data/ecl.json is stale: run pnpm --filter capitcalc-classes data:build")
    process.exit(1)
  }
  console.log("data/ecl.json is current")
} else {
  writeFileSync(target, text)
  const attributes = data.classes.reduce((n, c) => n + c.attributes.length, 0)
  console.log(`data/ecl.json: ${(text.length / 1e3).toFixed(0)} kB, ${data.version}, ${data.classes.length} classes, ${attributes} required attributes, ${Object.keys(tags).length} tags, model ${meta.model.commit.slice(0, 7)}`)
}
