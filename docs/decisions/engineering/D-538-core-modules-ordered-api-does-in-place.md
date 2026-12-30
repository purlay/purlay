# D-538. The core's modules have an order, and what the API does out of its place only gets less — amends D-475

**Decided (2026-12-30, #2325).** `ARCHITECTURE.md` §4 said which layer calls which, and not which of the core's
18 modules may use which: six cycles had grown between their folders. It also said that a door validates, calls one service and
answers, and that who may do what is asked of the policy. Nothing held that, so each new feature copied what stood beside it.

**What changed.**

1. **The core's modules are ordered.** A folder of `apps/api/src/modules/` imports only those before it, types included. The
   order, from `auth` to `administration`, is `CORE_MODULE_ORDER` in `scripts/core-module-order.ts`, and a new folder takes its
   place there before it is imported. The 14 imports against it that are left are `REVERSE_IMPORTS` beside it; an import that
   is gone is taken off, and a new one is refused. Tests may import any module.
2. **Four things the API does out of its place are counted**, by the syntax tree and not by a search of the text:

   | Counted | Where | Sites | Files |
   | --- | --- | --- | --- |
   | a workspace role compared by its name (`===`, a `case`, a list of roles asked) | `apps/api/src`, but the policy (`platform/module-kit/permissions.ts`) | 95 | 34 |
   | a transaction opened | the doors: `ingress/`, `realtime/`, a module's `http/` | 149 | 55 |
   | a publish made | the doors | 48 | 25 |
   | a query run | the doors | 6 | 6 |

   A role is asked by what it may do: a permission by `holds()`, or the function that answers the question. The service opens
   the transaction, and joins a caller's (`atomicallyIn`, `atomicallyAs`), runs its queries and publishes after its commit.
3. **A route whose answer is checked against no contract is counted too.** 216 of the 451 served routes are in `ENDPOINTS`,
   whose answers are held to their schemas by `endpoints.integration.test.ts` or the test it names; the other 235 are named, with why, in
   `apps/api/src/testing/endpoints-left-out.ts`. That number only goes down and every served route is in one of the two, so a
   new route goes into the table and the share only goes up. The list no longer takes a prefix, under which a new route would have
   passed unseen, and the routes are read with the compiler's parser: one registered by a path written elsewhere, or for any
   method, fails.
4. **The numbers are in the list of D-475**, `scripts/size-ceilings.json`, for each file, and what holds it holds them: lint
   (`purlay/api-roles`, `purlay/api-doors`, `purlay/api-contracts`) refuses one more, `size:ratchet` a number that was raised, a new entry, and
   a pull request that took a site away and left the number; `size:lower` writes the lower one. A file that moves brings its
   entry, a plain revert is let through, and a comment cannot disable the rules. A site may be exchanged for another in the same file.

**What the rules do not see.** A rank compared by number, a role in a query's `where`, and a role that a function of another
file compares. A helper of a door that opens the transaction for many handlers is one site, and so is one whose callers are
other files. A handle's `.transaction()` and a bus's `.publish()` are known by their names, so another thing's method of that name would count; there is
none today. `'member'` is a kind of access as well as a role, and a comparison is taken for the first when what is compared is named
`accessKind` or `access_kind`; under another name it would count.

**What it asks.** A feature that adds a door's handler gives its transaction to a service, and a new file has no entry. The
module generator writes it so. A redirect, or a route of another machine's protocol, cannot be described in the table today: the
first new one teaches the table to say it (`EndpointSpec`), and does not go on the list.

**Rejected.**

- *A list and a command of its own*: the same ratchet written twice, as D-498 found.
- *`no-restricted-syntax` with a disable for each site of today*: 298 comments, and a new one would look like the old.
- *Asking the types what a role is*: `size:ratchet` measures a file alone, without its types, and the two would count
  differently. The names were enough: every role, publish and query found was read, and every transaction by the helper that opens it, and none was false.
- *One number for the whole API*: two changes that each take one away would conflict, and a message could not name the file.
- *Mending today's sites first*: the numbers would go on growing meanwhile.

**Cost of reversing.** Small: three blocks in `eslint.config.mjs`, `scripts/api-counts.mjs`, five measures and their entries; for
the order, `scripts/core-module-order.ts` and its test.
