/**
 * Unit tests for the pure parsing / interpretation logic — the medical core
 * that turns raw lab text and genotypes into structured facts. These run with
 * no DB and no network.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBiomarkersFromText, lookupBiomarker } from "../lib/parsers/biomarkers.ts";
import { normalizeUnits } from "../lib/parsers/normalize-units.ts";
import { evaluate, apoeGenotype, type CatalogEntry } from "../lib/dna/catalog.ts";

test("parseBiomarkersFromText extracts labelled lab values with units + ranges", () => {
  const text = [
    "Cholesterol total: 2.15 g/L (1.50 - 2.00)",
    "HDL: 0.55 g/L",
    "LDL 1.40 g/L",
    "Glycemie : 0.98 g/L",
  ].join("\n");
  const bms = parseBiomarkersFromText(text);
  const bySlug = Object.fromEntries(bms.map((b) => [b.slug, b]));

  const ldl = bms.find((b) => b.name === "LDL");
  assert.ok(ldl, "LDL parsed");
  assert.equal(ldl!.value, 1.4);

  const chol = bms.find((b) => b.name === "Cholestérol total");
  assert.ok(chol, "Cholesterol parsed");
  assert.equal(chol!.value, 2.15);
  assert.equal(chol!.refLow, 1.5);
  assert.equal(chol!.refHigh, 2.0);

  assert.ok(bySlug["hdl"] || bms.some((b) => b.name === "HDL"), "HDL parsed");
});

test("parseBiomarkersFromText protects digit-bearing codes (B12, A1c)", () => {
  const bms = parseBiomarkersFromText("Vitamine B12 454 pmol/L\nHbA1c 5.4 %");
  // The classic bug: regex captured "Vitamine B" + value=12. The protected-code
  // pass must recover B12 as the name with its real value.
  const b12 = bms.find((b) => /b12/i.test(b.name) || /b12/i.test(b.slug));
  assert.ok(b12, "B12 recovered as a biomarker, not split into value 12");
  assert.notEqual(b12!.value, 12);
});

test("lookupBiomarker resolves aliases to canonical names", () => {
  assert.equal(lookupBiomarker("glucose")?.name, "Glycémie");
  assert.equal(lookupBiomarker("cholesterol total")?.name, "Cholestérol total");
  assert.equal(lookupBiomarker("ldl-c")?.name, "LDL");
  assert.equal(lookupBiomarker("zzz not a marker"), null);
});

test("normalizeUnits accepts a sane in-range value and rejects garbage", () => {
  const ok = normalizeUnits("ldl", 1.3, "g/L");
  assert.ok(ok, "a normal LDL passes the sanity check");
  assert.equal(typeof ok!.value, "number");

  // Parser garbage (an implausible magnitude) must be rejected, not stored.
  const garbage = normalizeUnits("ldl", 999999, "g/L");
  assert.equal(garbage, null, "absurd value rejected by sanity range");
});

test("normalizeUnits matches units case-insensitively (lowercase g/l, mg/dl)", () => {
  // The real bug: a lab/LLM writes "g/l" (lowercase L), the factor table had
  // "g/L", the miss sent glycémie 0.83 down a wrong inference and got it
  // rejected. These must convert, not reject.
  const glyc = normalizeUnits("glycemie", 0.83, "g/l");
  assert.ok(glyc, "glycémie 0.83 g/l accepted");
  assert.equal(Math.round(glyc!.value), 83, "0.83 g/l → 83 mg/dL");

  const chol = normalizeUnits("cholesterol-total", 1.98, "g/l");
  assert.ok(chol, "cholestérol total 1.98 g/l accepted");
  assert.equal(Math.round(chol!.value), 198, "1.98 g/l → 198 mg/dL");

  const uree = normalizeUnits("uree", 5.8, "mmol/l");
  assert.ok(uree, "urée 5.8 mmol/l accepted");
  assert.ok(uree!.value > 0.2 && uree!.value < 0.5, "5.8 mmol/l → ~0.35 g/L");
});

test("lookupBiomarker resolves panel-wording + dotted abbreviations", () => {
  assert.equal(lookupBiomarker("Clairance de la créatinine")?.name, "DFG (filtration glomérulaire)");
  assert.equal(lookupBiomarker("V.G.M")?.name, "VGM", "dotted abbreviation matches via dot-stripping");
  assert.equal(lookupBiomarker("T.C.M.H")?.name, lookupBiomarker("TCMH")?.name);
  assert.equal(lookupBiomarker("Réserve alcaline")?.name, "Bicarbonates");
  assert.equal(lookupBiomarker("Coefficient de saturation")?.name, "Saturation transferrine");
});

test("evaluate() flags the risk genotype regardless of allele order", () => {
  const entry: CatalogEntry = {
    rsid: "rsTEST", category: "longevity", trait: "t",
    riskGenotypes: ["AC", "CC"], protectiveGenotypes: ["AA"],
    summary: "s", source: "x",
  };
  assert.equal(evaluate(entry, "CC").hasRisk, true);
  assert.equal(evaluate(entry, "CA").hasRisk, true, "CA sorts to AC → still risk");
  assert.equal(evaluate(entry, "AA").hasRisk, false);
  assert.equal(evaluate(entry, "AA").isProtective, true);
  assert.equal(evaluate(entry, "A").hasRisk, false, "single allele is never a match");
});

test("apoeGenotype derives ε haplotype from the two SNPs", () => {
  assert.equal(apoeGenotype("TT", "CC"), "ε3/ε3");
  assert.equal(apoeGenotype("CC", "CC"), "ε4/ε4");
  assert.equal(apoeGenotype(null, "CC"), "unknown");
});

// ---- Raw genome imports (VIT-3) — synthetic fixtures only ----
import path from "node:path";
import os from "node:os";
import { mkdtemp, mkdir, writeFile, utimes, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  detectDnaFormat, looksLikeDna, parseDnaLine, inspectZip, iterate23andMe, latestGenomeFile, type Variant,
} from "../lib/parsers/dna23.ts";

const UPLOADS = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "uploads");
async function collect(fp: string): Promise<Variant[]> {
  const out: Variant[] = [];
  for await (const v of iterate23andMe(fp)) out.push(v);
  return out;
}

test("detectDnaFormat recognises 23andMe, AncestryDNA and MyHeritage heads", () => {
  assert.equal(detectDnaFormat("# This data file generated by 23andMe at: x\n# rsid\tchromosome\tposition\tgenotype\nrs1\t1\t100\tAG"), "23andme");
  assert.equal(detectDnaFormat("#AncestryDNA raw data download\nrsid\tchromosome\tposition\tallele1\tallele2\nrs1\t1\t100\tA\tG"), "ancestrydna");
  assert.equal(detectDnaFormat("# MyHeritage DNA raw data.\nRSID,CHROMOSOME,POSITION,RESULT\n\"rs1\",\"1\",\"100\",\"AG\""), "myheritage");
  assert.equal(detectDnaFormat("RSID,CHROMOSOME,POSITION,RESULT\r\n\"rs1\",\"1\",\"100\",\"AG\""), "myheritage");
  assert.equal(detectDnaFormat("date,steps,rhr\n2026-01-01,8000,55"), null);
});

test("parseDnaLine handles tab, 5-column and quoted CSV lines; skips headers and no-calls", () => {
  assert.deepEqual(parseDnaLine("rs7412\t19\t44908822\tCT"), { rsid: "rs7412", chromosome: "19", position: 44908822, genotype: "CT" });
  assert.deepEqual(parseDnaLine("rs7412\t19\t44908822\tC\tT"), { rsid: "rs7412", chromosome: "19", position: 44908822, genotype: "CT" });
  assert.deepEqual(parseDnaLine('"rs7412","19","44908822","CT"\r'), { rsid: "rs7412", chromosome: "19", position: 44908822, genotype: "CT" });
  assert.equal(parseDnaLine("RSID,CHROMOSOME,POSITION,RESULT"), null);
  assert.equal(parseDnaLine('"rs1","1","10","--"'), null);
  assert.equal(parseDnaLine("rs1\t1\t10\t0\t0"), null);
  assert.equal(parseDnaLine("# comment"), null);
});

test("MyHeritage CSV fixture yields variants (quotes stripped, no-call skipped)", async () => {
  const vs = await collect(path.join(UPLOADS, "MyHeritage_raw_dna_data.csv"));
  assert.equal(vs.length, 40);
  assert.ok(vs.every((v) => /^rs\d+$/.test(v.rsid) && /^[ACGT]{1,2}$/.test(v.genotype)));
});

test("AncestryDNA zip is inspected and its genome streamed as 2-allele diplotypes", async () => {
  const zip = path.join(UPLOADS, "dna-data-2026-01-01.zip");
  const info = await inspectZip(zip);
  assert.equal(info.format, "ancestrydna");
  assert.equal(info.entry, "AncestryDNA.txt");
  const vs = await collect(zip);
  assert.ok(vs.length > 0);
  assert.ok(vs.every((v) => v.genotype.length === 2));
  // 23andMe zip still works
  assert.equal((await inspectZip(path.join(UPLOADS, "genome_Test_v5.zip"))).format, "23andme");
});

test("looksLikeDna flags genetic-looking files without catching plain notes", () => {
  assert.equal(looksLikeDna("export.txt", "rs1;1;1;AA\nrs2;1;2;AA\nrs3;1;3;AA\nrs4;1;4;AA\nrs5;1;5;AA".replace(/rs(\d)/g, "rs10$1")), true);
  assert.equal(looksLikeDna("dna-data-2026-01-01.zip", ""), true);
  assert.equal(looksLikeDna("notes-adn.txt", "Rendez-vous conseil génétique mardi."), false);
  assert.equal(looksLikeDna("generic-metrics.csv", "date,steps\n2026-01-01,8000"), false);
});

test("latestGenomeFile picks the most recently uploaded genome, not the first alphabetically", async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), "vitals-dna-"));
  try {
    const dir = path.join(base, "genetique");
    await mkdir(dir);
    await writeFile(path.join(dir, "a-old.txt"), "x");
    await writeFile(path.join(dir, "z-new.csv"), "x");
    await writeFile(path.join(dir, "rapport.pdf"), "x");
    await utimes(path.join(dir, "a-old.txt"), new Date(2026, 0, 1), new Date(2026, 0, 1));
    await utimes(path.join(dir, "z-new.csv"), new Date(2026, 5, 1), new Date(2026, 5, 1));
    assert.equal(await latestGenomeFile(base), path.join(dir, "z-new.csv"));
    assert.equal(await latestGenomeFile(path.join(base, "absent")), null);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
