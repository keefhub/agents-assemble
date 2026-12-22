# Code structure: pages and backend

Where code goes in a Next.js app, and which file may call which. It applies to a repository whose
`.claude/agents-assemble.json` has `"codeStructure": true`. Read it before you add or move a file under `src/`.

A domain has one name everywhere. For `orders`, the page is in `app/orders/`, its screens are in `features/orders/`
and its backend is in `modules/orders/`.

```
src/
├── app/                              routes only: file names Next.js knows, plus actions.ts
│   ├── orders/
│   │   ├── page.tsx                  page: loads the data, puts the screen together
│   │   ├── loading.tsx, error.tsx
│   │   └── actions.ts                controller: server actions
│   └── api/orders/
│       ├── route.ts                  controller: GET list, POST create
│       └── [id]/cancel/route.ts      controller: POST cancel
│
├── features/                         frontend, one folder per domain
│   └── orders/
│       ├── order-table.tsx           exports OrderTable
│       ├── order-form.tsx
│       ├── use-order-filters.ts      a hook: state and behaviour without markup
│       └── orders.client.ts          the only file here that calls the API from the browser
│
├── components/                       frontend with no domain
│   ├── ui/                           button, dialog, table
│   └── layout/                       header, sidebar
│
├── modules/                          backend, one folder per domain
│   └── orders/
│       ├── orders.service.ts         business layer
│       ├── orders.repository.ts      data access layer
│       ├── orders.validation.ts      the shape of what comes in (not the database)
│       └── orders.types.ts           the domain's own types
│
├── lib/                              technical code with no domain
│   ├── db/client.ts                  the only database client
│   ├── db/transaction.ts             the transaction helper the business layer may use
│   ├── auth/session.ts
│   ├── errors.ts                     NotFoundError, RuleError
│   └── http/handle.ts                turns errors into responses
│
└── styles/
```

A repository without `src/` has the same folders at its root. Create a file only when it is needed; no empty
placeholders.

## Who may call whom

    page, controller  →  business  →  data access  →  database
    page  →  feature components  →  shared components

| Layer | Does | Never does |
| --- | --- | --- |
| Page (`page.tsx`, `layout.tsx`) | Loads data by calling a service, checks that the visitor is signed in, passes data and actions to feature components | Business rules, database calls, `"use client"` |
| Controller (`route.ts`, `actions.ts`) | Checks the shape of the request, identifies the caller, calls one service function, turns the result into a response | Business rules, database calls |
| Feature component (`features/`) | Shows one domain's data and takes its input | Import a service, a repository, `app/` or another feature |
| Shared component (`components/`) | Looks and basic behaviour | Know any domain |
| Business (`*.service.ts`) | Rules, permissions, calculations, transactions | Touch HTTP, cookies, Next.js or the database client |
| Data access (`*.repository.ts`) | Queries; turns rows into the domain's types | Decide anything, call a service |
| `lib/` | Technical plumbing | Import a module or a feature, hold a business rule |

## Rules for pages

1. **A page is thin.** It loads, then hands over to feature components. Markup beyond the page's arrangement is a
   feature component.
2. **Data comes down as props.** The page calls `listOrders(user)` and renders `<OrderTable orders={orders} />`.
3. **Server actions come down as props too:** `<OrderForm onSave={createOrder} />`. A feature never imports `app/`.
4. **Calls from the browser** go in the feature's `<domain>.client.ts`. No component or hook calls `fetch` itself.
5. **A feature never imports another feature.** The page places them side by side. A piece two features need, with no
   domain in it, moves to `components/`.
6. **One component per file,** named after it in kebab-case: `order-table.tsx` exports `OrderTable`. Small private
   parts may stay in the same file.
7. **`"use client"` goes as low as possible:** on the component that needs it, never on a page or layout.
8. A feature may import its module's types and validation, so the form and the server check the same shape.

## Rules for the backend

1. **No layer is skipped,** even for a simple read.
2. **Shape is checked in the controller, rules in the business layer.** "Is a valid address" is shape. "Is not already
   taken" is a rule.
3. **Permissions are decided in the business layer,** so every way in is covered. Hiding a button is not a permission.
4. **A module never uses another module's repository.** It calls that module's service.
5. **Functions, not classes.** No interface or dependency injection until there is a second implementation.
6. **The business layer throws named errors** (`NotFoundError`). `lib/http/handle.ts` turns them into status codes, in
   one place. Database error text never reaches the user.

```ts
// app/api/orders/[id]/cancel/route.ts
export const POST = handle(async (req, { params }) => {
  const user = await requireUser(req);
  const { id } = orderIdSchema.parse(await params);
  return Response.json(await cancelOrder(user, id));
});

// modules/orders/orders.service.ts
export async function cancelOrder(user: User, id: string): Promise<Order> {
  const order = await findOrder(id);
  if (!order || order.userId !== user.id) throw new NotFoundError("Order");
  if (order.status === "shipped") throw new RuleError("A shipped order cannot be cancelled");
  return setOrderStatus(id, "cancelled");
}
```

## Database changes

The code is split by domain; the database is not. Every table change, whatever its domain, is a migration in the one
folder `supabase/migrations/`. Domains share a database and refer to each other's tables, so the changes need one
order, and CI/CD applies only that folder. Never put a migration in `modules/`.

    supabase/migrations/
    ├── 20261222090000_customers_create.sql
    ├── 20261222091500_orders_create.sql
    └── 20261223100000_orders_add_status.sql

- **Name it `<timestamp>_<domain>_<change>.sql`,** the domain in snake_case and the timestamp 14 digits, later than every
  migration already there. If another branch merges a later one first, rename yours with a new timestamp.
- **One migration changes one domain** where it can, and is in the same pull request as the code that needs it.
- **It must work with the code already live,** because the site deploys at the same time. Add first, use it in the next
  release, remove last.
- **Never edit a merged migration.** Add a new one.

A repository with another migration tool keeps that tool's one folder and follows the same rules.

## Naming, so a file is found without searching

- **A domain is a business noun, in the plural, in kebab-case:** `orders`, `gift-cards`. Never `common`, `shared`,
  `utils`, `helpers`, `misc` or `core`.
- **A noun with its own data and rules is its own domain.** Refunds go in `modules/refunds/`, not in `modules/orders/`.
- **A module holds only `<domain>.<role>.ts`,** the role being `service`, `repository`, `validation` or `types`. No other
  file and no subfolder.
- **Split a service or repository at about 300 lines, by action:** `orders.checkout.service.ts`.
- **No `index.ts` that only re-exports.** Import the file that holds the code.
- **`CLAUDE.md` § Layout has one line per module,** and a Step that adds a module lists `CLAUDE.md` in its Files:

  ```markdown
  - `modules/orders`: placing, cancelling and tracking orders. Tables: orders, order_items
  ```

## Existing code

New files and new imports follow this. Do not move old code just to fit; move it when a feature already changes it.

## What is checked by script

The gate (`npm run check:task`) judges the files a Step changed, and in a file that already existed only what the Step
added to it. It checks folders, file names, the imports in the tables above, `fetch` and `"use client"`, and that
`CLAUDE.md` lists the module. `npx aa check-structure` checks the whole repository, old code included.

The rest is for the reviewers: whether a page or controller holds a business rule, whether permissions are in the
business layer, whether a migration is named and split as above, and whether something deserves a domain of its own.
