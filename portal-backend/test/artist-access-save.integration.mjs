import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const temp = await mkdtemp(join(tmpdir(), "emme-access-save-"));
const artistId = crypto.randomUUID();
globalThis.accessDb = {
  query: (sql, params) => db.query(sql, params),
  connect: async () => ({ query: (sql, params) => db.query(sql, params), release() {} }),
};
globalThis.accessSession = { workspaceOwnerId: "owner", role: "admin" };
process.env.BETTER_AUTH_URL = "https://portal.example.test";
process.env.PORTAL_OWNER_EMAIL = "owner@example.test";

try {
  await db.exec(`CREATE TABLE "user"(id text PRIMARY KEY,email text,"emailVerified" boolean);
    INSERT INTO "user" VALUES('owner','owner@example.test',true);
    CREATE TABLE studio_artists(id uuid,owner_id text,name text,deleted_at timestamptz);
    CREATE TABLE portal_members(owner_id text,email text,active boolean);
    CREATE TABLE studio_drive_folders(owner_id text,subject_key text,folder_id text,error text,state text);`);
  await db.exec(await readFile("migrations/014-artist-access.sql", "utf8"));
  await db.query("INSERT INTO studio_artists(id,owner_id,name) VALUES($1,'owner','Fixture artist')", [artistId]);
  await db.query(`INSERT INTO studio_artist_access(owner_id,artist_id,email,enabled)
    VALUES('owner',$1,'fixture@gnail.com',true)`, [artistId]);
  await db.query(`INSERT INTO studio_drive_folders(owner_id,subject_key,folder_id,error,state)
    VALUES('owner',$1,'fixture-folder','','ready')`, ["artist/" + artistId + "/shared"]);
  await build({
    stdin: { contents: `export * as access from '${resolve("app/api/artist-access/route.ts")}';
      export {allowedLogin} from '${resolve("lib/login-access.ts")}';`, resolveDir: resolve(".") },
    outfile: join(temp, "routes.mjs"), bundle: true, platform: "node", format: "esm",
    plugins: [{ name: "isolate", setup(b) {
      b.onResolve({ filter: /^(server-only|\.\/db|@\/lib\/(db|workspace-session|drive-archive))$/ },
        a => ({ path: a.path, namespace: "mock" }));
      b.onLoad({ filter: /.*/, namespace: "mock" }, ({ path }) => ({ contents:
        path === "server-only" ? "" :
        path.endsWith("/workspace-session") ? "export const workspaceSession=async()=>globalThis.accessSession" :
        path.endsWith("/drive-archive") ? "export const syncArtistDriveAccess=async()=>{throw Error('Google Drive non autorizzato')}" :
        "export const getDb=()=>globalThis.accessDb",
      }));
    } }],
  });
  const { access, allowedLogin } = await import(join(temp, "routes.mjs"));
  const save = (email, enabled = true, origin = process.env.BETTER_AUTH_URL) =>
    access.PUT(new Request(process.env.BETTER_AUTH_URL + "/api/artist-access", {
      method: "PUT", headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ artistId, email, enabled }),
    }));
  const saved = await save("FIXTURE@gmail.com ");
  assert.equal(saved.status, 200);
  const result = await saved.json();
  assert.equal(result.email, "fixture@gmail.com");
  assert.equal(result.enabled, true);
  assert.ok(result.driveError);
  const persisted = (await db.query("SELECT email,enabled FROM studio_artist_access WHERE artist_id=$1", [artistId])).rows[0];
  assert.equal(persisted.email, "fixture@gmail.com");
  assert.equal(await allowedLogin("fixture@gmail.com", true), true);
  assert.equal(await allowedLogin("fixture@gnail.com", true), false);
  assert.equal(await allowedLogin("fixture@gmail.com", false), false);
  const read = await access.GET(new Request(process.env.BETTER_AUTH_URL + "/api/artist-access?artistId=" + artistId));
  assert.equal((await read.json()).access.email, "fixture@gmail.com");
  const disabled = await (await save("fixture@gmail.com", false)).json();
  assert.equal(disabled.enabled, false);
  assert.ok(disabled.driveError);
  assert.equal(await allowedLogin("fixture@gmail.com", true), false);
  assert.equal((await save("new@gmail.com", true, "https://evil.example")).status, 403);
  globalThis.accessSession = { workspaceOwnerId: "owner", role: "viewer" };
  assert.equal((await save("new@gmail.com")).status, 403);
  console.log("PASS email correction and portal revocation survive Drive failure, login uses saved authorization, origin and role checks.");
} finally {
  await db.close();
  await rm(temp, { recursive: true, force: true });
}
