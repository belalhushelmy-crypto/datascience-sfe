#!/usr/bin/env node
/**
 * Sync the site leaderboard with the First Term members tracker.
 *
 * The Google Sheet is the source of truth and is read as a public CSV export
 * (read-only, no credentials):
 *   https://docs.google.com/spreadsheets/d/1dojO3YKlJLiXoQbkmO8GFIRnDDswxKzG
 *
 * The sheet's own "Total" column is unreliable, so the target is rebuilt from
 * the per-session columns + Bonus (+ Project when it holds a number).
 *
 * Usage:
 *   node scripts/sheet-leaderboard-sync.mjs            # review only
 *   node scripts/sheet-leaderboard-sync.mjs --apply    # write adjustments
 *
 * The sync writes one point_adjustments row per matched student dated before
 * the current week window, so the all-time board equals the sheet while the
 * weekly board keeps counting only live activity. Re-running is idempotent.
 */
import { readFileSync } from "node:fs";

const SHEET_ID = process.env.LEADERBOARD_SHEET_ID ?? "1dojO3YKlJLiXoQbkmO8GFIRnDDswxKzG";
const SHEET_GID = process.env.LEADERBOARD_SHEET_GID ?? "1287371615";
const SHEET_NAME = "First_Term_Members_Grades_Tracker";
const REASON = `Sheet sync (${SHEET_NAME})`;
const SYNCED_AT = "2026-11-27T12:00:00.000Z"; // before the week the board tracks
const APPLY = process.argv.includes("--apply");

// Sheet rows whose site profile is registered with a different e-mail.
const EMAIL_ALIASES = new Map([
  ["omelshafiey@gmail.com", "omar_ffouad@cshub.local"],
  // "Youssef Mohamed Mohamed Badr" in the tracker is Youssef Elbaz on the site.
  ["albazywsfalbaz522@gmail.com", "youssefelbaz12346789@gmail.com"],
]);
// Sheet members that carry no e-mail in the tracker.
const NAME_ALIASES = new Map([["abdelrahman mohamed talaat", "abdelrahman.talat.98@gmail.com"]]);

function loadEnv() {
  const env = {};
  for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const at = line.indexOf("=");
    env[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^"|"$/g, "");
  }
  return env;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

function number(value) {
  const parsed = Number.parseFloat(String(value ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

async function supabase(env, path, init = {}) {
  const url = `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} → ${response.status} ${await response.text()}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function main() {
  const env = loadEnv();
  const csvUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`;
  const csvResponse = await fetch(csvUrl, { redirect: "follow" });
  if (!csvResponse.ok) throw new Error(`Sheet export failed: ${csvResponse.status}`);
  const csv = await csvResponse.text();
  if (csv.trimStart().startsWith("<")) {
    throw new Error("Sheet export returned HTML — the file is not shared as “anyone with the link”.");
  }

  const [header, ...dataRows] = parseCsv(csv);
  const columns = header.map((cell) => normalize(cell));
  const col = (row, name) => row[columns.indexOf(name)] ?? "";
  const scoreColumns = columns.filter((name) => /^session \d+$/.test(name)).concat(["bonus", "project"]);

  const sheet = dataRows
    .map((row) => {
      const name = String(col(row, "member name")).replace(/\s+/g, " ").trim();
      const email = normalize(col(row, "email"));
      const points = scoreColumns.reduce((sum, key) => sum + number(col(row, key)), 0);
      return { name, email, points, sheetTotal: number(col(row, "total")) };
    })
    .filter((row) => row.name);

  const profiles = await supabase(env, "profiles?select=id,full_name,email&role=eq.student&order=full_name");
  const byEmail = new Map(profiles.map((profile) => [normalize(profile.email), profile]));
  const totals = new Map(
    (await supabase(env, "rpc/student_points", { method: "POST", body: "{}" })).map((row) => [
      row.student_id,
      Number(row.points),
    ]),
  );
  const adjustments = await supabase(env, "point_adjustments?select=id,student_id,points,reason");
  const syncSum = new Map();
  for (const row of adjustments ?? []) {
    if (row.reason !== REASON) continue;
    syncSum.set(row.student_id, (syncSum.get(row.student_id) ?? 0) + Number(row.points));
  }

  const plan = [];
  const unmatched = [];
  const matchedIds = new Set();
  for (const row of sheet) {
    const email = EMAIL_ALIASES.get(row.email) ?? row.email;
    const profile = byEmail.get(normalize(email)) ?? byEmail.get(normalize(NAME_ALIASES.get(normalize(row.name))));
    if (!profile) {
      unmatched.push(row);
      continue;
    }
    if (matchedIds.has(profile.id)) continue;
    matchedIds.add(profile.id);
    const total = totals.get(profile.id) ?? 0;
    const currentSync = syncSum.get(profile.id) ?? 0;
    const builtin = total - currentSync;
    plan.push({
      id: profile.id,
      name: profile.full_name || row.name,
      sheet: row.points,
      sheetTotal: row.sheetTotal,
      current: total,
      adjustment: Math.round((row.points - builtin) * 100) / 100,
    });
  }
  plan.sort((a, b) => b.sheet - a.sheet);

  const untouched = profiles.filter((profile) => !matchedIds.has(profile.id));

  console.log(`Sheet: ${SHEET_NAME} (${sheet.length} members, ${APPLY ? "apply" : "review"})\n`);
  console.log("matched".padEnd(30), "sheet".padStart(7), "sheetTotal".padStart(11), "site".padStart(8), "after".padStart(8), "delta".padStart(8));
  for (const row of plan) {
    console.log(
      row.name.slice(0, 30).padEnd(30),
      String(row.sheet).padStart(7),
      String(row.sheetTotal).padStart(11),
      String(row.current).padStart(8),
      String(row.sheet).padStart(8),
      (row.sheet - row.current >= 0 ? "+" : "") + (Math.round((row.sheet - row.current) * 100) / 100).toString().padStart(7),
    );
  }
  if (untouched.length) {
    console.log(`\nuntouched (no sheet row): ${untouched.map((profile) => profile.full_name).join(", ")}`);
  }
  if (unmatched.length) {
    console.log(`\nnot on the site yet: ${unmatched.map((row) => `${row.name} (${row.points})`).join(", ")}`);
  }

  if (!APPLY) {
    console.log("\nDry run. Re-run with --apply to write the adjustments.");
    return;
  }

  const admin = (
    await supabase(env, "profiles?select=id&role=eq.admin&order=created_at.asc&limit=1")
  )?.[0];
  if (!admin) throw new Error("No admin profile found for created_by.");

  const stale = (adjustments ?? []).filter((row) => row.reason === REASON).map((row) => row.id);
  if (stale.length) {
    await supabase(env, `point_adjustments?id=in.(${stale.join(",")})`, { method: "DELETE" });
  }

  const rows = plan
    .filter((row) => row.adjustment !== 0)
    .map((row) => ({
      student_id: row.id,
      points: row.adjustment,
      reason: REASON,
      created_by: admin.id,
      created_at: SYNCED_AT,
    }));
  if (rows.length) {
    await supabase(env, "point_adjustments", { method: "POST", body: JSON.stringify(rows) });
  }
  console.log(`\nApplied ${rows.length} adjustments (removed ${stale.length} old sync rows).`);
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});
