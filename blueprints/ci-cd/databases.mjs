// The databases the blueprint knows, in three independent tables:
//   ENGINES    the kind of database: which throwaway server CI starts to try the migrations on
//   PROVIDERS  the cloud that hosts it: only used to say which connection string works from GitHub
//   TOOLS      what applies the migrations: how to recognise it, its files, and its commands
// To support another one, add an entry; nothing else changes. A tool that is not here works through --migrate.
import path from "node:path";
import { use } from "./stacks.mjs";

const service = (image, port, health, env = {}) => ({ image, port, health, env });
export const ENGINES = {
  postgres: { label: "PostgreSQL", ...service("pgvector/pgvector:pg17", 5432, "pg_isready -U postgres", { POSTGRES_PASSWORD: "postgres" }), url: "postgresql://postgres:postgres@localhost:5432/postgres?sslmode=disable", driver: /@neondatabase\/serverless|@vercel\/postgres|["'\s](pg|postgres)["'\s]|psycopg|asyncpg|lib\/pq|jackc\/pgx|org\.postgresql|Npgsql|DB_CONNECTION=pgsql|adapter: postg/ },
  mysql: { label: "MySQL", ...service("mysql:8.4", 3306, "mysqladmin ping -h 127.0.0.1 -proot", { MYSQL_ROOT_PASSWORD: "root", MYSQL_DATABASE: "app" }), url: "mysql://root:root@127.0.0.1:3306/app", driver: /["'\s]mysql2?["'\s]|@planetscale\/database|pymysql|mysqlclient|go-sql-driver\/mysql|com\.mysql|mysql-connector|MySqlConnector|["']trilogy["']|DB_CONNECTION=mysql|adapter: (mysql|trilogy)/i },
  mariadb: { label: "MariaDB", ...service("mariadb:11.4", 3306, "healthcheck.sh --connect --innodb_initialized", { MARIADB_ROOT_PASSWORD: "root", MARIADB_DATABASE: "app" }), url: "mysql://root:root@127.0.0.1:3306/app", driver: /["'\s]mariadb["'\s]|org\.mariadb|DB_CONNECTION=mariadb/ },
  sqlserver: { label: "SQL Server", ...service("mcr.microsoft.com/mssql/server:2022-latest", 1433, "/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P Throwaway-1 -Q 'select 1'", { ACCEPT_EULA: "Y", MSSQL_SA_PASSWORD: "Throwaway-1" }), url: "sqlserver://sa:Throwaway-1@localhost:1433?database=master", driver: /["'\s](mssql|tedious)["'\s]|pyodbc|go-mssqldb|Microsoft\.Data\.SqlClient|com\.microsoft\.sqlserver|DB_CONNECTION=sqlsrv/ },
  mongodb: { label: "MongoDB", ...service("mongo:8", 27017, "mongosh --quiet --eval 'db.adminCommand({ping:1})'"), url: "mongodb://localhost:27017/app", driver: /["'\s](mongodb|mongoose|mongoid)["'\s]|pymongo|mongo-driver|MongoDB\.Driver/ },
  sqlite: { label: "SQLite", url: "file:./cicd-throwaway.db", driver: /better-sqlite3|["'\s]sqlite3["'\s]|@libsql\/|libsql|DB_CONNECTION=sqlite|adapter: sqlite/ },
  other: { label: "another database" }, // no throwaway server: the migrations are not tried in CI
};

const PROVIDERS = [
  { name: "Supabase", engines: ["postgres"], shape: /@supabase\/|supabase\.co\b/, hint: "use the Session pooler connection string (port 5432)" },
  { name: "Neon", engines: ["postgres"], shape: /@neondatabase\/|neon\.tech\b/, hint: "use the direct connection string, not the one with -pooler in its host" },
  { name: "PlanetScale", engines: ["mysql", "postgres"], shape: /@planetscale\/|psdb\.cloud\b/, hint: "use a password with the admin role" },
  { name: "Turso", engines: ["sqlite"], shape: /@libsql\/|turso\.io\b/, hint: "use the libsql:// address, with the token as a second secret" },
  { name: "Amazon RDS or Aurora", shape: /rds\.amazonaws\.com\b|@aws-sdk\/(rds|dsql)-signer/, hint: "use the writer endpoint; the database must accept connections from outside its private network" },
  { name: "Google Cloud SQL", shape: /cloud-?sql/i, hint: "the instance needs a public address that accepts this connection" },
  { name: "Azure", shape: /database\.azure\.com\b|database\.windows\.net\b/, hint: "the firewall must accept connections from GitHub's runners" },
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const common = (files) => path.posix.dirname(files[0]);
// The names of the settings a config file reads its connection from.
const envNames = (source) => [...new Set([...source.matchAll(/(?:\benv(?:<string>)?\(\s*["']|process\.env\.|process\.env\[["']|environ(?:\.get\(|\[)\s*["']|getenv\(\s*["']|\benv(?:\.\w+)?\(\s*["'])(\w+)/g)].map((m) => m[1]))];
const isUrl = (n) => /UR[LI]|DSN|CONNECTION/i.test(n);
const goUrl = (engine) => ({ mysql: "mysql://root:root@tcp(127.0.0.1:3306)/app", mariadb: "mysql://root:root@tcp(127.0.0.1:3306)/app" })[engine];
const SQL = ["postgres", "mysql", "mariadb", "sqlserver"];

// find(repo) returns null when the tool is not used here, else what it learned:
//   dir       the folder of the migrations                 file      pattern of one migration; group 1 is its version
//   ordered   a migration older than the newest applied one is refused or skipped by the tool, so it must come last
//   other     files that may also be in dir. With it, any other name is an error, because the tool skips it silently
//   provider  the cloud, when the tool works with only one   hosted    a SQLite database that is not a file next to the app
//   secrets   the settings the tool connects with. All that look like an address get the first secret
//   engine    when the tool's own files say it
// adopts: it often applies files that another tool wrote into its folder; it is then the one in use.
// commands(d) returns apply, and when the tool has them: pending (shown before; "|| true" where the tool exits with 1 only
// because something is pending or the database is new) and verify (must pass after).
export const TOOLS = {
  supabase: {
    label: "Supabase CLI",
    adopts: true,
    engines: ["postgres"],
    find: ({ files }) => (files.some((f) => /^supabase\/migrations\/.+\.sql$/.test(f)) ? { dir: "supabase/migrations", secrets: ["SUPABASE_DB_URL"], engine: "postgres" } : null),
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]{14})_[a-z0-9_]+\\.sql$`, ordered: true, other: "/\\.gitkeep$", hint: "<YYYYMMDDHHMMSS>_<snake_case>.sql" }),
    setup: () => use("node", "node-version: 24", "package-manager-cache: false"),
    commands: ({ url }) => {
      const push = "npx --yes supabase@3.5.0 db push --agent no";
      return {
        pending: `${push} --dry-run --remote ${url}`,
        apply: `${push} --yes --remote ${url}`,
        verify: `${push} --dry-run --output-format json --remote ${url} | tee /dev/stderr | jq -e '.upToDate == true' > /dev/null`,
      };
    },
  },
  prisma: {
    label: "Prisma",
    engines: [...SQL, "mongodb"],
    needs: "Node",
    find: ({ files, text, has, die }) => {
      const names = files.filter((f) => /\.prisma$|(^|\/)prisma7?\.config\.\w+$/.test(f)).flatMap((f) => envNames(text(f))).filter(isUrl);
      const direct = names.filter((n) => /DIRECT|UNPOOLED|NON_POOLING/i.test(n)); // migrations do not work through a pooler
      const secrets = [...new Set([...direct, ...names])];
      const pkg = has("package.json") ? JSON.parse(text("package.json")) : {};
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      // Prisma 8 writes <dir>/<space>/<name>/ops.json and has other commands. Up to 7 it is <dir>/<name>/migration.sql.
      const ops = files.find((f) => /\/[^/]+\/[^/]+\/ops\.json$/.test(f) && has(f.replace(/ops\.json$/, "migration.json")));
      if (ops) return { dir: path.posix.join(path.posix.dirname(ops), "../.."), secrets, engine: deps["@prisma/orm-mongodb"] ? "mongodb" : "postgres", cli: 8 };
      const lock = files.find((f) => /(^|\/)migration_lock\.toml$/.test(f));
      if (!lock) return null;
      const alongside = Boolean(deps["@prisma/prisma7"]);
      if (!alongside && Number(deps.prisma?.match(/\d+/)?.[0]) >= 8) die("these migrations are from Prisma 7, and Prisma 8 cannot apply them; install its command next to it with: npm install --save-dev @prisma/prisma7@7");
      const provider = text(lock).match(/provider\s*=\s*"(\w+)"/)?.[1];
      return { dir: path.posix.dirname(lock), secrets, engine: { postgresql: "postgres", mysql: "mysql", sqlserver: "sqlserver", sqlite: "sqlite" }[provider] ?? "other", cli: alongside ? "prisma7" : "prisma" };
    },
    rules: ({ dir, cli }) => ({ file: cli === 8 ? `^${escape(dir)}/[^/]+/([^/]+)/(?:ops|migration)\\.json$` : `^${escape(dir)}/([^/]+)/migration\\.sql$` }),
    testUrl: (engine) => (engine === "sqlserver" ? "sqlserver://localhost:1433;database=master;user=sa;password=Throwaway-1;trustServerCertificate=true" : undefined),
    commands: ({ exec, cli, url }) =>
      cli === 8
        ? { pending: `${exec}prisma db migrate --dry-run --db ${url}`, apply: `${exec}prisma db migrate --yes --db ${url}` }
        : { pending: `${exec}${cli} migrate status || true`, apply: `${exec}${cli} migrate deploy`, verify: `${exec}${cli} migrate status` },
  },
  drizzle: {
    label: "Drizzle Kit",
    engines: ["postgres", "mysql", "mariadb", "sqlite"],
    needs: "Node",
    find: ({ files, text }) => {
      const config = files.find((f) => /^drizzle\.config\.(ts|js|mjs|cjs|mts|json)$/.test(f));
      if (!config) return null;
      const body = text(config);
      const dir = path.posix.normalize(body.match(/\bout["']?\s*:\s*["'`]([^"'`]+)/)?.[1] ?? "drizzle").replace(/\/$/, "");
      if (!files.some((f) => f.startsWith(`${dir}/`) && f.endsWith(".sql"))) return null; // drizzle-kit push: no migrations
      const names = envNames(body);
      return { dir, secrets: [...names.filter(isUrl), ...names.filter((n) => !isUrl(n) && /TOKEN|KEY|SECRET/i.test(n))], engine: { postgresql: "postgres", mysql: "mysql", turso: "sqlite" }[body.match(/\bdialect["']?\s*:\s*["'`](\w+)/)?.[1]] ?? "other", hosted: true };
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]+)_[^/]+(?:\\.sql|/migration\\.sql)$`, ordered: true }),
    commands: ({ exec }) => ({ apply: `${exec}drizzle-kit migrate` }),
  },
  d1: {
    label: "Wrangler (Cloudflare D1)",
    adopts: true,
    engines: ["sqlite"],
    needs: "Node",
    find: ({ files, text }) => {
      const config = files.find((f) => /^wrangler\.(toml|jsonc?)$/.test(f));
      const name = config && text(config).match(/["']?\bdatabase_name\b["']?\s*[=:]\s*["']([\w-]+)["']/)?.[1];
      if (!name) return null;
      const dir = text(config).match(/["']?\bmigrations_dir\b["']?\s*[=:]\s*["']([^"']+)["']/)?.[1].replace(/^\.\/|\/$/g, "") ?? "migrations";
      return files.some((f) => f.startsWith(`${dir}/`) && f.endsWith(".sql")) ? { dir, name, secrets: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"], engine: "sqlite", hosted: true, provider: { name: "Cloudflare D1", hint: "the first is an API token with the D1 edit permission" } } : null;
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/(.+)\\.sql$` }),
    commands: ({ exec, name, live }) => {
      const d1 = `${exec}wrangler d1 migrations`;
      const where = live ? "--remote" : "--local";
      return { pending: `${d1} list ${name} ${where}`, apply: `${d1} apply ${name} ${where}` };
    },
  },
  alembic: {
    label: "Alembic",
    engines: SQL,
    needs: "Python",
    find: ({ files, text, has }) => {
      if (!has("alembic.ini")) return null;
      const home = path.posix.normalize((text("alembic.ini").match(/^\s*script_location\s*=\s*(\S+)/m)?.[1] ?? "alembic").replace(/^%\(here\)s\//, ""));
      if (!files.some((f) => f.startsWith(`${home}/versions/`) && f.endsWith(".py"))) return null;
      return { dir: `${home}/versions`, secrets: has(`${home}/env.py`) ? envNames(text(`${home}/env.py`)).filter(isUrl) : [] };
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/(.+)\\.py$` }),
    testUrl: (engine, manifests) => {
      const has = (name) => new RegExp(`\\b${name}\\b`, "i").test(manifests); // SQLAlchemy wants the installed driver in the address
      if (engine === "postgres") return `postgresql+${has("asyncpg") ? "asyncpg" : has("psycopg2(-binary)?") ? "psycopg2" : "psycopg"}://postgres:postgres@localhost:5432/postgres`;
      if (engine === "sqlserver") return "mssql+pyodbc://sa:Throwaway-1@localhost:1433/master?driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes";
      return `mysql${has("pymysql") ? "+pymysql" : has("asyncmy") ? "+asyncmy" : has("aiomysql") ? "+aiomysql" : ""}://root:root@127.0.0.1:3306/app`;
    },
    commands: ({ exec }) => ({ pending: `${exec}alembic current && ${exec}alembic heads`, apply: `${exec}alembic upgrade head` }),
  },
  django: {
    label: "Django migrations",
    engines: SQL,
    needs: "Python",
    find: ({ files, has }) => (has("manage.py") && files.some((f) => /(^|\/)migrations\/[0-9]{4}_\w+\.py$/.test(f)) ? { dir: ".", secrets: ["DATABASE_URL"] } : null),
    rules: () => ({ file: "(?:^|/)migrations/([0-9]{4}_\\w+)\\.py$" }),
    commands: ({ exec }) => ({ pending: `${exec}python manage.py migrate --plan`, apply: `${exec}python manage.py migrate --noinput`, verify: `${exec}python manage.py migrate --check` }),
  },
  rails: {
    label: "Rails migrations",
    engines: ["postgres", "mysql", "mariadb"],
    needs: "Ruby",
    find: ({ files, has, text }) => {
      const dir = "db/migrate";
      if (!has("bin/rails") || !files.some((f) => f.startsWith(`${dir}/`) && f.endsWith(".rb"))) return null;
      const adapter = has("config/database.yml") ? text("config/database.yml").match(/^\s*adapter:\s*(\w+)/m)?.[1] : undefined;
      return { dir, secrets: ["DATABASE_URL"], engine: { postgresql: "postgres", mysql2: "mysql", trilogy: "mysql", sqlite3: "sqlite" }[adapter] };
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]+)_\\w+\\.rb$` }),
    env: () => ({ RAILS_ENV: "production", SECRET_KEY_BASE_DUMMY: "1" }),
    commands: () => ({ pending: "bin/rails db:migrate:status || true", apply: "bin/rails db:migrate", verify: "bin/rails db:abort_if_pending_migrations" }),
  },
  laravel: {
    label: "Laravel migrations",
    engines: SQL,
    needs: "PHP",
    find: ({ files, has }) => (has("artisan") && files.some((f) => /^database\/migrations\/.+\.php$/.test(f)) ? { dir: "database/migrations", secrets: ["DB_URL"] } : null),
    rules: ({ dir }) => ({ file: `^${escape(dir)}/(.+)\\.php$` }),
    env: ({ engine }) => ({ DB_CONNECTION: { postgres: "pgsql", mysql: "mysql", mariadb: "mariadb", sqlserver: "sqlsrv" }[engine] }),
    commands: () => ({ pending: "php artisan migrate --pretend --force", apply: "php artisan migrate --force" }),
  },
  flyway: {
    label: "Flyway",
    engines: SQL,
    find: ({ files }) => {
      const found = files.filter((f) => /(^|\/)V[0-9][0-9._]*__[^/]+\.sql$/.test(f));
      return found.length ? { dir: common(found), secrets: ["FLYWAY_URL"] } : null;
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/(?:.+/)?V([0-9][0-9._]*?)__[^/]+\\.sql$`, ordered: true, other: "/(?:[RU][^/]*__[^/]+\\.sql|\\.gitkeep|[^/]+\\.conf)$", hint: "V<version>__<name>.sql" }),
    testUrl: (engine) => ({ postgres: "jdbc:postgresql://localhost:5432/postgres?user=postgres&password=postgres", mysql: "jdbc:mysql://127.0.0.1:3306/app?user=root&password=root&allowPublicKeyRetrieval=true", mariadb: "jdbc:mariadb://127.0.0.1:3306/app?user=root&password=root", sqlserver: "jdbc:sqlserver://localhost:1433;databaseName=master;user=sa;password=Throwaway-1;trustServerCertificate=true" })[engine],
    commands: ({ dir, secret }) => {
      // The container sees the address as FLYWAY_URL whatever the secret is called.
      const flyway = `docker run --rm --network host -v "$PWD:/repo:ro" -w /repo -e FLYWAY_URL="$${secret}" flyway/flyway:13.15.0 -locations="filesystem:/repo/${dir}"`;
      return { pending: `${flyway} info`, apply: `${flyway} migrate`, verify: `${flyway} validate` };
    },
  },
  "golang-migrate": {
    label: "golang-migrate",
    engines: SQL,
    find: ({ files }) => {
      const found = files.filter((f) => /(^|\/)[0-9]+_[^/]*\.up\.sql$/.test(f));
      return found.length ? { dir: common(found), secrets: ["DATABASE_URL"] } : null;
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]+)_[^/]*\\.up\\.sql$`, ordered: true, other: "/(?:[0-9]+_[^/]*\\.down\\.sql|[^/]+\\.go|\\.gitkeep)$", hint: "<version>_<name>.up.sql" }),
    testUrl: goUrl,
    commands: ({ dir, url, engine }) => {
      const migrate = `go run -tags ${{ mariadb: "mysql" }[engine] ?? engine} github.com/golang-migrate/migrate/v4/cmd/migrate@v4.20.1 -path ${dir} -database ${url}`;
      return { pending: `${migrate} version || true`, apply: `${migrate} up` };
    },
  },
  goose: {
    label: "goose",
    engines: ["postgres", "mysql", "mariadb"],
    find: ({ files, text }) => {
      const found = files.filter((f) => /(^|\/)[0-9]+_[^/]+\.sql$/.test(f) && /^--\s*\+goose Up/m.test(text(f)));
      return found.length ? { dir: common(found), secrets: ["DATABASE_URL"] } : null;
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]+)_[^/]+\\.(?:sql|go)$`, ordered: true }),
    testUrl: (engine) => goUrl(engine)?.replace("mysql://", "").concat("?parseTime=true"),
    commands: ({ dir, url, engine }) => {
      const goose = `go run github.com/pressly/goose/v3/cmd/goose@v3.30.2 -dir ${dir} ${engine === "postgres" ? "postgres" : "mysql"} ${url}`;
      return { pending: `${goose} status`, apply: `${goose} up` };
    },
  },
  dbmate: {
    label: "dbmate",
    engines: ["postgres", "mysql", "mariadb"],
    find: ({ files, text }) => {
      const found = files.filter((f) => f.endsWith(".sql") && /^--\s*migrate:up/m.test(text(f)));
      return found.length ? { dir: common(found), secrets: ["DATABASE_URL"] } : null;
    },
    rules: ({ dir }) => ({ file: `^${escape(dir)}/([0-9]+)[^/]*\\.sql$` }),
    setup: () => use("node", "node-version: 24", "package-manager-cache: false"),
    commands: ({ dir, url }) => {
      const dbmate = `npx --yes dbmate@2.39.0 --url ${url} --migrations-dir ${dir} --no-dump-schema`;
      return { pending: `${dbmate} status`, apply: `${dbmate} migrate`, verify: `${dbmate} status --exit-code` };
    },
  },
  custom: {
    label: "your own command",
    engines: Object.keys(ENGINES),
    find: () => null,
    rules: ({ dir }) => ({ file: `^${escape(dir)}/(.+)$` }),
    commands: ({ migrate }) => ({ apply: migrate }),
  },
};

// Tools that are recognised but need to be told how to run, because their command depends on the project.
const NEEDS_COMMAND = [
  ["Knex", /(^|\/)knexfile\.\w+$/, "npx knex migrate:latest --env production"],
  ["Sequelize", /(^|\/)\.sequelizerc$/, 'npx sequelize-cli db:migrate --url "$DATABASE_URL"'],
  ["TypeORM", /(^|\/)(ormconfig\.\w+|data-?source\.(ts|js))$/i, "npx typeorm migration:run -d <data source file>"],
  ["Entity Framework", /(^|\/)Migrations\/\w+ModelSnapshot\.cs$/, 'dotnet tool run dotnet-ef database update --connection "$DATABASE_URL"'],
  ["Liquibase", /(^|\/)(liquibase\.properties|db\.changelog[^/]*)$/, 'liquibase update --url="$DATABASE_URL"'],
  ["Atlas", /(^|\/)atlas\.(hcl|sum)$/, 'atlas migrate apply --url "$DATABASE_URL"'],
  ["Diesel", /(^|\/)diesel\.toml$/, "diesel migration run"],
  ["migrate-mongo", /(^|\/)migrate-mongo-config\.\w+$/, "npx migrate-mongo up"],
];

const secretName = /^[A-Z][A-Z0-9_]*$/;

// Decides what to do about the database, or stops when it is unclear. Returns null when there is nothing to migrate.
export function planDatabase(repo, stacks) {
  const { args, old, die, note, files, manifests } = repo;
  const found = Object.entries(TOOLS).map(([id, tool]) => [id, tool.find(repo)]).filter(([, d]) => d);
  const wanted = args.database ?? old.database;
  const list = found.map(([id]) => id).join(", ");
  const drivers = Object.entries(ENGINES).filter(([, e]) => e.driver?.test(manifests)).map(([id]) => id);
  if (wanted !== undefined && wanted !== "none" && !Object.hasOwn(TOOLS, wanted)) die(`--database must be one of ${[...Object.keys(TOOLS), "none"].join(", ")} (got "${wanted}")`);
  if (wanted === "none") {
    if (args.database === undefined && found.length) note(`Migrations are here (${list}), but the saved choice is no database. Pass --database ${found[0][0]} to have them checked and applied.`);
    return null;
  }

  let id = args.migrate && args.database === undefined ? "custom" : wanted;
  if (!id) {
    const adopted = found.filter(([name]) => TOOLS[name].adopts).map(([, d]) => d.dir);
    const real = found.filter(([name, d]) => TOOLS[name].adopts || !adopted.includes(d.dir));
    if (real.length > 1) die(`more than one migration tool was found (${list}); pass --database <one of them>`);
    if (real[0]) id = real[0][0];
  }
  if (!id) {
    const known = NEEDS_COMMAND.find(([, shape]) => files.some((f) => shape.test(f)));
    if (known) note(`${known[0]} was found. Its command depends on your project, so its migrations are NOT checked or applied until you pass, for example: --migrate '${known[2]}' --migrations <folder>`);
    else if (drivers.length) note(`A database is used here (${drivers.map((d) => ENGINES[d].label).join(", ")}), but no migrations were found, so none are applied. If there are some, pass --migrate "<command>" and --migrations <folder>.`);
    return null;
  }

  const tool = TOOLS[id];
  const same = old.database === id ? old : {}; // what was saved for another tool does not apply to this one
  const option = (flag, key) => args[flag] ?? same.databaseOptions?.[key];
  const options = { migrations: option("migrations", "migrations"), migrate: option("migrate", "migrate"), engine: option("database-engine", "engine"), image: option("database-image", "image"), testUrl: option("database-test-url", "testUrl") };
  const detected = found.find(([name]) => name === id)?.[1];
  const line = (flag, value) => (!value.trim() || /[\r\n]/.test(value) || value.includes("${{") ? die(`--${flag} must be one non-empty line without \${{ }}`) : value);
  if (id === "custom") {
    if (!options.migrate || !options.migrations) die("your own migration command needs both --migrate \"<command>\" and --migrations <folder>");
    line("migrate", options.migrate);
  } else {
    if (options.migrate) die(`--migrate is for a tool this blueprint does not know; leave it out with --database ${id}, or pass --database custom`);
    if (!detected) die(`--database ${id} needs at least one migration in the repository${id === "supabase" ? ", in supabase/migrations/" : ""}; add it, then run init again`);
  }
  const dir = (options.migrations ?? detected.dir).replace(/^\.\/|\/+$/g, "") || ".";
  if (dir !== "." && !/^[A-Za-z0-9_@][A-Za-z0-9_@./-]*$/.test(dir) || dir.split("/").includes("..")) die(`the migrations folder "${dir}" is not a folder name this blueprint accepts`);
  if (dir !== "." && !files.some((f) => f.startsWith(`${dir}/`))) die(`the migrations folder ${dir}/ has no files`);

  const engine = options.engine ?? detected?.engine ?? (drivers.length === 1 ? drivers[0] : die(`the kind of database is ${drivers.length ? `unclear (${drivers.join(", ")})` : "not known"}; pass --database-engine <${tool.engines.join("|")}>`));
  if (!Object.hasOwn(ENGINES, engine)) die(`--database-engine must be one of ${Object.keys(ENGINES).join(", ")} (got "${engine}")`);
  if (engine === "sqlite" && id !== "custom" && !detected.hosted) {
    if (args.database) die("this SQLite database is a file next to the app, so GitHub has nothing to connect to; let the app apply its migrations when it starts");
    note(`${tool.label} was found with SQLite, a file next to the app, so there is no database for GitHub to migrate; let the app do it when it starts. If the live database is another kind, pass --database-engine <${tool.engines.join("|")}>.`);
    return null;
  }
  if (engine !== "other" && !tool.engines.includes(engine)) die(`${tool.label} is supported here with ${tool.engines.join(", ")}, not ${engine}; pass --database custom with --migrate and --migrations`);

  // The first secret is what the tool connects with. A pooled address next to it gets the same value, so it is no secret to set.
  const [first, ...rest] = detected?.secrets ?? [];
  if (!first && id !== "custom" && !args["database-secret"] && !same.databaseSecrets) note(`No setting was found that ${tool.label} reads its address from. Make its configuration read DATABASE_URL, or pass --database-secret <the setting's name>.`);
  const secrets = args["database-secret"] ?? same.databaseSecrets ?? [first ?? "DATABASE_URL", ...rest.filter((n) => !isUrl(n))];
  const aliases = [first, ...rest].filter((n) => n && isUrl(n) && !secrets.includes(n));
  for (const n of [...secrets, ...aliases]) if (!secretName.test(n) || n.startsWith("GITHUB_")) die(`"${n}" is not a secret name this blueprint accepts`);

  const e = ENGINES[engine];
  if (options.image && (!e.image || !/^[a-z0-9][A-Za-z0-9._/:@-]*$/.test(options.image))) die(`--database-image "${options.image}" cannot be used with ${engine}`);
  const testUrl = line("database-test-url", options.testUrl ?? tool.testUrl?.(engine, manifests) ?? e.url ?? "none");
  const stack = tool.needs ? stacks.filter((s) => s.name === tool.needs) : id === "custom" ? stacks : [];
  if (tool.needs && !stack.length) die(`${tool.label} needs the project's ${tool.needs} packages, but no ${tool.needs} lockfile or manifest was found in the repository root`);
  const context = { ...detected, dir, engine, migrate: options.migrate, exec: stack[0]?.exec ?? "", secret: secrets[0], url: `"$${secrets[0]}"` };
  const provider = detected?.provider ?? PROVIDERS.find(({ name, shape, engines }) => (shape.test(manifests) && (engines ?? SQL).includes(engine)) || (name === "Supabase" && id === "supabase"));
  const constants = tool.env?.(context) ?? {};
  const test = { [secrets[0]]: testUrl, ...Object.fromEntries(aliases.map((n) => [n, testUrl])), ...Object.fromEntries(secrets.slice(1).map((n) => [n, "throwaway"])), ...constants };
  const live = { ...Object.fromEntries(secrets.map((n) => [n, `\${{ secrets.${n} }}`])), ...Object.fromEntries(aliases.map((n) => [n, `\${{ secrets.${secrets[0]} }}`])), ...constants };
  return {
    id,
    label: tool.label,
    engine,
    engineLabel: e.label,
    provider: provider?.name ?? null,
    hint: provider?.hint ?? "use a direct connection string, not a pooled one; the database must accept connections from GitHub's runners",
    dir,
    secrets,
    options: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)),
    rules: { dir, ...tool.rules({ ...detected, dir }) },
    tried: engine !== "other",
    // The stand-ins let migrations that name Supabase's own schemas run on a plain Postgres, whichever tool applies them.
    prelude: engine === "postgres" && provider?.name === "Supabase",
    service: e.image ? { image: options.image ?? e.image, port: e.port, health: e.health, env: e.env } : null,
    setup: [...(tool.setup?.() ?? []), ...stack.flatMap((s) => [...s.setup, ...s.install])],
    test: { env: test, ...tool.commands({ ...context, live: false }) },
    live: { env: live, ...tool.commands({ ...context, live: true }) },
  };
}
