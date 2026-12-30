# CI/CD blueprint

GitHub Actions for any repository. It looks at what is there (the language, the database and its migration tool, the
host) and writes workflows for exactly that. Where it cannot tell, it stops and names the option to pass.

```
feature branch ──PR──▶ develop (staging) ──PR──▶ main (production)
              checks                     checks
                          │                        │
                 migrate the database, the host deploys, check the site
```

| Part | What it does | Blocks a merge? |
| --- | --- | --- |
| Checks | The checks your project already has: lint, types, tests, build | Yes |
| Leaked secrets | No `.env` file or key-shaped text in the files | Yes |
| Migrations (if there are any) | Tries them all on a throwaway database of the same kind; refuses edits to merged ones | Yes |
| Release source | Only `develop` may merge into `main` | Yes |
| Migrate database | Applies pending migrations after a merge | |
| Check the site | After the host deploys, requests your pages | |
| Security scan | CodeQL and a dependency audit for each language, on push and weekly | No, it only reports |
| Dependabot | Weekly update pull requests into `develop`, without major versions | |

The host deploys the site through its own Git integration, or your own workflow does. Everything here is free on a public repository. On a private one with GitHub's Free plan, use `--no-codeql`; the checks still run, but branch rules and environments need a paid plan, so a failed check cannot stop a merge.

## What it recognises

**Languages**, from the files in the repository root. A repository with several gets all of them.

| Language | Package manager or build | Audit | CodeQL |
| --- | --- | --- | --- |
| Node | npm, pnpm, yarn, bun | not yarn | yes |
| Python | uv, Poetry, Pipenv, pip | uv, pip | yes |
| Go, Ruby, Rust | modules, Bundler, Cargo | yes | yes |
| PHP | Composer | yes | no |
| Java, Kotlin | Maven, Gradle | no | yes |
| .NET | dotnet | no | C# only |
| Anything else | pass each check with `--check` | no | no |

**Databases.** The cloud does not matter: Supabase, Neon, Amazon RDS, Google Cloud SQL, Azure, PlanetScale, Turso and
others are all reached by a connection string. What matters is the tool that applies the migrations:

| Tool | Recognised by | Secret (unless your config names another) |
| --- | --- | --- |
| `supabase` | `supabase/migrations/` | `SUPABASE_DB_URL` |
| `prisma` (6, 7 and 8) | Prisma's migrations | the name in your Prisma files |
| `drizzle` | `drizzle.config.*` with generated SQL | the name in that file |
| `d1` (Cloudflare) | `database_name` in the Wrangler file | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| `alembic` | `alembic.ini` | the name in `env.py` |
| `django` | `manage.py` and `migrations/` | `DATABASE_URL` |
| `rails` | `db/migrate/` | `DATABASE_URL` |
| `laravel` | `database/migrations/` | `DB_URL` |
| `flyway` | `V1__name.sql` files | `FLYWAY_URL`, a JDBC address with the user and password in it |
| `golang-migrate`, `goose`, `dbmate` | their `.sql` files | `DATABASE_URL` |
| `custom` | you pass `--migrate` and `--migrations` | `DATABASE_URL` |

The throwaway database is PostgreSQL, MySQL, MariaDB, SQL Server, MongoDB or SQLite. For any other kind, pass
`--database-engine other`: migrations are still protected and applied, but not tried first.

Knex, Sequelize, TypeORM, Entity Framework, Liquibase, Atlas, Diesel and migrate-mongo are recognised but need their
command from you, because it depends on the project. `init` suggests one. For example:

```sh
node <path>/ci-cd/init.mjs --migrate 'npx knex migrate:latest --env production' --migrations db/migrations --database-engine postgres
```

**Hosts.** Any host that reports to GitHub, as a commit status, a check or a deployment. `Vercel` is recognised from
`vercel.json` or a `@vercel/` package. For another, open a deployed commit on GitHub, read the name next to its green tick, and pass
it as `--deploy-status "<name>"`. If your own workflow deploys, that is its job's name. If nothing is reported, pass `none`.

## Install

Needs Node 22 or later, git, and the `gh` CLI signed in as a repository admin.

**1. Plan, then write.** `aa init` (this repository's README) runs this together with the feature pipeline, and writes straight away. For the CI/CD alone, from the repository root, on a new branch (or `npx github:keefhub/agents-assemble cicd` in place of `node <path>/ci-cd/init.mjs`):

```sh
node <path>/ci-cd/init.mjs --production main \
  --production-url https://example.com --staging-url https://staging.example.com --deploy-status "<name>"
```

That only shows the plan. Run the checks it lists, since one that fails today will fail in CI. Then run it again with `--write`. It never replaces a file it did not make.

**2. Set up GitHub.** Both branches must exist on GitHub. This also shows a plan until you add `--apply` (without the package, run `node <path>/ci-cd/github-setup.mjs`):

```sh
npx aa github-setup --repo owner/name
```

**3. With a database only.** In Settings > Environments, set the secret that `init` printed on `staging` and on `production`, each to that database's own connection string. Migrations need a direct connection, not a transaction pooler, and one that works from outside the provider's network. `init` prints what that means for your provider: on Supabase it is the *Session pooler* string (port 5432), on Neon the one without `-pooler`.

Then see what would run on each database. The command is under `Show what is pending` in `.github/workflows/cicd.yml`; run it on your machine with the secret's name set to that connection string. For a tool without that step, look at its table of applied migrations.

If it lists a migration whose tables are already there, and the migration is not safe to run twice, stop. Record it as applied with your tool first (Supabase: `migration repair --status applied`, Prisma: `migrate resolve --applied`, Django: `migrate --fake`, Alembic: `stamp`, Flyway: `baseline`).

**4. Open a pull request** into `develop`. Merge it once `CI passed` is green.

**5. Turn on the branch rules.** Run step 2 with `--apply` again; it adds them now that the check exists.

**6. In your host's settings,** set `main` as the production branch and give `develop` your staging address. If the staging site is behind a login, save what lets a request through as the *repository* secret `SITE_BYPASS_HEADERS`, one `Name: value` on each line. On Vercel you can instead save the automation bypass secret as `VERCEL_BYPASS_SECRET`.

## Options of `init.mjs`

| Option | Default |
| --- | --- |
| `--production <branch>` | The remote's default branch, if known; otherwise required |
| `--staging <branch>` | `develop` |
| `--production-url`, `--staging-url` | None; a site without one is not checked |
| `--page </path>` (repeat) | `/` |
| `--check "<command>"` (repeat) | The checks found for each language |
| `--node-script <name>` (repeat) | Which `package.json` scripts are checks: typecheck, lint, test and build |
| `--node-version <x>` | The repository's version file, else 24. Other languages: their own version file |
| `--database <tool>\|none` | The migration tool found ([list](#what-it-recognises)) |
| `--database-engine <kind>` | From the tool's own files or the installed driver |
| `--database-secret <NAME>` (repeat) | See the table above. The first is the connection string; more are passed along, such as a token |
| `--migrate "<command>"`, `--migrations <folder>` | None; for a tool not in the list. The command reads the secret from the environment |
| `--database-image <image>` | A current image of that database; pass yours to match its version or extensions |
| `--database-test-url <address>` | The throwaway database's address, if your project needs another form |
| `--deploy-status <name>\|none` | `Vercel` when recognised, otherwise required with a site address |
| `--no-codeql` | CodeQL is on |
| `--target <folder>`, `--write`, `--update` | Current folder, off, off |

Choices are saved in `.github/cicd/config.json`. To change one, or to take a newer blueprint, run `init` again with `--update` (plus `--write` when you run `ci-cd/init.mjs` directly). For a false alarm from the leaked-secret check, add the file's path to `policyIgnore` there.

## Rules to keep

- **A migration must work with the code already live.** The host deploys at the same time as the migration, not after it. Add first, use it in the next release, remove last.
- **Never edit a merged migration.** Add a new one.
- **Merge `develop` into `main` with a merge commit.** A squash makes the branches drift apart.
- **Leave Dependabot *security* updates off** while `main` is the default branch. GitHub opens those against the default branch, where the release source check refuses them. The weekly updates and the audit cover this.
- **After Dependabot changes a workflow,** a later `init --update` puts back the version this blueprint pins.

## Limits

- The project must be in the repository root.
- The checks run without a database. If your tests need one, pass the ones that do not with `--check`.
- GitHub's runners must be able to reach the database. One that is only open inside a private network needs a self-hosted runner, which this does not set up.
- With Supabase, the throwaway Postgres has small stand-ins for its `auth` and `storage` schemas. A migration that needs more fails in CI.
- Django, Rails and Laravel start the whole app to migrate. If yours needs more settings to start, name each with `--database-secret`, after the connection string.
- A host can report success for a commit it skipped. The site check then warns that the pages are from an earlier commit.
- The leaked-secret check reads current files, not history.

## Changing the blueprint

`init.mjs` and the templates are generic, apart from recognising Vercel and its bypass secret. To support another language, add an entry to `stacks.mjs`; another migration tool, database or cloud, an entry to `databases.mjs`; and a case for it to `selftest.mjs`.

Run `node selftest.mjs`. With `actionlint` on the PATH it also checks every generated workflow.
