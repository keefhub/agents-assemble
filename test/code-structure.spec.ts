// Node only: `aa check-structure` and the gate hold new code to docs/code-structure.md.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { ROOT, SPEC, git, write } from "./support/factory-fixtures";

const GOOD: Record<string, string> = {
  "CLAUDE.md": "## Layout\n\n- `modules/orders`: orders\n- `modules/customers`: customers\n",
  "src/middleware.ts": 'import { NextResponse } from "next/server";\n',
  "src/app/layout.tsx": 'import "../styles/globals.css";\nimport { Header } from "@/components/layout/header";\n',
  "src/app/(admin)/orders/page.tsx": 'import { listOrders } from "@/modules/orders/orders.service";\nimport { OrderTable } from "@/features/orders/order-table";\nimport { createOrder } from "./actions";\n',
  "src/app/(admin)/orders/actions.ts": '"use server";\nimport { placeOrder } from "@/modules/orders/orders.service";\n',
  "src/app/api/orders/[id]/route.ts": 'import { handle } from "@/lib/http/handle";\nimport { getOrder } from "../../../../modules/orders/orders.service";\n',
  "src/features/orders/order-table.tsx": '"use client";\nimport type { Order } from "@/modules/orders/orders.types";\nimport { Button } from "@/components/ui/button";\nimport { useOrderFilters } from "./use-order-filters";\n// import { x } from "@/modules/orders/orders.service";\n',
  "src/features/orders/use-order-filters.ts": 'import { loadOrders } from "./orders.client";\nexport const refetch = () => query.refetch();\n',
  "src/features/orders/orders.client.ts": 'export const loadOrders = () => fetch("/api/orders");\n',
  "src/components/ui/button.tsx": 'import { cn } from "@/lib/utils";\n',
  "src/components/layout/header.tsx": "export {};\n",
  "src/modules/orders/orders.service.ts": 'import { findOrder } from "./orders.repository";\nimport { getCustomer } from "@/modules/customers/customers.service";\nimport { inTransaction } from "@/lib/db/transaction";\n',
  "src/modules/orders/orders.checkout.service.ts": "export {};\n",
  "src/modules/orders/orders.repository.ts": 'import { db } from "@/lib/db/client";\nimport type { Order } from "./orders.types";\n',
  "src/modules/orders/orders.validation.ts": 'import { z } from "zod";\n',
  "src/modules/orders/orders.types.ts": "export type Order = { id: string };\n",
  "src/modules/customers/customers.service.ts": "export {};\n",
  "src/lib/db/client.ts": 'import { createClient } from "@supabase/supabase-js";\n',
  "scripts/seed.ts": 'import pg from "pg";\n',
  "e2e/orders.spec.ts": 'import { db } from "../src/lib/db/client";\n',
};

function repo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aa-structure-"));
  git(dir, "init", "-q", "-b", "work");
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  for (const [f, body] of Object.entries(files)) write(dir, f, body);
  return dir;
}
function aa(dir: string, args: string[], env: Record<string, string> = {}): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "aa.mjs"), ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

test("STR-01: the structure the document describes passes, with and without src/", () => {
  const r = aa(repo(GOOD), ["check-structure"]);
  expect(r.out).toMatch(/^STRUCTURE: OK 1\d file\(s\) checked$/m);
  expect(r.status).toBe(0);
  const flat = Object.fromEntries(Object.entries(GOOD).filter(([f]) => f !== "src/middleware.ts" && !f.startsWith("e2e/")).map(([f, b]) => [f.replace(/^src\//, ""), b]));
  expect(aa(repo(flat), ["check-structure"]).out).toMatch(/^STRUCTURE: OK/m);
});

test("STR-02: each rule fails the file that breaks it", () => {
  const cases: [string, string, RegExp][] = [
    // Names and folders.
    ["src/app/orders/order-table.tsx", "", /routes only/],
    ["src/helpers/date.ts", "", /src\/helpers\/ is not a folder/],
    ["src/modules/orders.ts", "", /needs a domain folder/],
    ["src/modules/shared/shared.service.ts", "", /not a domain name/],
    ["src/modules/orders/index.ts", "", /a module holds only/],
    ["src/modules/orders/helpers.ts", "", /a module holds only/],
    ["src/modules/orders/orders.schema.ts", "", /orders\.validation\.ts/],
    ["src/modules/orders/refunds/refunds.service.ts", "", /no subfolders/],
    ["src/modules/refunds/refunds.service.ts", "", /no line in CLAUDE\.md/],
    ["src/features/orders/OrderCard.tsx", "", /a feature holds components/],
    ["src/features/orders/index.tsx", "", /a feature holds components/],
    // Pages and components.
    ["src/app/orders/page.tsx", '"use client";', /not "use client"/],
    ["src/app/orders/page.tsx", 'import { db } from "@/lib/db/client";', /only data access/],
    ["src/features/orders/order-card.tsx", 'import { listOrders } from "@/modules/orders/orders.service";', /as props from the page/],
    ["src/features/orders/order-card.tsx", 'import { save } from "@/app/orders/actions";', /server actions as props/],
    ["src/features/orders/order-card.tsx", 'import { Name } from "../customers/customer-name";', /another feature/],
    ["src/features/orders/order-card.tsx", 'const load = () => fetch("/api/orders");', /calls fetch/],
    ["src/components/ui/picker.tsx", 'import type { Order } from "@/modules/orders/orders.types";', /knows no domain/],
    // Backend.
    ["src/app/api/orders/route.ts", 'import { findOrder } from "@/modules/orders/orders.repository";', /call the service/],
    ["src/app/api/orders/route.ts", 'const x = await import("@/modules/orders/orders.repository");', /call the service/],
    ["src/modules/customers/customers.service.ts", 'import {\n  findOrder,\n} from "../orders/orders.repository";', /call the orders service/],
    ["src/modules/orders/orders.service.ts", 'import { createClient } from "@supabase/supabase-js";', /only data access/],
    ["src/modules/orders/orders.service.ts", 'import { cookies } from "next/headers";', /do not know Next\.js/],
    ["src/modules/orders/orders.service.ts", '"use server";', /belongs in app/],
    ["src/modules/orders/orders.repository.ts", 'import { placeOrder } from "./orders.service";', /only the business layer/],
    ["src/lib/auth/session.ts", 'import { getCustomer } from "@/modules/customers/customers.service";', /depends on no other layer/],
  ];
  const dir = repo(GOOD);
  for (const [file, body, want] of cases) {
    const before = GOOD[file];
    write(dir, file, `${body}\nexport {};\n`);
    const r = aa(dir, ["check-structure"]);
    expect(r.status, `${file}: ${body}`).toBe(1);
    expect(r.out.match(/^FAIL .*/gm), `${file}: ${body}`).toEqual([expect.stringMatching(want)]);
    if (before === undefined) fs.rmSync(path.join(dir, file));
    else write(dir, file, before);
  }
});

test("STR-03: the gate judges only what a Step adds, and only when codeStructure is on", () => {
  const old = 'import { db } from "@/lib/db/client";\n';
  const dir = repo({ "docs/features/demo/spec.md": SPEC, "src/a.ts": "export {};\n", "src/app/old/page.tsx": old, "src/helpers/old.ts": "export {};\n", "README.md": "x\n", ".claude/agents-assemble.json": "{}" });
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "before");
  const gate = () => aa(dir, ["check-task", "demo", "1"], { CHECK_SKIP_RUN: "1" }).out;
  write(dir, "src/app/old/page.tsx", old + "export const a = 1;\n");
  write(dir, "src/helpers/old.ts", "export const a = 1;\n");
  expect(gate()).not.toContain("STRUCTURE");

  write(dir, ".claude/agents-assemble.json", '{ "codeStructure": true }');
  expect(gate()).toMatch(/^PASS STRUCTURE /m);

  write(dir, "src/app/old/page.tsx", old + 'import { findOrder } from "@/modules/orders/orders.repository";\n');
  const bad = gate();
  expect(bad.match(/^FAIL STRUCTURE .*/gm)).toEqual([expect.stringContaining("src/app/old/page.tsx uses modules/orders/orders.repository")]);
  expect(bad).toMatch(/^MECH: FAIL$/m);
});
