// @vitest-environment node
// sql/2026-12_backup_tiers.sql against a throwaway local Postgres (never the
// live database): a temporary cluster in the OS temp folder, minimal copies
// of the households tables, the old 5-row trigger file, then the new file.
// Time is simulated by moving existing snapshot timestamps back between saves.
// Skipped when no local Postgres binaries are found.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function which(bin) {
  for (var d of ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/16/bin"]) {
    if (fs.existsSync(path.join(d, bin))) return path.join(d, bin);
  }
  return null;
}
var PG = { initdb: which("initdb"), pg_ctl: which("pg_ctl"), psql: which("psql") };
var HAVE = !!(PG.initdb && PG.pg_ctl && PG.psql);
var PORT = 54000 + Math.floor(Math.random() * 900);
var dir;

function sql(q, db) {
  return execFileSync(PG.psql, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", db || "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function sqlFile(f, db) {
  execFileSync(PG.psql, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", db || "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-f", f], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
// Today's live setup in a database: the households table + the 5-row trigger.
function liveToday(db) {
  sql("create table public.households (id text primary key, owner_id uuid, data jsonb, updated_at timestamptz default now());", db);
  sqlFile(path.resolve("sql/household-backups-2026-08.sql"), db);
}
var legacyBefore = "";
function meals(dinner) {
  var o = {};
  ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].forEach(function (d, i) { o[d] = { dinner: dinner ? dinner + " " + i : "", _at: "1" }; });
  return o;
}
function q(v) { return "'" + JSON.stringify(v).replace(/'/g, "''") + "'"; }
function counts(hh) {
  var rows = sql("select tier, count(*) from public.household_backups where household_id = '" + hh + "' group by tier order by tier").split("\n").filter(Boolean);
  var o = { legacy: 0, recent: 0, daily: 0, weekly: 0, guard: 0 };
  rows.forEach(function (r) { var p = r.split("|"); o[p[0]] = +p[1]; });
  return o;
}
// Move every snapshot of a household back in time (= time passing).
function age(hh, interval) { sql("update public.household_backups set created_at = created_at - interval '" + interval + "' where household_id = '" + hh + "'"); }
function save(hh, patch) { sql("update public.households set data = data || " + q(patch) + "::jsonb, updated_at = now() where id = '" + hh + "'"); }

describe.skipIf(!HAVE)("household backups: tiers, shrink guard, restore (local Postgres)", { timeout: 60000 }, function () {
  beforeAll(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "af-pg-"));
    execFileSync(PG.initdb, ["-D", path.join(dir, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8"], { stdio: "ignore" });
    execFileSync(PG.pg_ctl, ["-D", path.join(dir, "data"), "-o", "-p " + PORT + " -k " + dir + " -c listen_addresses=127.0.0.1", "-l", path.join(dir, "log"), "-w", "start"], { stdio: "ignore" });
    // Minimal stand-ins for the live schema the SQL touches.
    sql("create role anon; create role authenticated;");
    liveToday(); // the trigger that is live today
    // A household already backed up by today's trigger (7 saves -> 5 rows kept).
    sql("insert into public.households (id, data) values ('hh_legacy', " + q({ meals: meals("Soup") }) + "::jsonb)");
    for (var i = 1; i <= 7; i++) save("hh_legacy", { counter: i });
    legacyBefore = sql("select string_agg(id::text || ':' || md5(data::text) || ':' || created_at::text, ',' order by id) from public.household_backups where household_id = 'hh_legacy'");
    sqlFile(path.resolve("sql/2026-12_backup_tiers.sql"));
    sqlFile(path.resolve("sql/2026-12_backup_tiers.sql")); // re-running is safe
  }, 120000);
  afterAll(function () {
    if (!dir) return;
    try { execFileSync(PG.pg_ctl, ["-D", path.join(dir, "data"), "-m", "immediate", "-w", "stop"], { stdio: "ignore" }); } catch (e) { /* already down */ }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  });

  it("existing backup rows are kept unchanged and labelled 'legacy', and pruning never removes them", function () {
    expect(sql("select count(*) from public.household_backups where household_id = 'hh_legacy'")).toBe("5");
    expect(sql("select string_agg(distinct tier, ',') from public.household_backups where household_id = 'hh_legacy'")).toBe("legacy");
    // same rows, same data, same timestamps as before the migration (and after re-running it)
    var after = sql("select string_agg(id::text || ':' || md5(data::text) || ':' || created_at::text, ',' order by id) from public.household_backups where household_id = 'hh_legacy' and tier = 'legacy'");
    expect(after).toBe(legacyBefore);
    // 60 more saves over ~6 months: legacy rows are all still there
    for (var i = 1; i <= 60; i++) { save("hh_legacy", { counter: 100 + i }); age("hh_legacy", "3 days"); }
    expect(sql("select count(*) from public.household_backups where household_id = 'hh_legacy' and tier = 'legacy'")).toBe("5");
    // and they don't use up the "last 20 saves": 20 of the newest saves are kept besides them
    expect(+sql("select count(*) from public.household_backups where household_id = 'hh_legacy' and tier <> 'legacy'")).toBeGreaterThanOrEqual(20);
  });

  it("a failing backup never blocks the save (the save goes through; the backup is skipped)", function () {
    sql("insert into public.households (id, data) values ('hh_block', " + q({ meals: meals("Soup") }) + "::jsonb)");
    var before = +sql("select count(*) from public.household_backups where household_id = 'hh_block'");
    // Make every backup insert for this household fail.
    sql("alter table public.household_backups add constraint t_force_fail check (household_id <> 'hh_block') not valid");
    try {
      save("hh_block", { meals: meals("") });          // would also trip the guard
      save("hh_block", { counter: 1 });
      expect(sql("select data->>'counter' from public.households where id = 'hh_block'")).toBe("1");
      expect(sql("select public.af_content_count(data->'meals') from public.households where id = 'hh_block'")).toBe("0");
      expect(+sql("select count(*) from public.household_backups where household_id = 'hh_block'")).toBe(before);
      expect(sql("select count(*) from public.household_guard_log where household_id = 'hh_block'")).toBe("0");
      // a brand-new household is still created too
      sql("insert into public.households (id, data) values ('hh_block2', '{}'::jsonb)");
      sql("alter table public.household_backups drop constraint t_force_fail");
      sql("alter table public.household_backups add constraint t_force_fail check (household_id <> 'hh_block2') not valid");
      save("hh_block2", { counter: 5 });
      expect(sql("select data->>'counter' from public.households where id = 'hh_block2'")).toBe("5");
    } finally {
      sql("alter table public.household_backups drop constraint if exists t_force_fail");
    }
  });

  it("one transaction: if any statement fails, nothing in the file takes effect", function () {
    sql("create database t_rollback");
    liveToday("t_rollback");
    sql("insert into public.households (id, data) values ('hh_t', " + q({ meals: meals("Soup") }) + "::jsonb)", "t_rollback");
    save2(1);
    function save2(n) { sql("update public.households set data = data || '{\"counter\": " + n + "}'::jsonb where id = 'hh_t'", "t_rollback"); }
    var rows = sql("select count(*) from public.household_backups", "t_rollback");
    // The real file with one failing statement injected just before commit.
    var src = fs.readFileSync(path.resolve("sql/2026-12_backup_tiers.sql"), "utf8");
    expect(src.match(/^begin;$/m)).not.toBeNull();
    expect(src.match(/^commit;$/m)).not.toBeNull();
    var broken = src.replace(/^commit;$/m, "select 1/0;\ncommit;");
    var f = path.join(dir, "broken.sql");
    fs.writeFileSync(f, broken);
    expect(function () { sqlFile(f, "t_rollback"); }).toThrow();
    expect(sql("select count(*) from information_schema.columns where table_name = 'household_backups' and column_name in ('tier','guard_keys')", "t_rollback")).toBe("0");
    expect(sql("select to_regclass('public.household_guard_log') is null", "t_rollback")).toBe("t");
    expect(sql("select count(*) from pg_proc where proname in ('af_list_snapshots','af_restore_key','af_content_count')", "t_rollback")).toBe("0");
    expect(sql("select count(*) from public.household_backups", "t_rollback")).toBe(rows);
    // the old trigger is still the one running
    save2(2);
    expect(sql("select count(*) from public.household_backups", "t_rollback")).toBe(String(Math.min(5, +rows + 1)));
  });

  it("content count ignores sync stamps (an empty meals week is 0)", function () {
    expect(sql("select public.af_content_count(" + q(meals("")) + "::jsonb)")).toBe("0");
    expect(sql("select public.af_content_count(" + q(meals("Soup")) + "::jsonb)")).toBe("7");
  });

  it("50 syncs over 10 days: last 20 kept, every day's first save kept, every week's first save kept", function () {
    var hh = "hh_ten_days";
    sql("insert into public.households (id, data) values ('" + hh + "', " + q({ meals: meals("Soup"), familyProfile: { timezone: "America/Denver" } }) + "::jsonb)");
    for (var i = 1; i <= 50; i++) {
      save(hh, { counter: i });
      if (i % 5 === 0) age(hh, "1 day");
    }
    var c = counts(hh);
    // first save of each of the 10 days (one of them per week is 'weekly')
    expect(c.daily + c.weekly).toBe(10); // one per simulated day (the first 5 saves share the creation day)
    expect(c.weekly).toBeGreaterThanOrEqual(2);
    // the 20 newest saves are all there
    var newest = sql("select count(*) from (select id from public.household_backups where household_id = '" + hh + "' and tier <> 'guard' order by created_at desc limit 20) x");
    expect(newest).toBe("20");
    var total = c.recent + c.daily + c.weekly;
    expect(total).toBeLessThanOrEqual(20 + 10);
    // the newest snapshot is the newest save
    expect(sql("select data->>'counter' from public.household_backups where household_id = '" + hh + "' order by created_at desc limit 1")).toBe("50");
  });

  it("over 5 months: dailies stop at 30 days, weeklies at 12 weeks", function () {
    var hh = "hh_months";
    sql("insert into public.households (id, data) values ('" + hh + "', " + q({ meals: meals("Soup") }) + "::jsonb)");
    for (var i = 1; i <= 50; i++) { save(hh, { counter: i }); age(hh, "3 days"); }
    save(hh, { counter: 51 });
    var oldestDaily = +sql("select coalesce(extract(day from now() - min(created_at)), 0) from public.household_backups where household_id = '" + hh + "' and tier = 'daily'");
    var oldestWeekly = +sql("select coalesce(extract(day from now() - min(created_at)), 0) from public.household_backups where household_id = '" + hh + "' and tier = 'weekly'");
    expect(oldestDaily).toBeLessThanOrEqual(30 + 20 * 3); // a daily can also still be one of the 20 newest saves
    expect(oldestWeekly).toBeLessThanOrEqual(84 + 3);
    expect(oldestWeekly).toBeGreaterThan(60); // weeklies outlive dailies
    var beyond = +sql("select count(*) from public.household_backups where household_id = '" + hh + "' and created_at < now() - interval '90 days'");
    expect(beyond).toBe(0);
  });

  it("emptying meals keeps a guard snapshot of the old meals and logs it; the save still happens", function () {
    var hh = "hh_guard";
    sql("insert into public.households (id, data) values ('" + hh + "', " + q({ meals: meals("Tacos"), people: [{ id: "p1", name: "Lindsey" }] }) + "::jsonb)");
    save(hh, { meals: meals("") }); // the Dec 9 kind of save
    expect(sql("select public.af_content_count(data->'meals') from public.households where id = '" + hh + "'")).toBe("0");
    var g = sql("select guard_keys::text, public.af_content_count(data->'meals') from public.household_backups where household_id = '" + hh + "' and tier = 'guard'");
    expect(g).toBe("{meals}|7");
    expect(sql("select key || ':' || old_count || '->' || new_count from public.household_guard_log where household_id = '" + hh + "'")).toBe("meals:7->0");
    // a normal edit doesn't trigger the guard
    save(hh, { meals: meals("Pizza") });
    expect(sql("select count(*) from public.household_backups where household_id = '" + hh + "' and tier = 'guard'")).toBe("1");
    // guards survive 29 days and go after 30
    age(hh, "29 days"); save(hh, { counter: 1 });
    expect(counts(hh).guard).toBe(1);
    age(hh, "2 days"); save(hh, { counter: 2 });
    expect(counts(hh).guard).toBe(0);
  });

  it("list snapshots with counts, then restore meals only", function () {
    var hh = "hh_restore";
    sql("insert into public.households (id, data) values ('" + hh + "', " + q({ meals: meals("Chili"), monthMeals: { w1_Friday: "Pizza" }, people: [{ id: "p1", name: "Lindsey" }], exhale_buckets: { items: [{ id: "x1", text: "Call vet" }, { id: "x2", text: "Done one", done: true }] } }) + "::jsonb)");
    save(hh, { meals: meals("") });                       // wipe
    save(hh, { monthMeals: { w1_Friday: "Tacos" } });     // a later, legit change elsewhere
    var list = sql("select tier, guard_keys::text, meals, month_meals, exhale_open, people from public.af_list_snapshots('" + hh + "')").split("\n");
    expect(list.some(function (r) { return r === "guard|{meals}|7|1|1|1"; })).toBe(true);
    var guardId = sql("select backup_id from public.af_list_snapshots('" + hh + "') where tier = 'guard'");
    var msg = sql("select public.af_restore_key('" + guardId + "', 'meals')");
    expect(msg).toMatch(/Restored "meals"/);
    var now = sql("select data from public.households where id = '" + hh + "'");
    var d = JSON.parse(now);
    expect(d.meals.Monday.dinner).toBe("Chili 1");
    expect(d.monthMeals.w1_Friday).toBe("Tacos");         // other keys untouched
    expect(+d.meals.Monday._at).toBeGreaterThan(1);       // re-stamped so devices take it
    expect(d.meals.Monday._wk).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(d.meals.Monday._wk + "T12:00:00Z").getUTCDay()).toBe(0); // a Sunday
    expect(() => sql("select public.af_restore_key('" + guardId + "', 'nope')")).toThrow();
  });

  it("restore helpers can't be called by app users", function () {
    expect(sql("select has_function_privilege('authenticated', 'public.af_restore_key(uuid, text)', 'execute')")).toBe("f");
    expect(sql("select has_function_privilege('anon', 'public.af_list_snapshots(text)', 'execute')")).toBe("f");
  });
});
