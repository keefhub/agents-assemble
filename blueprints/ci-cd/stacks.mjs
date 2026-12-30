// The languages the blueprint knows. One entry says how to recognise a language in the repository root, set it up in CI,
// and which of the repository's own checks to run. To support another language, add an entry here; nothing else changes.
//
// An entry returns null when the language is not here, else:
//   setup     workflow lines that install the language        install  lines that then install the dependencies
//   checks    commands to run on every pull request           exec     prefix that runs a tool the project installed
//   audit     { setup, run } for the dependency audit, or null
//   dependabot, codeql   GitHub's own names for it, or null
const ACTIONS = {
  node: "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0",
  pnpm: "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1",
  bun: "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0",
  python: "actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0",
  uv: "astral-sh/setup-uv@36300bab3f61b84e19f32b6bd26b7897f3c7e951 # v10.4.2",
  go: "actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5 # v7.1.0",
  ruby: "ruby/setup-ruby@34b365e1e32b15356c6b9ac5c747c8bcfc9ffd5b # v1.353.0",
  php: "shivammathur/setup-php@c91f2a269170e088f7ac26baf75b2ed61772ce8a # 2.41.0",
  java: "actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880 # v6.3.0",
  dotnet: "actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73 # v6.1.0",
};
export const use = (action, ...inputs) => [`      - uses: ${ACTIONS[action]}`, ...(inputs.length ? ["        with:", ...inputs.map((i) => `          ${i}`)] : [])];
export const run = (command) => [`      - run: ${command}`];

function node({ has, text, die, note, ignored, args, old, alone }) {
  if (!has("package.json")) return null;
  const pkg = JSON.parse(text("package.json"));
  const locks = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"].filter(has);
  if (!locks.length) {
    if (alone) die("no lockfile in the repository root; run your package manager's install and commit the lockfile first");
    note("package.json has no lockfile, so CI does not set up Node. Commit one and run init again if Node matters here.");
    return null;
  }
  if (locks.length > 1) die(`more than one lockfile (${locks.join(", ")}); keep the one you use`);
  if (ignored(locks[0])) die(`${locks[0]} is ignored by git, so CI would not have it`);
  const pm = { p: "pnpm", y: "yarn", b: "bun" }[locks[0] === "package-lock.json" ? "" : locks[0][0]] ?? "npm";
  const berry = pm === "yarn" && /^__metadata:/m.test(text("yarn.lock"));
  const pinned = typeof pkg.packageManager === "string" && pkg.packageManager.startsWith(`${pm}@`);
  if (pm === "pnpm" && !pinned) die('pnpm needs a "packageManager": "pnpm@<version>" field in package.json, so CI uses your version');
  if (berry && !pinned) die('this yarn version needs a "packageManager": "yarn@<version>" field in package.json, so CI uses your version');

  let version = args["node-version"] ?? old.nodeVersion ?? null;
  if (version !== null && !/^[0-9]+(\.[0-9x]+){0,2}$/.test(version)) die(`--node-version "${version}" is not a version such as 24`);
  const versionFile = [".nvmrc", ".node-version"].find(has);
  if (!version && !versionFile) {
    if (pkg.engines?.node) note(`Node comes from engines.node in package.json (${pkg.engines.node}).`);
    else {
      version = "24";
      note("No Node version was found in the repository, so 24 is used. Pass --node-version to change it.");
    }
  }
  const setup = [
    ...(pm === "pnpm" ? use("pnpm") : []),
    ...(pm === "bun" ? use("bun", ...(pinned ? ["bun-version-file: package.json"] : has(".bun-version") ? ["bun-version-file: .bun-version"] : [])) : []),
    ...use("node", version ? `node-version: "${version}"` : `node-version-file: ${versionFile ?? "package.json"}`, berry || pm === "bun" ? "package-manager-cache: false" : `cache: ${pm}`),
    ...(berry ? run("corepack enable") : []),
  ];
  const scripts = pkg.scripts ?? {};
  const wanted = args["node-script"] ?? [["typecheck", "type-check"], ["lint"], ["test"], ["build"]].map((group) => group.find((n) => scripts[n])).filter(Boolean);
  const audit = { npm: "npm audit --audit-level=high", pnpm: "pnpm audit --audit-level high", bun: "bun audit --audit-level=high" }[pm];
  return {
    version,
    setup,
    install: run({ npm: "npm ci", pnpm: "pnpm install --frozen-lockfile", yarn: berry ? "yarn install --immutable" : "yarn install --frozen-lockfile", bun: "bun install --frozen-lockfile" }[pm]),
    checks: wanted.filter((n) => !(n === "test" && /no test specified/.test(scripts.test))).map((n) => `${pm} run ${n}`),
    exec: { npm: "npx --no-install ", pnpm: "pnpm exec ", yarn: "yarn run ", bun: "bun x --no-install " }[pm],
    audit: audit ? { setup, run: audit } : null,
    dependabot: pm === "bun" ? "bun" : "npm",
    codeql: "javascript-typescript",
  };
}

function python({ has, text, files, note, manifests }) {
  const manager = has("uv.lock") ? "uv" : has("poetry.lock") ? "poetry" : has("Pipfile.lock") ? "pipenv" : has("requirements.txt") || has("pyproject.toml") ? "pip" : null;
  if (!manager) return null;
  const project = has("pyproject.toml") ? text("pyproject.toml") : "";
  const versioned = has(".python-version") ? ["python-version-file: .python-version"] : /^\s*(requires-python|python)\s*=/m.test(project) ? ["python-version-file: pyproject.toml"] : ['python-version: "3.13"'];
  if (versioned[0].startsWith("python-version:") && manager !== "uv") note("No Python version was found in the repository, so 3.13 is used. Add a .python-version file to change it.");
  const poetry = manager === "poetry" ? text("poetry.lock").match(/generated by Poetry ([0-9.]+)/)?.[1] : null;
  const wants = (tool) => new RegExp(`\\b${tool}\\b`).test(manifests);
  const requirements = files.filter((f) => /^(requirements([-_.](dev|test|tests))?|(dev|test)[-_]requirements)\.txt$/.test(f)).sort();
  const extras = /^\[project\.optional-dependencies\]([\s\S]*?)(^\[|$(?![\s\S]))/m.exec(project)?.[1].match(/^(dev|test|tests)(?=\s*=)/gm) ?? [];
  const setup = {
    uv: () => use("uv"),
    poetry: () => [...run(`pipx install poetry${poetry ? `==${poetry}` : ""}`), ...use("python", ...versioned, "cache: poetry")],
    pipenv: () => [...run("pipx install pipenv"), ...use("python", ...versioned, "cache: pipenv")],
    pip: () => use("python", ...versioned, "cache: pip", `cache-dependency-path: ${requirements.length ? "'*requirements*.txt'" : "pyproject.toml"}`),
  }[manager]();
  const exec = { uv: "uv run --frozen ", poetry: "poetry run ", pipenv: "pipenv run ", pip: "" }[manager];
  return {
    setup,
    install: run({
      uv: "uv sync --frozen",
      poetry: "poetry install --no-interaction",
      pipenv: "pipenv sync --dev",
      pip: requirements.length ? `python -m pip install ${requirements.map((f) => `-r ${f}`).join(" ")}` : `python -m pip install -e '.${extras.length ? `[${extras.join(",")}]` : ""}'`,
    }[manager]),
    checks: [
      wants("ruff") && "ruff check .",
      wants("mypy") && (has("mypy.ini") || /^\[tool\.mypy/m.test(project)) && "mypy .",
      wants("pytest") || has("pytest.ini") ? "pytest" : has("manage.py") && "python manage.py test",
    ].filter(Boolean).map((c) => exec + c),
    exec,
    audit: {
      uv: { setup, run: "uv export --frozen --no-emit-project --quiet -o cicd-requirements.txt && uvx pip-audit==2.10.1 --disable-pip -r cicd-requirements.txt" },
      pip: requirements.includes("requirements.txt") ? { setup, run: "pipx run pip-audit==2.10.1 -r requirements.txt" } : null,
    }[manager] ?? null,
    dependabot: manager === "uv" ? "uv" : "pip",
    codeql: "python",
  };
}

function go({ has }) {
  if (!has("go.mod")) return null;
  const setup = use("go", "go-version-file: go.mod");
  return {
    setup,
    install: run("go mod download"),
    checks: ["go vet ./...", "go build ./...", "go test ./..."],
    exec: "",
    audit: { setup, run: "go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./..." },
    dependabot: "gomod",
    codeql: "go",
    codeqlBuild: "autobuild", // CodeQL cannot read Go without building it
  };
}

function ruby({ has, text, note, manifests }) {
  if (!has("Gemfile")) return null;
  const known = [".ruby-version", ".tool-versions", "mise.toml"].some(has);
  const version = known ? null : (has("Gemfile.lock") ? text("Gemfile.lock") : "").match(/^\s+ruby (\d+\.\d+\.\d+)/m)?.[1] ?? "3.4";
  if (version === "3.4") note("No Ruby version was found in the repository, so 3.4 is used. Add a .ruby-version file to change it.");
  const inputs = version ? [`ruby-version: "${version}"`] : [];
  return {
    setup: use("ruby", ...inputs, "bundler-cache: true"), // this also installs the gems
    install: [],
    checks: [has(".rubocop.yml") && "bundle exec rubocop", /\brspec(-rails)?\b/.test(manifests) ? "bundle exec rspec" : has("bin/rails") && has("test") ? "bin/rails test" : has("Rakefile") && has("test") && "bundle exec rake test"].filter(Boolean),
    exec: "bundle exec ",
    audit: has("Gemfile.lock") ? { setup: use("ruby", ...inputs), run: "gem install bundler-audit -v 0.9.3 && bundle-audit check --update" } : null,
    dependabot: "bundler",
    codeql: "ruby",
  };
}

function php({ has, text, note }) {
  if (!has("composer.json")) return null;
  const composer = JSON.parse(text("composer.json"));
  const version = String(composer.config?.platform?.php ?? composer.require?.php ?? "").match(/\d+\.\d+/)?.[0] ?? "8.4";
  if (!composer.config?.platform?.php && !composer.require?.php) note("No PHP version was found in composer.json, so 8.4 is used.");
  const setup = use("php", `php-version: "${version}"`, "coverage: none");
  const scripts = composer.scripts ?? {};
  const named = [["lint", "cs"], ["analyse", "analyze", "phpstan", "stan"], ["test", "tests"]].map((group) => group.find((n) => scripts[n]));
  const checks = named.filter(Boolean).map((n) => `composer run-script ${n}`);
  if (!named[2]) {
    if (has("artisan") && has("tests")) checks.push("php artisan test");
    else if (["phpunit.xml", "phpunit.xml.dist", "phpunit.dist.xml"].some(has)) checks.push("vendor/bin/phpunit");
  }
  return {
    setup,
    install: run("composer install --no-interaction --prefer-dist --no-progress"),
    checks,
    exec: "vendor/bin/",
    audit: has("composer.lock") ? { setup, run: "composer audit --locked" } : null,
    dependabot: "composer",
    codeql: null, // CodeQL does not read PHP
  };
}

function java({ has, note, files }) {
  const maven = has("pom.xml");
  if (!maven && !["build.gradle", "build.gradle.kts"].some(has)) return null;
  const versionFile = [".java-version", ".sdkmanrc"].find(has);
  if (!versionFile) note("No Java version file was found, so 21 is used. Add a .java-version file to change it.");
  return {
    setup: use("java", "distribution: temurin", versionFile ? `java-version-file: ${versionFile}` : 'java-version: "21"', `cache: ${maven ? "maven" : "gradle"}`),
    install: [],
    checks: [maven ? `${has("mvnw") ? "./mvnw" : "mvn"} --batch-mode verify` : `${has("gradlew") ? "./gradlew" : "gradle"} build`],
    exec: "",
    audit: null,
    dependabot: maven ? "maven" : "gradle",
    codeql: "java-kotlin",
    codeqlBuild: files.some((f) => f.endsWith(".kt")) ? "autobuild" : "none", // Kotlin has to be built
  };
}

function dotnet({ has, text, files, note }) {
  if (!files.some((f) => /^[^/]+\.(sln|slnx|csproj|fsproj)$/.test(f))) return null;
  const versions = new Set(files.filter((f) => /\.(cs|fs)proj$|(^|\/)Directory\.Build\.props$/.test(f)).flatMap((f) => [...text(f).matchAll(/\bnet(\d+\.\d+)\b/g)].map((m) => m[1])));
  if (!has("global.json") && !versions.size) note("No .NET version was found in the repository, so the runner's own is used. Add a global.json to change it.");
  return {
    setup: has("global.json") ? use("dotnet") : versions.size ? use("dotnet", "dotnet-version: |", ...[...versions].sort().map((v) => `  ${v}.x`)) : [],
    install: run("dotnet restore"),
    checks: ["dotnet build --no-restore", "dotnet test --no-build"],
    exec: "",
    audit: null,
    dependabot: "nuget",
    codeql: files.some((f) => f.endsWith(".cs")) ? "csharp" : null,
  };
}

function rust({ has }) {
  if (!has("Cargo.toml")) return null;
  const locked = has("Cargo.lock") ? " --locked" : "";
  return {
    setup: [], // rustup is on the runner and installs what rust-toolchain.toml asks for
    install: [],
    checks: [`cargo build${locked}`, `cargo test${locked}`],
    exec: "",
    audit: locked ? { setup: [], run: "cargo install cargo-audit --locked && cargo audit" } : null,
    dependabot: "cargo",
    codeql: "rust",
  };
}

const STACKS = { "Node": node, "Python": python, "Go": go, "Ruby": ruby, "PHP": php, "Java": java, ".NET": dotnet, "Rust": rust };

export function detectStacks(repo) {
  const others = Object.entries(STACKS).filter(([name]) => name !== "Node").map(([name, find]) => [name, find(repo)]).filter(([, s]) => s);
  const first = node({ ...repo, alone: !others.length });
  return [...(first ? [["Node", first]] : []), ...others].map(([name, s]) => ({ name, ...s }));
}
