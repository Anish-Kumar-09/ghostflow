# Design Document: dynamo-interpreter

## Overview

`engine/` (`@reality-twin/engine`) becomes a pure TypeScript library that reads DYNAMO model text, checks it, runs it and renders line-printer plots. Data flows one way: `parse` → `check` → `run` → `linePrint`, and `prettyPrint` turns an AST back into text. Every exported function depends only on its arguments: no I/O, no clock, no ambient randomness and no module-level mutable state. NOISE draws from a generator that each run builds from the caller's Seed.

This document designs against `requirements.md` (12 requirements, 100 criteria). It cites criteria by number (for example 2.12) instead of restating them.

### Named choices

The NOISE generator and the canonical serialization fix NOISE values and Run_IDs, so changing either needs a new Engine_Semantics_Version (Requirement 10.4). SHA-256 and UTF-8 are fixed by their standards: any correct replacement gives the same digests.

| Choice | Decision | Reason |
|---|---|---|
| NOISE generator (9.8) | mulberry32: 32-bit state set from the Seed by ToInt32, value `(u - 2^31) / 2^32` | Uses only `Math.imul`, shifts and integer adds; exact in every engine; period 2^32 |
| SHA-256 (10.1) | fast-sha256 1.3.0 (Dmitry Chestnykh, Unlicense), vendored to `engine/src/hash/sha256.ts` and trimmed to the hash function | Single file, no imports, no host APIs |
| UTF-8 for hashing (10.2) | Own encoder `engine/src/hash/utf8.ts` | `TextEncoder` is not declared for the library: `lib` is `ES2022` and TypeScript 7 defaults `types` to `[]` |
| Canonical serialization (10.3) | Exactly the lines of 10.3; numbers via `String(x)`; -0 written `0`; override lines sorted by code units | Fixed by the requirement |
| Engine_Semantics_Version | `1` | First version; the Reference_Run records it |
| Import specifiers | Relative, with the `.ts` extension (`./parse/parse.ts`) | Node type stripping resolves only real file names |
| Fixture_Generator run | `node scripts/fixture-reference.ts` (Node type stripping) | `tsc -b` emits declarations only, so there is no JavaScript to run |
| Expression and unit parsers | Iterative, with explicit stacks | A 2 000-character Body cannot exhaust the call stack (3.4) |
| Reference_Model SPEC | DT 0.0625, LENGTH 100, PRTPER 5, PLTPER 2 (weeks) | DT is 1/32 of the shortest time constant; see Reference_Model |

### Toolchain facts the design relies on

Checked on the dev machine on 2026-11-17 with probe projects in a temporary directory:

- Versions: TypeScript 7.0.2, Node 22.22.0, Vitest 5.1.0 (Vite 8.3.8), fast-check 4.10.2, @types/node 22.20.5.
- `tsconfig.base.json` sets `module: ESNext`, `moduleResolution: bundler`, `verbatimModuleSyntax`, `isolatedModules`, `noUncheckedIndexedAccess` and `emitDeclarationOnly`. `tsc -b` therefore writes only `.d.ts` files to `engine/dist/`.
- TypeScript 7 defaults `types` to `[]`. A project without `"types": ["node"]` sees no Node globals, and `import 'node:fs'` fails with TS2591. With `lib: ["ES2022"]` it also sees no `TextEncoder` and no `console` (TS2304, TS2584).
- `.ts` import specifiers fail with TS5097 unless `allowImportingTsExtensions` is set; the option is legal here because `emitDeclarationOnly` is set. A project that references such a project builds with `tsc -b` whether it imports `.ts` or `.js` specifiers.
- `erasableSyntaxOnly` exists in TypeScript 7.0.2 and rejects enums, namespaces and parameter properties (TS1294).
- Node 22.22 runs `.ts` files directly, without a flag and without a warning: type stripping is on by default since 22.18. Node resolves only real file names, so `./x.js` pointing at `x.ts` fails with `ERR_MODULE_NOT_FOUND`. The script passes no type-stripping flag, because newer Node lines rename it (the current documentation lists `--no-strip-types`).

Sources: [Node.js TypeScript support](https://nodejs.org/api/typescript.html), [Node.js 22.18.0 release notes](https://nodejs.org/en/blog/release/v22.18.0), [TSConfig `allowImportingTsExtensions`](https://www.typescriptlang.org/tsconfig/#allowImportingTsExtensions), [TSConfig `erasableSyntaxOnly`](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly).

## Architecture

### Data flow

```mermaid
flowchart LR
  TXT["Model_Text"] --> PARSE["parse()"]
  PARSE -- "ok: false" --> PD["Parser Diagnostics"]
  PARSE -- "ParsedModel: AST and Normalized_Model_Text" --> CHECK["check()"]
  PARSE -. "AST" .-> PP["prettyPrint()"]
  PP -. "Model_Text" .-> TXT
  CHECK -- "ok: false" --> CD["Checker Diagnostics"]
  CHECK -- "CheckedModel" --> RUN["run(model, options)"]
  CHECK -- "CheckedModel" --> LIST["listGivenConstants()"]
  RUN -- "ok: false" --> RE["Run_Error"]
  RUN -- "RunResult" --> LP["linePrint(result, plotIndex)"]
```

### Module layout

All paths are under `engine/src/`. Each file has one responsibility and stays under about 300 lines.

| File | Responsibility | Criteria |
|---|---|---|
| `index.ts` | Public API: named re-exports only | 1.3 |
| `version.ts` | `ENGINE_SEMANTICS_VERSION` | 10.4 |
| `text.ts` | Normalization, line split, blank-only trim, `compareCodeUnits` | 1.4, 2.1 |
| `ast.ts` | AST types | 3.1 |
| `diagnostics.ts` | Diagnostic type, code lists, `sortDiagnostics` | 3.3, 4.11 |
| `parse/parse.ts` | `parse()`: line loop, one Diagnostic per statement, result | 2.1–2.4, 3.1–3.3 |
| `parse/line.ts` | Keyword, Body and Comment of one line; Body alphabet | 2.2–2.5 |
| `parse/literal.ts` | Name and numeric literal scanning | 2.6 |
| `parse/expression.ts` | Iterative expression parser | 2.7, 2.8 |
| `parse/body.ts` | Equation, SPEC, PRINT and PLOT Body forms; form-error column | 2.9, 2.10, 2.12 |
| `parse/units-decl.ts` | Units_Declaration grammar in Comments | 2.11, 2.12 |
| `format/pretty-print.ts` | Pretty_Printer | 3.5, 3.6 |
| `format/number-text.ts` | Double → DYNAMO literal text | 3.6 |
| `check/check.ts` | `check()`: pass driver, Checked_Model assembly | 4.11, 5.1, 5.2 |
| `check/checked-model.ts` | Checked_Model types | 5.1, 5.2 |
| `check/symbols.ts` | Definitions, Kinds, duplicates, Reserved_Names | 4.1, 4.2 |
| `check/references.ts` | Table 1, form 1L, SPEC count, PRINT and PLOT | 4.2–4.6 |
| `check/builtins.ts` | Built-in argument rules | 4.7–4.10 |
| `check/order.ts` | Dependency graphs, ordering, cycle Diagnostics | 5.1–5.4 |
| `check/unit-algebra.ts` | Normalized unit forms | 6.3 |
| `check/unit-check.ts` | Declarations, unit derivation, mismatch reporting | 6.1, 6.2, 6.4–6.6 |
| `check/given-constants.ts` | `listGivenConstants()` | 7.6 |
| `run/types.ts` | Run options, Run_Result and Run_Error types | 10.6 |
| `run/run.ts` | `run()`: validation, step 0, step loop, result assembly | 7.1, 8.1–8.6 |
| `run/options.ts` | Settings, Seed and Override_Set validation | 7.1–7.4, 7.8 |
| `run/compile.ts` | Right side → closure; built-in functions | 8.4, 9.1–9.4, 9.9 |
| `run/stages.ts` | SMOOTH, DELAY1 and DELAY3 hidden stages; stage-time check | 7.5, 9.5–9.7 |
| `run/noise.ts` | mulberry32 | 9.8 |
| `run/output.ts` | Print data, plot data, auto-scale | 10.7–10.9 |
| `run/identity.ts` | Model_Hash, canonical serialization, Run_ID | 10.2, 10.3 |
| `hash/sha256.ts` | Vendored SHA-256 with its licence notice | 10.1 |
| `hash/utf8.ts` | UTF-8 encoder and hex formatting | 10.2 |
| `plot/line-printer.ts` | Line_Printer layout | 11.1–11.5 |
| `plot/plot-number.ts` | Nine-character number format | 11.6 |

Outside the library:

| Path | Content |
|---|---|
| `engine/src/**/*.test.ts` | Vitest tests, next to the module they test |
| `engine/src/testing/*.testutil.ts` | Shared generators and helpers (Test_Suite files, not run as tests) |
| `engine/scripts/reference-fixture.ts` | Fixture_Generator logic (`generateReference`) |
| `engine/scripts/fixture-reference.ts` | Fixture_Generator command-line entry |
| `engine/models/workforce-inventory.dyn` | Reference_Model |
| `engine/fixtures/workforce-inventory.run.json` | Reference_Run, written by a human only |

### Dependency direction

```mermaid
flowchart TD
  INDEX["index.ts"] --> PARSE["parse/"]
  INDEX --> FORMAT["format/"]
  INDEX --> CHECK["check/"]
  INDEX --> RUN["run/"]
  INDEX --> PLOT["plot/"]
  INDEX --> VERSION["version.ts"]
  PARSE --> CORE["ast.ts, diagnostics.ts, text.ts"]
  FORMAT --> CORE
  CHECK --> CORE
  RUN --> CORE
  RUN -- "types only" --> CHECK
  RUN --> HASH["hash/"]
  RUN --> VERSION
  PLOT -- "types only" --> RUN
  PLOT --> CORE
```

Rules for every library file:

- Imports use relative specifiers ending in `.ts` that resolve inside `engine/src` (1.1). Type-only imports use `import type`, as `verbatimModuleSyntax` and Node type stripping require.
- Folders depend only along the arrows above; `hash/` imports nothing.
- No module-level mutable state; module-level values are constant tables.
- No file contains the word `Date` or the text `Math.random`, not even in a comment, because the source check of 1.2 is textual.
- Checked_Model, Run_Result and Run_Error hold only plain objects, arrays, strings, numbers, booleans and `null`: no `Map`, `Set`, class instance or typed array. Deep_Equal (7.9) and `JSON.stringify` (10.5) then see their whole content.

### TypeScript projects

The engine gets two projects so that library code cannot see host APIs while tests can read files:

| Project | Includes | `types` | Output |
|---|---|---|---|
| `engine/tsconfig.json` (library) | `src`, excluding `src/**/*.test.ts` and `src/**/*.testutil.ts` | `[]` | `dist/` |
| `engine/tsconfig.node.json` (tests and scripts) | `src/**/*.test.ts`, `src/**/*.testutil.ts`, `scripts/**/*.ts` | `["node"]` | `dist/node/` |

Both extend `../tsconfig.base.json`, keep `composite` and declaration-only emit, and add `"allowImportingTsExtensions": true` and `"erasableSyntaxOnly": true`. `tsconfig.node.json` sets `rootDir: "."` and references `./tsconfig.json`. The root `tsconfig.json` gains `{ "path": "engine/tsconfig.node.json" }`, so `npm run typecheck` checks tests and scripts as well. A library file that uses `TextEncoder`, `console`, `process`, `Buffer` or a Node module then fails typecheck, which backs up the source check of 1.2.

`engine/package.json` gains the script `"fixture:reference": "node scripts/fixture-reference.ts"`. The first task removes the scaffold placeholder (`WORKSPACE_NAME` and its test).

## Components and Interfaces

### Public API (`index.ts`)

```ts
export function parse(modelText: string): ParseResult;
export function prettyPrint(ast: Ast): string;
export function check(parsed: ParsedModel): CheckResult;
export function listGivenConstants(model: CheckedModel): readonly GivenConstantEntry[];
export function run(model: CheckedModel, options?: RunOptions): RunOutcome;
export function linePrint(result: RunResult, plotIndex: number): string;
export const ENGINE_SEMANTICS_VERSION: number; // 1
// and `export type` for every type in Data Models
```

- `check` takes the successful parse result, not the bare AST, so the Checked_Model carries the Normalized_Model_Text that 10.2 hashes. The AST cannot carry that text: the round-trip property (3.7) compares ASTs of texts that differ only in layout.
- No function throws for any model text, any AST that `parse` returned, any Checked_Model or any options value. Problems come back as Diagnostics or a Run_Error. One exception: `linePrint` throws `RangeError` when PLTPER is greater than 0 and `plotIndex` is not an index of `result.plot.plots`. That is a caller bug, and 11.1 defines only valid indexes and PLTPER 0.
- No function writes into its arguments (1.5). All types are `readonly`.

### Parser (`parse/`)

**Lines.** `text.ts` drops one leading U+FEFF, applies `replaceAll('\r\n', '\n')` (the single left-to-right pass of the glossary) and splits on `\n`. A column is a string index plus 1, so it counts UTF-16 code units and a tab is one column. "Blank" means space or tab only. The parser never calls `String.prototype.trim`, which would also strip `\r` and other characters that 2.3 keeps.

**Classifying a line** (`parse/line.ts`); the first matching rule applies:

1. Empty or blanks only: no Statement.
2. Column 1 is a blank: P_LEADING_BLANK at the first non-blank column.
3. Column 1 is `*`: title, with the text after `*`, blank-trimmed. A second title: P_SECOND_TITLE at column 1.
4. The Leading_Word is not one of `L R A C N T SPEC PRINT PLOT NOTE`: P_UNKNOWN_KEYWORD at column 1.
5. `NOTE`: note, with the text after the Keyword, blank-trimmed.
6. Any other Keyword: skip blanks; at the end of the line, P_MISSING_BODY at column 1. Otherwise the Body runs to the next blank (rule of the final space) and the Comment is the blank-trimmed rest.
7. A Body character outside the Body alphabet: P_BAD_CHARACTER at the first such column, and no other Diagnostic for the statement (2.5, 3.2).

**Body forms** (`parse/body.ts`). Each Body form is read by a scanner that knows, at every position, which characters may come next: the fixed heads (`NAME.K=`, `NAME.KL=`, `NAME=`), Signed_Literal lists for `C` and `T`, the SPEC sequence (its first separator fixes `/` or `,`), the PRINT name list, the PLOT entry, scale and group grammar, and the expression scanner for right sides. The first character with no allowed transition gives the P_BODY_FORM column. A Body that ends in a state that is not final gives the column `bodyStart + body.length` (2.12). Every allowed transition leads to a state from which the Body can still be completed, because open parentheses can always be closed. "No allowed transition" is therefore exactly "cannot follow the characters before it in any Body of that form".

**Literals and Names** (`parse/literal.ts`). A literal is one or more digits with at most one `.`, then optionally `E`, an optional sign and one or more digits. Its value is `Number(text)`, the ECMAScript String-to-Number conversion (`.1` gives the double nearest 0.1 and `1E400` gives Infinity) (2.6). Literals in expressions are unsigned. `C`, `T` and PLOT limits read one optional sign into the value, so `-0` stays -0.

**Expressions** (`parse/expression.ts`). An iterative operator-precedence (shunting-yard) parser with two states, operand-expected and operator-expected, an operator stack and a frame stack of open parentheses and calls. It never recurses, so nesting depth cannot exhaust the call stack. (A recursive-descent probe with four functions per nesting level overflowed at 5 000 nested parentheses on Node 22.22; 2 000 still worked, but heavier frames would lower that limit.)

| State | Next character | Action |
|---|---|---|
| operand | digit or `.` | Read a literal; go to operator |
| operand | letter | Read a Name. If `(` follows: open a call frame and, if the Name is not a Built_In, record a P_UNKNOWN_FUNCTION candidate at the Name (2.8) and keep parsing. Otherwise read an optional `.J`, `.K`, `.JK` or `.KL`; go to operator |
| operand | `(` | Open a paren frame |
| operand | `+` or `-` | Push a unary operator (precedence 3) |
| operand | `)` | Allowed only right after a call's `(`: close a call with no arguments; go to operator |
| operator | `+` or `-` | Reduce operators of precedence 1 or more in the frame; push binary (1); go to operand |
| operator | `*` or `/` | Reduce precedence 2 or more; push binary (2); go to operand |
| operator | `(` right after `)` | Reduce precedence 2 or more; push an implicit `*` (2) whose `opPos` is this `(`; go to operand without consuming the `(` |
| operator | `)` | Reduce to the frame; a paren frame becomes a `paren` node, a call frame a `call` node |
| operator | `,` | Only when the innermost frame is a call: reduce and close the argument; go to operand |
| operator | end of Body | Open frames: Body incomplete. Otherwise reduce everything |
| either | anything else | P_BODY_FORM at this character |

Binary operators group from the left; unary operators bind more tightly than `*` and `/` (2.7). A node's `pos` is its first character, so a binary node starts at its left operand. Binary nodes also keep `opPos`, which for an implicit multiplication is the `(` of the second factor (4.11).

**Units_Declarations** (`parse/units-decl.ts`). Find every occurrence of the exact text `(UNITS:` in the Comment. If the first occurrence does not read as a Units_Declaration, report P_UNITS_FORM at its `(`; otherwise, if a second occurrence exists, report P_SECOND_UNITS at its `(` (2.12). The unit grammar of 2.11 is scanned iteratively as well (factor-expected and operator-expected states with a parenthesis stack, blanks where 2.11 allows them). `dimensionless`, in any letter case, is the dimensionless word only when no letter, digit or `_` follows; otherwise it starts a Unit_Name such as `dimensionless2`. The AST keeps the `(` position, the raw declaration text from `(` to `)`, the blank-trimmed unit-expression text and the parsed tree.

**One Diagnostic per Malformed_Statement** (3.2). The candidates for a statement are P_BAD_CHARACTER (which wins outright), the first P_BODY_FORM (scanning stops there), the first P_UNKNOWN_FUNCTION before it, and a units defect, which always lies right of the Body. The statement gets the candidate with the lowest column; at equal columns P_BODY_FORM wins over P_UNKNOWN_FUNCTION. `parse` returns either the Diagnostics in line order and no AST, or the AST and the Normalized_Model_Text.

### Pretty_Printer (`format/`)

- Layout follows 3.5: Keyword in column 1, spaces through column 6, Body from column 7, then one space and the Comment when it is not empty; `*` and the title text; `NOTE` alone or `NOTE`, a space and the note text. Every line ends with `\n` (1.4).
- Expressions: a `paren` node prints its parentheses; an implicit multiplication prints the left operand directly followed by the right one; every other operator prints between its operands with no blanks; no parentheses are added. The parser builds only trees that need no added parentheses (left-grouped chains, and a `paren` node wherever grouping differs), so the output re-parses to the same tree.
- Literals (`format/number-text.ts`): `String(Math.abs(v))` with `e` replaced by `E` (`1e+21` becomes `1E+21`, `5e-324` becomes `5E-324`); Infinity becomes `1E400`; a Signed_Literal gets a leading `-` when `v < 0` or `Object.is(v, -0)`. `String` returns the shortest text that converts back to the same double, which is what 3.6 needs.
- SPEC is always written with `/` separators.

### Checker (`check/`)

`check()` runs every pass, collects every Diagnostic, sorts them by line, then column, then code compared by code units (4.11), and builds the Checked_Model only when there are none.

| Pass | Module | Criteria | Result |
|---|---|---|---|
| 1. Definitions | `symbols.ts` | 4.1, 4.2 | Name → Kind and defining Equation. Excluded Equations (later duplicates, disallowed `N` Equations) take part in no later pass |
| 2. References | `references.ts` | 4.2, 4.3 | Undefined Names; Table 1 check of every reference |
| 3. Level form | `references.ts` | 4.4 | Form 1L; Level without `N` |
| 4. SPEC, PRINT, PLOT | `references.ts` | 4.5, 4.6 | |
| 5. Built-ins | `builtins.ts` | 4.7–4.10 | |
| 6. Order | `order.ts` | 5.1–5.4 | Auxiliary_Order, Initialization_Order, cycle Diagnostics |
| 7. Units | `unit-check.ts` | 6.1–6.6 | |

Diagnostic positions follow 4.11: an Equation or Statement at its `bodyPos`; a reference, call, argument or right side at the node's `pos`; an operator at its `opPos`; PLOT entries, plot symbols, scales and PRINT names at their recorded positions; a Units_Declaration at its `(`.

**Table 1** is one lookup, `permitted(row, kind, subscript, isTableArgument)`, where `row` is `L`, `A or R`, `N of a Level or Rate`, or `N of a Computed_Constant`. It returns "permitted", the permitted form (for a wrong or missing subscript), or "Kind not permitted in this type of Equation". `DT` and Table Names are permitted only without a subscript, and a Table Name only as argument 1 of TABLE or TABHL.

**Form 1L** (4.4) is matched on the AST: `binary(+, ref(NAME, J), X)`, where X is either an implicit `binary(*, paren(ref(DT)), paren(S))` or an explicit `binary(*, ref(DT), paren(S))`, and S is a left-grouped chain of `+` and `-` over Rate references with `.JK`, the first of which may carry one unary sign.

**Built-in rules** (4.7–4.10). Argument counts come from one table. The Constant_Expression test walks an argument and accepts only literals, Given_Constants, Computed_Constants, `DT`, `+ - * /` and parentheses. A Signed_Literal argument is a `num` node or a unary sign applied to a `num` node. TABLE and TABHL are checked in the order of 4.10: argument forms, then the range rule, then the number of Table entries.

### Evaluation order (`check/order.ts`)

Two graphs, with edges read as "P depends on Q":

- Same-step graph over Auxiliaries: an edge to every Auxiliary that the right side references with `.K`, inside Built_In arguments too, and no edges from an Auxiliary defined by SMOOTH (5.1).
- Initial-value graph over Initialization_Items (5.2 and the glossary). Item kinds: `constant` (each `C` Equation and each `N` Equation of a Computed_Constant), `initial` (the `N` Equation of a Level or Rate), `step0` (each `A` and `R` Equation) and `state` (each SMOOTH, DELAY1 and DELAY3 call). Edges follow the Initial_Value_Dependency rule; the `step0` item of a SMOOTH Auxiliary or a DELAY1 or DELAY3 Rate has a single edge, to its `state` item.

Ordering uses Kahn's algorithm. Among the ready items it takes the one whose Equation has the smallest line; for two items from one Equation, `state` comes before `step0`, which their dependency forces anyway. Models have at most a few hundred items, so a linear scan of the ready set at each step is enough.

Cycles. The items that Kahn's algorithm cannot place contain every cycle. Tarjan's algorithm finds the strongly connected components among them; a component with more than one item, or one item with an edge to itself, is a Cycle_Group. For each Cycle_Group:

1. Choose the start item. Same-step groups: the Auxiliary with the earliest `A` Equation. Initial-value groups: the earliest item that belongs to a Level, a Rate, a Computed_Constant or a SMOOTH Auxiliary; a group without one is skipped, because 5.3 reports it as a same-step cycle.
2. Breadth-first search inside the group from the start item, visiting neighbours in line order, for the shortest path back to the start. The path is a cycle of distinct items.
3. Map the items to Names, merge neighbouring items of the same Name (the `state` and `step0` items of a DELAY Rate), and rotate the list so that the Name whose Equation comes first in the Model_Text leads.
4. Report one Diagnostic per group at the Equation of the first listed Name (for a Level, its `N` Equation), with the `cycle` list of Names and lines and, for initial-value cycles, the remedies of 5.4.

For same-step groups the start item is already the earliest member, so the rotation changes nothing.

### Units (`check/unit-algebra.ts`, `check/unit-check.ts`)

**Normalized form** (6.3): a list of `[name, exponent]` pairs with ASCII-lower-cased names and non-zero exponents, sorted by code units. A Unit_Name gives `[[name, 1]]`; `1` and `dimensionless` give `[]`; `^n` multiplies every exponent of its operand by n; `*` adds exponents and `/` subtracts them, left to right. Two forms are equal when the lists are equal. The written form joins `name` or `name^e` with `*`, and writes `[]` as `1`.

**Declarations** (6.1, 6.2). A missing declaration on an `L`, `R`, `A`, `C` or `T` Equation, on the `N` Equation of a Computed_Constant or on the SPEC Statement gives U_MISSING. A SPEC declaration whose normalized form is not one Unit_Name with exponent 1 gives U_TIME_UNIT. The Time_Unit is that Unit_Name, lower-cased. A Units_Declaration on the `N` Equation of a Level or Rate that differs from the declaration on its `L` or `R` Equation gives U_INITIAL_UNITS. Units_Declarations on PRINT and PLOT Statements are parsed but ignored (MVP scope).

**Derivation** (6.4, 6.5). `derive(node, required)` returns a normalized form or a poison marker.

- A Literal_Expression (`isLiteralExpression()`, following the glossary) has the `required` units, or none (dimensionless) when nothing is required. Inside it, only the arguments the glossary excludes (CLIP 3 and 4, SWITCH 3, the time arguments of STEP, RAMP and PULSE) are derived and checked.
- Equal-unit groups are the operands of binary `+` and `-`, the arguments of MIN and MAX, arguments 1–2 and 3–4 of CLIP, and arguments 1–2 of SWITCH. Literal members take the units of the first non-literal member and non-literal members are compared with each other. The group's units are the result, except for CLIP arguments 3–4, which are only compared.
- `*` and `/` derive both operands with nothing required, so a literal operand is dimensionless, and combine the forms.
- A reference has the declared units of its Name; `DT` and `TIME` have the Time_Unit. Every time argument must have the Time_Unit: a literal one gets it, any other is compared with it. TABLE and TABHL: arguments 3–5 take the units of argument 2 and the result has the Table's units. STEP and PULSE: units of argument 1. RAMP: argument 1 times the Time_Unit. SMOOTH, DELAY1 and DELAY3: units of argument 1. NOISE: dimensionless.
- A comparison that involves a poisoned operand is skipped and yields poison (6.6).

**Reporting** (6.6). Each mismatch records its position: the operator; the Built_In name for argument and time-argument mismatches; the start of the right side for the comparison with the declared units. The Equation gets one U_MISMATCH at the leftmost of these, stating both normalized forms. An Equation is not unit-checked at all when it references a Name whose defining Equation has no Units_Declaration, or uses the Time_Unit in a model without one (6.6). A reference whose units are unknown for another reason (an undefined, excluded or misused Name, which passes 2 and 5 already report) and a call with the wrong number of arguments yield poison: comparisons with them are skipped, the arguments of such a call are still derived, and mismatches elsewhere in the Equation are still reported.

### Interpreter (`run/`)

**Validation before step 0.** The first failing check returns its Run_Error:

1. Settings (7.1, 7.2). Each effective value is the caller's value unless that is absent or `undefined`, and the SPEC value otherwise. All four settings are checked, and one R_SETTINGS error lists every failing setting with the check it fails. N, the print interval and the plot interval are `Math.round(LENGTH / DT)`, `Math.round(PRTPER / DT)` and `Math.round(PLTPER / DT)`.
2. Seed (7.3, 7.4). Absent or `undefined` means 0. Otherwise the value must have `typeof` `'number'`, pass `Number.isInteger` and lie from 0 to 4 294 967 295. -0 becomes 0.
3. Override_Set (7.8). Absent or `undefined` means no overrides. Otherwise it must be a non-null object that is not an array; its keys are `Object.keys`. Unknown keys give R_OVERRIDE quoting them in code-unit order and listing the Given_Constants in source order; otherwise bad values give R_OVERRIDE naming those Given_Constants in code-unit order. -0 becomes 0 (7.7).
4. Constants: Given_Constants with the overrides applied, then Computed_Constants in Initialization_Order. A non-finite value gives R_NON_FINITE at Step 0, TIME 0 (8.6).
5. Stage times and PULSE intervals (7.5), computed from the constants: R_STAGE_TIME naming each affected Variable with its line, the stage time or interval, and DT.

In the terms of 8.2, items 4 and 5 are the start of step 0. Running the stage-time check between them is the only order in which it sees constant values and still comes before every other Initialization_Item.

**Compilation** (`run/compile.ts`). Each right side becomes a closure `(k) => number` over per-Variable `number[]` series and the constant table. A call evaluates all its arguments, left to right, before it applies its function (9.9), so NOISE calls draw in increasing column order. The result of every Equation is tested with `Number.isFinite` (8.6). A TABLE input out of range or a NaN TABHL input throws an internal `RunStop` that `run()` turns into a Run_Error (9.3); no exception leaves `run()`.

**Step 0** (8.2). After the constants, the other Initialization_Items run in Initialization_Order: an `initial` item sets a Level's step-0 value or a Rate's initial value; a `state` item sets the hidden stage contents; a `step0` item records a Variable's value at step 0, and a Rate without an `N` Equation also takes that value as its initial value. Unsubscripted references in `N` Equations read step-0 values; a `.JK` reference at step 0 reads the Rate's initial value (8.4).

**Step k ≥ 1** (8.3–8.5):

```text
TIME[k] = k * DT
for each Level, in source order:     L[k] = right side, with .J = L[k-1] and .JK = R[k-1]
for each Auxiliary, Auxiliary_Order: A[k] = right side at k (SMOOTH: stage update)
for each Rate, in source order:      R[k] = right side at k (DELAY1, DELAY3: stage update)
```

Level values are never clamped or rounded (8.5).

**Built-ins** (9.1–9.4).

- MIN, MAX, CLIP and SWITCH exactly as 9.1 writes them. SWITCH tests `R === 0`, so -0 selects P.
- TABLE and TABHL: `i = floor((X - LOW) / INC)` clamped to 0…n-2, then moved by at most one place each way until it is the largest index with `LOW + i * INC <= X`; the value is `e[i] + (e[i+1] - e[i]) * (X - (LOW + i * INC)) / INC`. TABHL returns `e[0]` below LOW and `e[n-1]` above HIGH.
- `reach(T)` is the smallest k ≥ 0 with `k * DT >= T - DT / 2`, found with `Math.ceil` and then corrected by direct comparison. STEP and RAMP use `kT = reach(T)`, computed once per run because T is a Constant_Expression; RAMP is `S * (k - kT) * DT` from step kT on.
- PULSE computes its active steps once, after the constants: `reach(T + n * I)` for n = 0, 1, … while that step is at most N. Its value is H at those steps and 0 at all others. H is still evaluated at every step (9.9).

**Hidden stages** (`run/stages.ts`). Each SMOOTH, DELAY1 and DELAY3 call has one stage record per run. D is evaluated once, after the constants; r0 is the initial value of R; `x[k-1]` and `r[k-1]` are recorded values.

| Built-in | State | At step 0 | At step k ≥ 1, from the old state | Value |
|---|---|---|---|---|
| SMOOTH(X,D) | S | S = the step-0 value of an unsubscripted X | `S = S + (DT / D) * (x[k-1] - S)` | S |
| DELAY1(R,D) | C | C = r0 × D | `C = C + DT * (r[k-1] - C / D)` | C / D |
| DELAY3(R,D) | C1, C2, C3 with E = D / 3 | each Cs = r0 × E | with O1, O2, O3 = C1/E, C2/E, C3/E from the old contents: `C1 += DT * (r[k-1] - O1)`, `C2 += DT * (O1 - O2)`, `C3 += DT * (O2 - O3)` | C3 / E |

**NOISE** (`run/noise.ts`). mulberry32 by Tommy Ettinger ([gist](https://gist.github.com/tommyettinger/46a874533244883189143505d203312c); the 32-bit-safe JavaScript form from [bryc/code PRNGs.md](https://github.com/bryc/code/blob/master/jshash/PRNGs.md)). Each run creates its own generator:

```ts
let state = seed | 0; // ToInt32 maps 0 … 4 294 967 295 one-to-one onto int32
function nextNoise(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const u = (t ^ (t >>> 14)) >>> 0; // 0 … 2^32 - 1
  return (u - 2147483648) / 4294967296; // exact; -0.5 <= v < 0.5
}
```

The state steps through every 32-bit value, so the period is 2^32, and each draw is one of 2^32 equally spaced values in [-0.5, 0.5). Known answers for the tests: Seed 0 gives u = 1144304738, 1416247, 958946056, that is v = -0.23357079131528735, -0.49967025429941714, -0.2767279725521803; Seed 4294967295 gives v = 0.39642261411063373, -0.310521743260324, 0.2156526781618595.

### Run identity (`run/identity.ts`, `hash/`)

- `hash/utf8.ts`: a code unit below 0x80 gives 1 byte and below 0x800 gives 2; a high surrogate followed by a low surrogate gives one 4-byte sequence; any other surrogate gives EF BF BD (U+FFFD); everything else gives 3 bytes. These are the bytes `TextEncoder` produces (10.2). `toHex` writes two lowercase digits per byte.
- `hash/sha256.ts`: `src/sha256.ts` of [fast-sha256 1.3.0](https://github.com/dchest/fast-sha256-js) (npm `fast-sha256`), with the full Unlicense text and the source URL in the header and a "changes from upstream" list: HMAC, HKDF, PBKDF2 and the default export removed; non-null assertions (`!`) added to typed-array reads for `noUncheckedIndexedAccess`, which are type-only and removed by type stripping, so the runtime code is unchanged. About 190 lines remain. It has no imports, uses no host API and has no enums, namespaces or parameter properties. The alternative, [@noble/hashes](https://github.com/paulmillr/noble-hashes), was audited by Cure53 in 2022, but its SHA-256 spans several modules whose utilities use `TextEncoder` and `crypto`, and version 1.0.0 uses parameter properties that `erasableSyntaxOnly` rejects; vendoring it would mean editing the audited code anyway.
- Model_Hash = `toHex(sha256(utf8(normalizedText)))`.
- Run_ID = `toHex(sha256(utf8(canonical)))`, where `canonical` is the text of 10.3 with each number written by `num(x) = Object.is(x, -0) ? '0' : String(x)` and the override lines sorted by `compareCodeUnits`.

### Print data, plot data and auto-scale (`run/output.ts`)

- Print data (10.7): the names in PRINT order and, when PRTPER is greater than 0, one row for each step k = 0, p, 2p, … up to N, where p is the print interval in steps. Values are copied from the series, not recomputed.
- Plot data (10.8): `{ times: [], plots: [] }` when PLTPER is 0. Otherwise the TIME of every Plot_Step and, for each PLOT Statement and each Scale_Group, LOW and HIGH (given or chosen), `scale = [L, L + (H - L) / 4, L + 2 * (H - L) / 4, L + 3 * (H - L) / 4, H]` evaluated in exactly that JavaScript form, and one series per entry with its Name, symbol and values.
- Auto-scale (10.9): if all plotted values equal one value v, use v − R/2 and v + R/2 with R = max(1, |v|) instead. The candidates d = M × 10^E with (M, E) taken as (1, e), (2, e), (25, e − 1), (5, e) for e = e0, e0 + 1, … are increasing; e0 = `Math.floor(Math.log10((max - min) / 4)) - 1` starts a decade below the smallest possible answer. `near(n)` = `Number(String(BigInt(n) * BigInt(M)) + 'e' + E)` is the double nearest to n × d: the integer product is exact and the decimal conversion rounds correctly. For each candidate, n is the largest integer with `near(n) <= min` (start from `Math.floor(min / d)` and correct by direct comparison); the first candidate with `near(n + 4) >= max` gives LOW = `near(n)` and HIGH = `near(n + 4)`. Any d ≥ (max − min) / 3 succeeds, so the search ends by e0 + 3. A non-finite max − min (an unchecked case in the MVP scope) skips the search and uses LOW = min and HIGH = max, so the loop always ends.

### Line_Printer (`plot/`)

Column map of a plot row (columns count from 1):

| Columns | Content |
|---|---|
| 1–9 | TIME label in rows 0, 10, 20, …, right-aligned to end in column 9 |
| 10 | Blank |
| 11–111 | Plot positions 0–100; position p is column 11 + p |
| 112 | Blank, only when the row has notes |
| 113– | Notes |

- PLTPER 0: return `''` for any index (11.1).
- Header (11.2): the title line is `title.slice(0, 67) + ' ' + runId`, or the Run_ID alone when the title is empty (the Run_Result cannot tell a missing title from an empty one). The legend is the `NAME=S` entries joined by `,`; while more than 132 characters remain, the line ends after the last comma within the first 132, or after character 132 when that span has no comma. Each Scale_Group has a scale line with its five scale values (format below) right-aligned to end in columns 11, 36, 61, 86 and 111, then one blank and the group's symbols.
- Rows (11.3–11.5): one row per Plot_Step. For each series in PLOT order, a value from LOW to HIGH goes to position `Math.round(100 * (v - LOW) / (HIGH - LOW))`. JavaScript evaluates that as the multiplication followed by the division, and `Math.round` rounds halves up. The first series at a position writes its symbol; any later one joins that position's superposition note. A value outside the range writes nothing and adds the off-scale note `S<` or `S>`. Positions without a symbol hold `-` in rows whose number is a multiple of 10, and otherwise `.` at positions 0, 25, 50, 75 and 100 and a blank elsewhere.
- Notes: the superposition notes in increasing position, each made of the symbols at that position in PLOT order, joined by `,`; then a `,` when both kinds are present; then the off-scale notes in PLOT order with no separator.
- Every line ends with `\n`. No line ends with a blank: position 100 always holds a symbol, `-` or `.`, and other lines end with a symbol, a note or the Run_ID. Ten series need at most 20 note characters, so rows end by column 132.

Number format (11.6, `plot/plot-number.ts`). For n = 5, 4, …, 1: `Math.abs(x).toExponential(n - 1)` gives the digits and the exponent e of x rounded to n significant digits with halves away from zero (on a tie ECMAScript picks the larger candidate, and the sign is handled separately). The exponent of the rounded value selects the form: plain decimal for -3 ≤ e ≤ 2; the decimal point moved 3, 6 or 9 places left followed by `T`, `M` or `B` for e from 3 to 5, 6 to 8 and 9 to 11; otherwise E-notation with one digit before the point and no `+` (`1.5E-4`, `-2.5E13`). Trailing zeros after the point and a trailing point are removed, a negative x gets a leading `-`, and 0 and -0 are `0`. The first text of at most 9 characters is the result; n = 1 always fits.

### Given_Constant listing (`check/given-constants.ts`)

`listGivenConstants(model)` returns one entry per `C` Equation in source order: Name, the Signed_Literal's value (never an override), the trimmed unit-expression text, the line, and the description, which is the Comment with the raw Units_Declaration text removed, blank-trimmed (7.6).

### Reference_Model (`engine/models/workforce-inventory.dyn`)

A production–inventory–workforce model with three Levels (inventory `INV`, workforce `WF`, vacancies `VAC`), order averaging by SMOOTH, a production delay by DELAY3 and an overtime effect by TABHL. The file is written exactly as the Pretty_Printer writes it (card layout, literals such as `0.5` as `String` writes them), so `prettyPrint(parse(file).ast)` gives the file back, which makes a cheap extra example test.

```text
*WORKFORCE AND INVENTORY
NOTE Production-inventory-workforce structure after J. W. Forrester, Industrial Dynamics, MIT Press, 1961.
NOTE Customer orders step up 20 percent at week 10 from an initial equilibrium.
NOTE
NOTE Customer orders and shipments
A     ORD.K=ORDB+STEP(ORDS,STEPT) customer orders (UNITS: units/week)
C     ORDB=100 orders before the step (UNITS: units/week)
C     ORDS=20 height of the order step (UNITS: units/week)
C     STEPT=10 time of the order step (UNITS: week)
R     SHIP.KL=MIN(ORD.K,INV.K/DT) shipments, never more than inventory holds (UNITS: units/week)
NOTE
NOTE Inventory and desired production
L     INV.K=INV.J+(DT)(PROD.JK-SHIP.JK) finished-goods inventory (UNITS: units)
N     INV=DINV start at desired inventory
A     AVORD.K=SMOOTH(ORD.K,TAO) average orders (UNITS: units/week)
C     TAO=4 order averaging time (UNITS: week)
A     DINV.K=AVORD.K*DIC desired inventory (UNITS: units)
C     DIC=4 desired inventory coverage (UNITS: week)
A     DPROD.K=MAX(0,AVORD.K+(DINV.K-INV.K)/TAI) desired production (UNITS: units/week)
C     TAI=8 inventory adjustment time (UNITS: week)
NOTE
NOTE Production
A     CAP.K=WF.K*PRODTY normal capacity (UNITS: units/week)
C     PRODTY=2 output per worker (UNITS: units/people/week)
A     PRESS.K=DPROD.K/CAP.K schedule pressure (UNITS: dimensionless)
A     OVT.K=TABHL(TOVT,PRESS.K,0,2,0.5) overtime effect on output (UNITS: dimensionless)
T     TOVT=0.75/0.85/1/1.15/1.25 overtime effect table (UNITS: dimensionless)
R     PSTART.KL=CAP.K*OVT.K production starts (UNITS: units/week)
R     PROD.KL=DELAY3(PSTART.JK,MDEL) production completions (UNITS: units/week)
C     MDEL=6 manufacturing delay (UNITS: week)
NOTE
NOTE Workforce and vacancies
L     WF.K=WF.J+(DT)(HIRE.JK-QUIT.JK) workforce (UNITS: people)
N     WF=DWF start at desired workforce
A     DWF.K=DPROD.K/PRODTY desired workforce (UNITS: people)
R     QUIT.KL=WF.K/AET attrition (UNITS: people/week)
C     AET=50 average employment time (UNITS: week)
L     VAC.K=VAC.J+(DT)(VCR.JK-HIRE.JK) open vacancies (UNITS: people)
N     VAC=DVAC start at desired vacancies
R     HIRE.KL=VAC.K/TFV hiring (UNITS: people/week)
C     TFV=6 time to fill a vacancy (UNITS: week)
A     DHIRE.K=QUIT.JK+(DWF.K-WF.K)/TAW desired hiring (UNITS: people/week)
C     TAW=10 workforce adjustment time (UNITS: week)
A     DVAC.K=DHIRE.K*TFV desired vacancies (UNITS: people)
R     VCR.KL=MAX(0,DHIRE.K+(DVAC.K-VAC.K)/TAV) vacancy creation (UNITS: people/week)
C     TAV=4 vacancy adjustment time (UNITS: week)
NOTE
NOTE Run control
SPEC  DT=0.0625/LENGTH=100/PRTPER=5/PLTPER=2 (UNITS: week)
PRINT ORD,SHIP,PROD,INV,WF,VAC
PLOT  INV=I(0,800)/WF=W(0,80)/ORD=O,SHIP=S,PROD=P
```

Requirement 12.1 by item: 35 Equations (at most 50); the first NOTE names J. W. Forrester, Industrial Dynamics, MIT Press and 1961; Levels `INV`, `WF` and `VAC`; one SMOOTH, one DELAY3, one TABHL and no NOISE; the only STEP is in `ORD`, with height `ORDS` = 20 > 0 and action time `STEPT` = 10, and 0.1 × 100 = 10 ≤ 10 ≤ 50; `SHIP` is the only Rate with `-` in the `L` Equation of `INV`, and its right side is `MIN(ORD.K,INV.K/DT)`; one PRINT, one PLOT; every required Units_Declaration.

**Equilibrium at step 0** (12.2). STEP is not reached at step 0 (0 < 10 − 0.03125), so ORD = 100.

| Variable | Step-0 value |
|---|---|
| AVORD | ORD = 100 (SMOOTH starts at its input, 9.5) |
| DINV, INV | 100 × 4 = 400 |
| DPROD | MAX(0, 100 + (400 − 400) / 8) = 100 |
| DWF, WF | 100 / 2 = 50 |
| CAP, PRESS, OVT | 50 × 2 = 100; 100 / 100 = 1; TABHL at X = 1 = 0 + 2 × 0.5 gives i = 2 and fraction 0, so `TOVT` entry 2 = 1 |
| PSTART, PROD | 100 × 1 = 100; DELAY3 stages hold 100 × 6/3 = 200 each and pass on 100 |
| SHIP | MIN(100, 400 / 0.0625 = 6400) = 100 |
| QUIT, DHIRE, DVAC, VAC, HIRE, VCR | 50 / 50 = 1; 1 + (50 − 50) / 10 = 1; 1 × 6 = 6; 6; 6 / 6 = 1; MAX(0, 1 + (6 − 6) / 4) = 1 |

Every Level's net flow is 0 (PROD − SHIP, HIRE − QUIT, VCR − HIRE), every DELAY3 stage passes on what it receives, and SMOOTH's input equals its state. All these values are exact in binary floating point, so every step before kT reproduces step 0 exactly. kT is the first k with k × 0.0625 ≥ 10 − 0.03125, which is k = 160 (TIME 10).

**DT** (12.4). The Shortest_Time_Constant is the smallest of TAO 4, MDEL / 3 = 2, and the Time_Unit constants DIC 4, TAI 8, MDEL 6, AET 50, TFV 6, TAW 10 and TAV 4 (STEPT is the STEP action time and is excluded): 2 weeks. DT = 0.0625 is 1/32 of it (the rule allows up to 0.2). T / DT = 10 / 0.0625 = 160 steps exactly. LENGTH / DT = 1 600 (run B: 3 200), well below 50 000 and 100 000. PRTPER / DT = 80 and PLTPER / DT = 32 are whole numbers, and stay whole at DT / 2.

**Expected behaviour**, from a throwaway JavaScript simulation of these equations in the step order of Requirement 8 (not the Engine); the human uses it to review the fixture (12.7). After the step ORD = 120, so the new equilibrium is AVORD 120, INV 480, WF 60 and VAC 7.2. INV falls to about 218 near week 23.6, overshoots to about 621 and settles in a damped oscillation of roughly 60 weeks; WF peaks at about 71.5 near week 34.5 and ends at about 63.0 at week 100 (12.2). INV / DT never falls below about 3 480, far above the largest ORD of 120, so `SHIP` always equals `ORD` (12.3); the smallest Level value is VAC at about 1.85. The flows group is auto-scaled to (100, 180), because PROD reaches about 140.9 at the Plot_Steps.

**DT stability** (12.5). The same simulation gives a largest D(v) of 0.0027 (for PROD) at DT 0.0625, against the tolerance of 0.01; D grows linearly with DT (0.0055 at 0.125, 0.0112 at 0.25). If the engine's DT-stability test fails anyway:

1. First compare the engine with the step-0 table above and with the built-in example tests. A result far from 0.0027 points to an engine bug, not to the model.
2. Halve the SPEC DT: 0.03125, 0.015625, 0.0078125, 0.00390625. Each value divides 10 exactly; the last gives LENGTH / DT = 25 600, while the next (0.001953125) would give 51 200 and break 12.4. Each change alters the Model_Hash, which is harmless before the Reference_Run exists.
3. If the test still fails at 0.00390625, the task stops and asks a human to decide on the model, its SPEC DT or DT_Stability_Tolerance (12.7). Agents never change DT_Stability_Tolerance or the definition of D(v).

### Fixture_Generator and Reference_Run lifecycle

Files (not Engine library files):

- `engine/scripts/reference-fixture.ts` exports `generateReference(paths, io): number`. It reads the model file; parses, checks and runs it with the SPEC settings, no overrides and Seed 0; prints the Line_Printer text of every PLOT Statement and the Run_ID through `io.out`; serializes `JSON.stringify(result, null, 2) + '\n'`; creates the output directory with `mkdirSync(dir, { recursive: true })`; writes the file with `writeFileSync(path, text, 'utf8')`; and returns 0. If the file cannot be read, the Checker reports Diagnostics or the run returns a Run_Error, it prints the reason (each Diagnostic as `line:column code message`, or the Run_Error fields) through `io.err`, writes nothing and returns 1. All computation happens before the write, so a failure never leaves a partial file.
- `engine/scripts/fixture-reference.ts` is the command-line entry. It resolves `../models/workforce-inventory.dyn` and `../fixtures/workforce-inventory.run.json` from `import.meta.url`, so the working directory does not matter, and sets `process.exitCode` to the result of `generateReference`.

`npm run fixture:reference -w engine` runs `node scripts/fixture-reference.ts` in `engine/`, which needs Node 22.18 or later (type stripping on by default; the dev machine has 22.22). This works only because every import in the chain names a real `.ts` file and all code is erasable syntax, which the two tsconfig options enforce. The `tsc -b` output is not used, because it is declarations only.

The output is byte-identical across writes: the content depends only on the Run_Result (built in fixed key order from the model text by the Engine), on `JSON.stringify` (deterministic number text, `\n` line breaks) and on the explicit final `\n`. No date, path or environment value is written, and `writeFileSync` writes a string as UTF-8 without a byte-order mark (12.6).

Lifecycle (12.7 to 12.10):

1. The tasks build the Engine, the Reference_Model, the Fixture_Generator and its tests. The tests call `generateReference` with an output path inside `mkdtempSync(join(tmpdir(), 'rt-fixture-'))`, never under `engine/fixtures/`.
2. A human step: a person runs `npm run fixture:reference -w engine`, checks the printed plot and Run_ID against the expected behaviour above, and commits `engine/fixtures/workforce-inventory.run.json` with a message that says why the fixture was created or changed. Agents do not run the Fixture_Generator and do not create, change, delete, stage or commit anything under `engine/fixtures/`, by any means. The protect-fixtures hook blocks only agent write-tool calls; it does not see shell commands or files written by test processes, so this rule is the guard.
3. The last task adds the Regression_Test, which fails when the fixture is missing (12.9), so it is added only after the human step and no task needs a skipped test.

## Data Models

The types live in `ast.ts`, `diagnostics.ts`, `check/checked-model.ts` and `run/types.ts`, and `index.ts` re-exports them. Field order in object literals follows these declarations, which fixes the key order that `JSON.stringify` writes.

### AST (`ast.ts`)

```ts
export interface Pos { readonly line: number; readonly column: number } // Source_Position, 1-based

export type Subscript = 'J' | 'K' | 'JK' | 'KL';
export type BuiltInName =
  | 'MIN' | 'MAX' | 'CLIP' | 'SWITCH' | 'TABLE' | 'TABHL' | 'SMOOTH'
  | 'DELAY1' | 'DELAY3' | 'STEP' | 'RAMP' | 'PULSE' | 'NOISE';

export type Expr =
  | { readonly kind: 'num'; readonly pos: Pos; readonly value: number } // unsigned, never -0
  | { readonly kind: 'ref'; readonly pos: Pos; readonly name: string; readonly subscript: Subscript | null }
  | { readonly kind: 'call'; readonly pos: Pos; readonly fn: BuiltInName; readonly args: readonly Expr[] }
  | { readonly kind: 'unary'; readonly pos: Pos; readonly op: '+' | '-'; readonly operand: Expr }
  | {
      readonly kind: 'binary'; readonly pos: Pos; readonly opPos: Pos;
      readonly op: '+' | '-' | '*' | '/';
      readonly implicit: boolean; // true only for `)(` multiplication
      readonly left: Expr; readonly right: Expr;
    }
  | { readonly kind: 'paren'; readonly pos: Pos; readonly inner: Expr };

export type UnitExpr =
  | { readonly kind: 'name'; readonly name: string; readonly exponent: number | null }
  | { readonly kind: 'one'; readonly exponent: number | null }
  | { readonly kind: 'dimensionless'; readonly exponent: number | null }
  | { readonly kind: 'group'; readonly inner: UnitExpr; readonly exponent: number | null }
  | { readonly kind: 'product'; readonly op: '*' | '/'; readonly left: UnitExpr; readonly right: UnitExpr };

export interface UnitsDeclaration {
  readonly pos: Pos;     // the `(` of `(UNITS:`
  readonly raw: string;  // `(UNITS: ...)` exactly as written
  readonly text: string; // the unit expression, blank-trimmed (Run_Result and listing units)
  readonly expr: UnitExpr;
}
export interface Comment { readonly text: string; readonly units: UnitsDeclaration | null }

interface EquationHead { readonly line: number; readonly bodyPos: Pos; readonly name: string; readonly comment: Comment }
export type Equation =
  | (EquationHead & { readonly kind: 'L' | 'R' | 'A' | 'N'; readonly rhs: Expr })
  | (EquationHead & { readonly kind: 'C'; readonly value: number })               // Signed_Literal, may be -0
  | (EquationHead & { readonly kind: 'T'; readonly values: readonly number[] });  // at least 2

export interface NameRef { readonly name: string; readonly pos: Pos }
export interface PlotEntry { readonly name: string; readonly pos: Pos; readonly symbol: string; readonly symbolPos: Pos }
export interface PlotScale { readonly pos: Pos; readonly low: number; readonly high: number }
export interface ScaleGroup { readonly entries: readonly PlotEntry[]; readonly scale: PlotScale | null }

export type Statement =
  | { readonly kind: '*'; readonly line: number; readonly text: string }
  | { readonly kind: 'NOTE'; readonly line: number; readonly text: string }
  | Equation
  | {
      readonly kind: 'SPEC'; readonly line: number; readonly bodyPos: Pos;
      readonly dt: number; readonly length: number; readonly prtper: number; readonly pltper: number;
      readonly comment: Comment;
    }
  | { readonly kind: 'PRINT'; readonly line: number; readonly bodyPos: Pos; readonly names: readonly NameRef[]; readonly comment: Comment }
  | { readonly kind: 'PLOT'; readonly line: number; readonly bodyPos: Pos; readonly groups: readonly ScaleGroup[]; readonly comment: Comment };

export interface Ast { readonly statements: readonly Statement[] }
export interface ParsedModel { readonly ast: Ast; readonly normalizedText: string }
export type ParseResult =
  | ({ readonly ok: true } & ParsedModel)
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };
```

Position fields are exactly the keys `line`, `pos`, `bodyPos`, `opPos` and `symbolPos`. The Position_Free_AST helper removes every key named `line` or `pos` or ending in `Pos`, and nothing else.

### Diagnostic (`diagnostics.ts`)

```ts
export type ParseCode =
  | 'P_LEADING_BLANK' | 'P_UNKNOWN_KEYWORD' | 'P_MISSING_BODY' | 'P_SECOND_TITLE'
  | 'P_BAD_CHARACTER' | 'P_UNKNOWN_FUNCTION' | 'P_BODY_FORM' | 'P_UNITS_FORM' | 'P_SECOND_UNITS';
export type CheckCode =
  | 'C_DUPLICATE' | 'C_INITIAL_NOT_ALLOWED' | 'C_INITIAL_DUPLICATE' | 'C_UNDEFINED' | 'C_RESERVED'
  | 'C_SUBSCRIPT' | 'C_KIND' | 'C_LEVEL_FORM' | 'C_LEVEL_INITIAL' | 'C_SPEC_COUNT'
  | 'C_OUTPUT_NAME' | 'C_OUTPUT_DUPLICATE' | 'C_PLOT_SYMBOL' | 'C_PLOT_SCALE' | 'C_PLOT_ENTRIES'
  | 'C_ARG_COUNT' | 'C_STATEFUL_PLACEMENT' | 'C_STATEFUL_INPUT' | 'C_NOT_CONSTANT' | 'C_INITIAL_CALL'
  | 'C_TABLE_ARGUMENT' | 'C_TABLE_RANGE' | 'C_TABLE_LENGTH' | 'C_SIMULTANEOUS' | 'C_INITIAL_CYCLE'
  | 'U_MISSING' | 'U_TIME_UNIT' | 'U_INITIAL_UNITS' | 'U_MISMATCH';

export interface CycleMember { readonly name: string; readonly line: number }
export interface Diagnostic {
  readonly line: number;
  readonly column: number;
  readonly code: ParseCode | CheckCode;
  readonly message: string;
  readonly cycle?: readonly CycleMember[]; // C_SIMULTANEOUS and C_INITIAL_CYCLE only
}
```

The Error Handling section describes each code.

### Checked_Model (`check/checked-model.ts`)

`RunSettings` is declared here, not in `run/`, so that `run/` depends on `check/` types and never the other way round.

```ts
export interface RunSettings { readonly dt: number; readonly length: number; readonly prtper: number; readonly pltper: number }

export interface CheckedModel {
  readonly kind: 'CheckedModel';    // an Ast or a string is not assignable to this type (7.1)
  readonly normalizedText: string;  // hashed for the Model_Hash (10.2)
  readonly ast: Ast;
  readonly title: string;           // '' without a title Statement
  readonly timeUnit: string;        // the SPEC Unit_Name, lower-cased
  readonly spec: RunSettings;       // the SPEC values
  readonly constants: readonly ConstantDef[];       // C Equations and N Equations of Computed_Constants, source order
  readonly tables: readonly TableDef[];
  readonly variables: readonly VariableDef[];       // L, R and A Equations, source order
  readonly auxiliaryOrder: readonly string[];       // 5.1
  readonly initializationOrder: readonly InitItem[]; // 5.2
  readonly printNames: readonly string[];           // PRINT order
  readonly plots: readonly PlotDef[];               // PLOT Statements, source order
}
export interface ConstantDef {
  readonly name: string;
  readonly kind: 'given' | 'computed';
  readonly line: number;
  readonly units: string;          // unit-expression text
  readonly description: string;    // Comment without its Units_Declaration, blank-trimmed (7.6)
  readonly value: number | null;   // the Signed_Literal of a C Equation
  readonly rhs: Expr | null;       // the right side of a Computed_Constant's N Equation
}
export interface VariableDef {
  readonly name: string;
  readonly kind: 'level' | 'rate' | 'auxiliary';
  readonly line: number;
  readonly units: string;
  readonly rhs: Expr;
  readonly initial: { readonly line: number; readonly rhs: Expr } | null; // N Equation of a Level or Rate
  readonly stateful: 'SMOOTH' | 'DELAY1' | 'DELAY3' | null;
}
export interface TableDef { readonly name: string; readonly line: number; readonly units: string; readonly values: readonly number[] }
export interface InitItem { readonly kind: 'constant' | 'initial' | 'state' | 'step0'; readonly name: string; readonly line: number }
export interface PlotDef {
  readonly groups: readonly {
    readonly entries: readonly { readonly name: string; readonly symbol: string }[];
    readonly scale: { readonly low: number; readonly high: number } | null;
  }[];
}
export type CheckResult =
  | { readonly ok: true; readonly model: CheckedModel }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };
```

### Run types (`run/types.ts`, `version.ts`)

```ts
import type { RunSettings } from '../check/checked-model.ts';

export type OverrideSet = Readonly<Record<string, number>>; // validated at run time (7.8)
export interface RunOptions {
  readonly dt?: number; readonly length?: number; readonly prtper?: number; readonly pltper?: number;
  readonly seed?: number;
  readonly overrides?: OverrideSet;
}

export interface RunResult {
  readonly runId: string;
  readonly modelHash: string;
  readonly engineVersion: number;
  readonly title: string;
  readonly settings: RunSettings;   // effective values (7.1)
  readonly timeUnit: string;
  readonly seed: number;
  readonly overrides: readonly { readonly name: string; readonly value: number }[]; // code-unit order
  readonly time: readonly number[]; // TIME of steps 0..N
  readonly variables: readonly SeriesEntry[];   // L, R, A source order
  readonly constants: readonly ConstantEntry[]; // C, N source order
  readonly print: PrintData;
  readonly plot: PlotData;
}
export interface SeriesEntry {
  readonly name: string; readonly kind: 'level' | 'rate' | 'auxiliary';
  readonly units: string; readonly values: readonly number[]; // a Rate's value at step k is its .KL value
}
export interface ConstantEntry { readonly name: string; readonly kind: 'given' | 'computed'; readonly units: string; readonly value: number }
export interface PrintData {
  readonly names: readonly string[];
  readonly rows: readonly { readonly time: number; readonly values: readonly number[] }[];
}
export interface PlotData {
  readonly times: readonly number[]; // TIME of every Plot_Step
  readonly plots: readonly { readonly groups: readonly PlotGroupData[] }[];
}
export interface PlotGroupData {
  readonly low: number;
  readonly high: number;
  readonly scale: readonly [number, number, number, number, number];
  readonly series: readonly { readonly name: string; readonly symbol: string; readonly values: readonly number[] }[];
}

export type RunErrorCode =
  | 'R_SETTINGS' | 'R_SEED' | 'R_OVERRIDE' | 'R_STAGE_TIME' | 'R_NON_FINITE' | 'R_TABLE_RANGE' | 'R_TABHL_NAN';
export interface RunError {
  readonly code: RunErrorCode;
  readonly message: string;
  readonly name?: string; readonly line?: number; // when the failure concerns one Equation
  readonly step?: number; readonly time?: number; // when the failure happens at a Step
}
export type RunOutcome =
  | { readonly ok: true; readonly result: RunResult }
  | { readonly ok: false; readonly error: RunError };

export interface GivenConstantEntry {
  readonly name: string; readonly value: number; readonly units: string;
  readonly line: number; readonly description: string;
}

export const ENGINE_SEMANTICS_VERSION: number = 1; // version.ts
```

The Reference_Run file is `JSON.stringify(result, null, 2) + '\n'` of a `RunResult`. JSON writes -0 as `0`, and the Regression_Test treats 0 and -0 as the same number (12.8).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These are the properties of the requirements' correctness-properties table. The table's row "Evaluation ordering and cycle detection" is split into Properties 4 and 5 because the two halves use different inputs and different oracles. Properties 1 to 10 are fast-check properties; Property 11 has no generated input and is one deterministic test over every variable and step of the Reference_Model.

### Property 1: Parser never throws

*For any* string of at most 2 000 UTF-16 code units built by mixing Model_Text_Generator statements with random characters (Keywords, Body-alphabet characters, blanks, `(UNITS:`, `\r` and line endings), `parse` returns without throwing, and returns either `ok: true` with an AST or `ok: false` with at least one Diagnostic.

**Validates: Requirements 3.4**

### Property 2: Parser round trip

*For any* AST `a` produced by the AST_Generator, `parse(prettyPrint(a))` returns `ok: true`, and the Position_Free_AST of the result is Deep_Equal to the Position_Free_AST of `a`.

**Validates: Requirements 3.7**

### Property 3: Printer idempotence

*For any* Model_Text `m` produced by the Model_Text_Generator, with `P = prettyPrint(parse(m).ast)`, `parse(P)` returns `ok: true` and `prettyPrint(parse(P).ast)` is identical to `P`, code unit for code unit.

**Validates: Requirements 3.8**

### Property 4: Auxiliary ordering

*For any* generated model that parses and checks without Diagnostics and whose dependencies form no Cycle_Group, `auxiliaryOrder` lists every Auxiliary exactly once, every Auxiliary comes after each Auxiliary on which it has a same-step dependency, and at every position the listed Auxiliary is the one with the earliest `A` Equation among the Auxiliaries whose same-step dependencies are all listed before that position.

**Validates: Requirements 5.5, 5.1**

### Property 5: Cycle detection

*For any* generated model into which a same-step cycle among Auxiliaries is inserted, `check` reports one C_SIMULTANEOUS Diagnostic for each Cycle_Group of the same-step dependency graph (computed independently by the test) and no other. Each Diagnostic's `cycle` list holds distinct Auxiliaries of its own Cycle_Group, each with a same-step dependency on the next and the last on the first, and starts with the listed Auxiliary whose `A` Equation comes first; the Diagnostic sits on that Auxiliary's `A` Equation.

**Validates: Requirements 5.6, 5.3**

### Property 6: Unit mutation is rejected

*For any* generated model that checks without Diagnostics, whose `L`, `R`, `A` and `N` right sides use only references, `+`, `-`, `*`, `/`, MIN and MAX and whose unit expressions are generated, and *for any* replacement of one reference by a reference to a different Name that Table 1 permits in that Equation and whose declared units have a different normalized form, `check` of the mutated model reports a U_MISMATCH Diagnostic on the line of the changed Equation.

**Validates: Requirements 6.7**

### Property 7: Override isolation

*For any* generated valid model and *any* Override_Set that 7.8 accepts, the run leaves the AST, the Checked_Model and the Override_Set Deep_Equal to copies taken before it; when the run returns a Run_Result, every Given_Constant outside the Override_Set reports its Model_Text value and every Computed_Constant that depends on no overridden Given_Constant reports the value of the run without overrides; and a run without overrides made afterwards with the same Run_Settings and Seed gives the same `JSON.stringify` output, or the same Run_Error code and message, as the run without overrides made before.

**Validates: Requirements 7.9, 1.5**

### Property 8: Conservation

*For any* generated model that checks without Diagnostics and whose run returns a Run_Result, including models whose Rates are negative or drain more than a Level holds, *for every* Level L and step k, `abs(L(k) - (L(0) + sum over i<k of DT*(in(i) - out(i))))` is at most `1e-9 * (abs(L(0)) + sum over i<k of DT*(absIn(i) + absOut(i)))`, where `in`, `out`, `absIn` and `absOut` are built from the signed Rate terms of L's `L` Equation and the recorded Rate values.

**Validates: Requirements 8.7**

### Property 9: Non-negativity of guarded count levels

*For any* generated Guarded_Drain_Model with non-negative constants and initial values whose run returns a Run_Result, every value of every Count_Level is at least `-1e-9 * max(1, largest abs(L(k)) in the run)`.

**Validates: Requirements 8.8**

### Property 10: Determinism

*For any* generated valid model (including models that call NOISE), Override_Set, Run_Settings and Seed X, and *any* other generated input Y, `JSON.stringify(run(X))` equals the `JSON.stringify` output of a repeat of X made after `run(Y)`, both when the repeat reuses X's Checked_Model, Override_Set and settings objects and when it uses new ones rebuilt from the same Model_Text and values.

**Validates: Requirements 10.5**

### Property 11: DT stability of the Reference_Model

*For every* Level, Auxiliary and Rate v of the Reference_Model, with run A at the SPEC DT and run B at DT/2 (no overrides, Seed 0), both runs return a Run_Result and `D(v) = max over steps k of A of abs(A_v(k) - B_v(2k)) / S(v)` is at most 0.01, where `S(v) = max(max A_v - min A_v, 1e-9 * max(1, max abs(A_v)))`.

**Validates: Requirements 12.5**

## Error Handling

The Engine reports problems as data. `parse` returns one Diagnostic per Malformed_Statement (3.2); `check` returns every Diagnostic of Requirements 4 to 6, sorted (4.11); `run` returns the Run_Error of the first failing check. None of them throws for any input. The only exception is `linePrint` with an invalid `plotIndex` while PLTPER is greater than 0 (`RangeError`, see Public API). An internal `RunStop` exception carries TABLE and TABHL failures out of deep evaluation, and `run()` always catches it.

### Parser Diagnostic codes

One code per kind of defect (3.3). Each message states what the Parser expected at the position and quotes the text in the last column.

| Code | Defect | Criterion | Column | Quoted text |
|---|---|---|---|---|
| P_LEADING_BLANK | Statement starts with a blank | 2.4 | First non-blank character | None |
| P_UNKNOWN_KEYWORD | Leading_Word is not a Keyword | 2.4 | 1 | The Leading_Word |
| P_MISSING_BODY | Keyword without a Body | 2.4 | 1 | The Keyword |
| P_SECOND_TITLE | Second title Statement | 2.4 | 1 | None |
| P_BAD_CHARACTER | Character outside the Body alphabet | 2.5 | The character | The character |
| P_UNKNOWN_FUNCTION | `NAME(` where NAME is not a Built_In | 2.8 | First character of the Name | The Name |
| P_BODY_FORM | Body does not have the form of its Keyword | 2.12 | First impossible character, or just after the Body | The character, or none after the Body |
| P_UNITS_FORM | Malformed `(UNITS:` occurrence | 2.12 | Its `(` | Comment text from that `(` through the next `)`, or to the end of the line |
| P_SECOND_UNITS | Second Units_Declaration in one Comment | 2.12 | The second `(` | As for P_UNITS_FORM |

### Checker Diagnostic codes

| Code | Defect | Criterion | Reported at |
|---|---|---|---|
| C_DUPLICATE | Second or later `L`, `R`, `A`, `C` or `T` Equation for a Name | 4.1 | That Equation |
| C_INITIAL_NOT_ALLOWED | `N` Equation for an Auxiliary, a Table, a Given_Constant or a DELAY1 or DELAY3 Rate | 4.1 | The `N` Equation |
| C_INITIAL_DUPLICATE | Second or later `N` Equation for a Name | 4.1 | The `N` Equation |
| C_UNDEFINED | Reference to a Name that no Equation defines (other than `DT`, `TIME`) | 4.2 | The reference |
| C_RESERVED | Equation defines a Reserved_Name | 4.2 | The Equation |
| C_SUBSCRIPT | Kind permitted, but not with this Time_Subscript or without one | 4.3 | The reference |
| C_KIND | Kind not permitted in this type of Equation | 4.3 | The reference |
| C_LEVEL_FORM | `L` right side not in form 1L | 4.4 | The right side |
| C_LEVEL_INITIAL | Level without an `N` Equation | 4.4 | The `L` Equation |
| C_SPEC_COUNT | No SPEC Statement, or a second one | 4.5 | Line 1, column 1, or the later SPEC |
| C_OUTPUT_NAME | PRINT or PLOT names something other than a Variable | 4.6 | The Name |
| C_OUTPUT_DUPLICATE | Variable repeated across PRINT Statements or within one PLOT | 4.6 | Each later occurrence |
| C_PLOT_SYMBOL | Plot symbol repeated within one PLOT | 4.6 | The symbol |
| C_PLOT_SCALE | Scale with LOW ≥ HIGH | 4.6 | The scale |
| C_PLOT_ENTRIES | More than 10 entries in one PLOT | 4.6 | The eleventh entry |
| C_ARG_COUNT | Wrong number of arguments | 4.7 | The call |
| C_STATEFUL_PLACEMENT | SMOOTH not the whole right side of an `A`, or DELAY1/DELAY3 not the whole right side of an `R` | 4.8 | The call |
| C_STATEFUL_INPUT | First argument of SMOOTH, DELAY1 or DELAY3 not a permitted single reference | 4.8 | The argument |
| C_NOT_CONSTANT | Time, slope or interval argument not a Constant_Expression | 4.9 | The argument |
| C_INITIAL_CALL | `N` Equation calls STEP, RAMP, PULSE or NOISE | 4.9 | The call |
| C_TABLE_ARGUMENT | TABLE/TABHL argument 1 not a plain Table Name, or argument 3, 4 or 5 not a Signed_Literal | 4.10 | The argument |
| C_TABLE_RANGE | INC ≤ 0, HIGH ≤ LOW, or (HIGH − LOW) / INC not a whole number | 4.10 | The call |
| C_TABLE_LENGTH | Table has a number of entries other than n + 1 | 4.10 | The call |
| C_SIMULTANEOUS | Same-step Cycle_Group | 5.3 | `A` Equation of the first listed Auxiliary |
| C_INITIAL_CYCLE | Initial-value Cycle_Group | 5.4 | Equation of the first listed Name |
| U_MISSING | Required Units_Declaration missing | 6.1 | The Equation or SPEC Statement |
| U_TIME_UNIT | SPEC units not one Unit_Name with exponent 1 | 6.1 | The SPEC Statement |
| U_INITIAL_UNITS | Declaration on an `N` Equation differs from the Level's or Rate's | 6.2 | The `N` Equation |
| U_MISMATCH | Unit mismatch | 6.6 | The leftmost mismatch |

### Run_Error codes

Checked in this order; the first failure is returned (see Interpreter).

| Code | Condition | Criterion | Fields |
|---|---|---|---|
| R_SETTINGS | DT or LENGTH not a finite Number > 0; PRTPER or PLTPER not a finite Number ≥ 0; LENGTH / DT, PRTPER / DT or PLTPER / DT not finite or more than 1e-9 × max(1, n) from the nearest whole number n; or N > 100 000 | 7.2 | Message lists every failing setting and its check, and N with the limit |
| R_SEED | Seed not an integer Number from 0 to 4 294 967 295 | 7.4 | Message states the range |
| R_OVERRIDE | Unknown keys, or values that are not finite Numbers | 7.8 | Message quotes the keys or names the constants |
| R_NON_FINITE | A right side evaluates to NaN or an infinite value | 8.6 | `name`, `line`, `step`, `time` |
| R_STAGE_TIME | Stage time or PULSE interval below DT by more than 1e-9 × DT, after overrides | 7.5 | Message lists each Variable, line, value and DT |
| R_TABLE_RANGE | TABLE input outside LOW to HIGH, or NaN | 9.3 | `name`, `line`, `step`, `time`; message states X, LOW and HIGH |
| R_TABHL_NAN | TABHL input NaN | 9.3 | As R_TABLE_RANGE |

### Guards outside the Engine

- The protect-fixtures hook blocks agent write-tool calls under `engine/fixtures/`. It does not see shell commands or files that tests write, so the Test_Suite writes only under `os.tmpdir()` and agents never run the Fixture_Generator (12.7, 12.10).
- The task-gate hook runs `npm run verify` after every task, so every task leaves typecheck and all tests green.

## Testing Strategy

### Tools and conventions

- Vitest 5.1 through the root `vitest.config.ts` (`npm test`; `npm test -w engine` for the engine alone) and fast-check 4.10.2.
- Example tests cover specific cases, edge cases and error paths. Property tests cover the universal rules. Both are needed: examples pin exact columns, messages and numbers; properties find inputs nobody thought of.
- Each property of the Correctness Properties section is implemented by a single test that calls `fc.assert(fc.property(...), { numRuns: 100 })` (100 or more cases) and starts with the comment `// Feature: dynamo-interpreter, Property N: <title>`. Property 11 is a plain Vitest test with the same tag.
- Tests sit next to the module they test (`engine/src/parse/expression.test.ts`). Generators and helpers live in `engine/src/testing/*.testutil.ts`, which the default Vitest pattern does not run and the purity check skips.
- Tests may read files with `node:fs` (the node project has Node types). They write only inside directories from `mkdtempSync(join(tmpdir(), ...))`.
- Fixed inputs make example tests deterministic; property tests use fast-check's random seed, which it prints on failure for replay.

### Shared helpers

| Helper | Purpose |
|---|---|
| `deep-equal.testutil.ts` | Deep_Equal as the glossary defines it: same types, same keys in any order, same array lengths, primitives compared with `Object.is` |
| `strip-positions.testutil.ts` | Position_Free_AST: removes keys `line`, `pos` and keys ending in `Pos` |
| `compare-run.testutil.ts` | Regression comparison: the first differing field path with expected and actual values; numbers equal when `a === b`, so 0 equals -0 |
| `dt-stability.testutil.ts` | D(v) of the DT_Stability_Tolerance definition for two Run_Results |

### Generators

| Generator | File | Produces | Used by |
|---|---|---|---|
| AST_Generator | `arb-ast.testutil.ts` | Well_Formed_ASTs with placeholder positions | Property 2 |
| Model_Text_Generator | `arb-model-text.testutil.ts` | Model_Texts with layout and spelling variants; also the character mixer of Property 1 | Properties 1, 3 |
| Model generator | `arb-model.testutil.ts` | Checker-clean stock-and-flow Model_Texts, plus Override_Sets, Run_Settings and Seeds | Properties 4, 5, 6, 7, 8, 10 |
| Guarded_Drain_Model generator | `arb-guarded.testutil.ts` | Guarded_Drain_Model texts | Property 9 |

**AST_Generator.** 0 to 24 Statements of every Keyword in any order (at most one title), covering the glossary's list. To produce only trees the Parser can return, it follows these constraints:

- The right operand of `+` or `-` is never a `+` or `-` node; neither operand of `*` or `/` is a `+` or `-` node; the right operand of `*` or `/` is never a binary node; a unary operand is never a binary node. Grouping that differs is expressed with a `paren` node.
- An implicit multiplication appears only when the left operand's text ends with `)` and the right operand is a `paren` node.
- Expression literals are finite, non-negative and never -0 (`fc.double` with `min: 0`, plus 1E-7, 1E21, 5E-324 and `Number.MAX_VALUE`); Signed_Literals in `C`, `T` and PLOT limits cover the whole finite range, negative values and -0; SPEC values are finite and non-negative.
- Names are an uppercase letter and up to 5 more letters or digits; calls use the 4.7 argument counts; expression depth reaches at least 3.
- Comments are empty, plain text, or text with exactly one well-formed Units_Declaration and no other `(UNITS:`. Comment, note and title texts include spaces, tabs and non-ASCII characters, but no leading or trailing blank, no `\r` and no `\n`.
- PLOT symbols come from `A`–`Z`, `0`–`9` and `*`; Scale_Groups appear with and without scales.

**Model_Text_Generator.** An AST from the AST_Generator, written by a test-only variant printer that picks per statement: `\n` or `\r\n`, an optional leading byte-order mark, blank-only lines, one to three spaces or tabs between Keyword and Body and between Body and Comment, `/` or `,` SPEC separators, and literal respellings that convert to the same double (`.5` for `0.5`, `42.` for `42`, `5E0`, `5E+0` and `5E-0` forms built from `toExponential`). For Property 1, a mixer joins Model_Text_Generator lines with random pieces (Keywords, Body-alphabet characters, blanks, `(UNITS:`, `\r`, `\n`, `)(`, `.JK`, `MIN(`, and `fc.string` with arbitrary code units including lone surrogates) and cuts the result to 2 000 code units.

**Model generator.** Builds Model_Text, not ASTs, so every property also goes through the Parser:

- Unit classes: stock `items`, flow `items/week`, time `week`, dimensionless. Levels are stocks, Rates are flows, Auxiliaries are flows or stocks, constants take any class.
- Levels: `L X.K=X.J+(DT)(S)` with one to three signed Rate terms; a Rate may appear in several Levels or twice in one.
- Right sides are built by class: same-class references, `+` and `-` of same-class operands, MIN and MAX, stock divided by a time constant, flow times a dimensionless constant, literals in additive positions, STEP, RAMP and PULSE with constant times, SMOOTH as a whole `A` right side, DELAY1 and DELAY3 of a Rate as a whole `R` right side, TABHL of a dimensionless Auxiliary times a flow constant, NOISE times a flow constant.
- Same-step dependencies form a random acyclic graph; source order is a random permutation, so Property 4 exercises the tie rule.
- Constants may be negative, so Rates can be negative and Levels can be over-drained (Property 8). Time constants are at least 1, DELAY3 times at least 3, and DT at most 0.5, so 7.5 holds unless an override shortens a time.
- Options: `restricted` (references, `+`, `-`, `*`, `/`, MIN and MAX only: Property 6), `noise` (Property 10), `insertCycle` (adds `+0*Y.K` terms between Auxiliaries of equal units so that one or more same-step cycles form: Property 5).
- Companion arbitraries: Override_Sets (a subset of the Given_Constants with finite values, -0 included), Run_Settings (DT in {0.125, 0.25, 0.5}; LENGTH = DT × 1…400; PRTPER and PLTPER 0 or DT × 1…40) and Seeds (0 to 4 294 967 295).

**Guarded_Drain_Model generator.** Count_Levels with non-negative `N` literals; inflows that are non-negative by construction (non-negative constants, `MAX(0,...)`, or another Level's outflow); at most one outflow per Level, written `MIN(D.K,L.K/DT)` or `CLIP(L.K/DT,D.K,D.K,L.K/DT)` with D a non-negative constant or a `MAX(0,...)` Auxiliary.

### Property test oracles

| Property | Test file | Oracle |
|---|---|---|
| 1 | `parse/parse.property.test.ts` | `parse` returns; result shape |
| 2 | `format/round-trip.test.ts` | `stripPositions` and `deepEqual`; the same check runs as an example test on every `.dyn` file in `engine/models/` (3.7) |
| 3 | `format/round-trip.test.ts` | String equality |
| 4 | `check/order.property.test.ts` | Replays the ordering rule: at each position, the earliest ready Auxiliary from the generator's dependency list |
| 5 | `check/order.property.test.ts` | Cycle_Groups from a transitive closure of the generator's dependency list |
| 6 | `check/units.property.test.ts` | Mutation sites enumerated from the AST with Table 1; the oracle needs only "a U_MISMATCH on that line" |
| 7 | `run/overrides.property.test.ts` | `deepEqual` on `structuredClone` copies; the generator's knowledge of which constants depend on which |
| 8 | `run/conservation.property.test.ts` | Each Level recomputed from recorded Rates and the signed terms of its `L` Equation |
| 9 | `run/guarded.property.test.ts` | Minimum Level value against Negativity_Tolerance |
| 10 | `run/determinism.property.test.ts` | `JSON.stringify` equality across repeats |
| 11 | `reference.test.ts` | `dt-stability.testutil.ts` on runs A and B |

### Example tests by requirement

| Requirement | Main test files | Representative cases |
|---|---|---|
| 1 | `purity.test.ts`, `index.test.ts`, `text.test.ts` | Source check (below); every named export of 1.3; `compareCodeUnits` on prefixes and surrogates; `deepEqual` of arguments before and after calls |
| 2 | `parse/*.test.ts` | BOM, mixed line endings, blank lines, tab columns; each 2.4 Diagnostic; P_BAD_CHARACTER precedence; literal spellings and values including `1E400`; the 2.7 groupings; unknown function; each Equation form; both SPEC forms Deep_Equal; PLOT scales; the 2.11 unit examples; every 2.12 example column |
| 3 | `parse/parse.test.ts`, `format/pretty-print.test.ts` | Several defects in one statement and the tie rule; codes shared only by the same defect; quoted texts; printer columns; literal text for -0, 1E21, 5E-324 and Infinity; Reference_Model file equals its printed form |
| 4 | `check/*.test.ts` | One small model per defect; Table 1 driven by a list of (Equation type, Kind, subscript, verdict); form 1L variants; PLOT limits; TABLE checks in order; positions including the implicit-multiplication `(`; sort order |
| 5 | `check/order.test.ts` | Tie-break by source line; SMOOTH breaking a loop; message Names and lines; initial-value cycle with remedies; Rate referencing itself with `.JK` and no `N` |
| 6 | `check/units.test.ts` | The 6.3 equalities and written forms; one case per 6.4 rule; the six 6.5 examples; leftmost mismatch; poison rule; suppression without a declaration and without a SPEC |
| 7 | `run/options.test.ts`, `run/run.test.ts`, `check/given-constants.test.ts` | LENGTH 0.3 with DT 0.1 gives N = 3 and keeps LENGTH 0.3; every bad setting, Seed and Override_Set case of 7.2, 7.4 and 7.8; stage time below DT after an override; listing entries; overrides reaching `N` Equations and Computed_Constants; `// @ts-expect-error` on `run(ast)` and `run(text)` |
| 8 | `run/run.test.ts` | TIME values; Rate values recorded as `.KL`; a Rate without `N` that calls NOISE draws once at step 0; the X = -1 example of 8.5; `C X=1E400` fails at Step 0; division by zero at a later step; `SWITCH(0,X.K/Y.K,Y.K)` with Y = 0 runs |
| 9 | `run/builtins.test.ts`, `run/stages.test.ts`, `run/noise.test.ts` | Each Built_In against hand-computed values; TABLE stop and TABHL clamp; action times on, just before and just after the DT/2 boundary; SMOOTH, DELAY1 and DELAY3 against their recurrences written out in the test; NOISE known answers, range over 100 000 draws, ten bins within 5 percent; draw order |
| 10 | `hash/*.test.ts`, `run/identity.test.ts`, `run/output.test.ts` | SHA-256 of `abc` (plus the empty string and the 448-bit NIST message); UTF-8 bytes equal to Node's `TextEncoder` for ASCII, 2-, 3- and 4-byte characters and lone surrogates; the exact 10.3 example; Run_Result fields and order; print and plot rows; auto-scale of 100 to 140.87 giving 100 to 180 and of constant values |
| 11 | `plot/*.test.ts` | Width and trailing-blank checks on every output; PLTPER 0 gives `''`; title cut to 67 characters; legend wrap; scale-line columns; positions at LOW, HIGH and halves; superposition and off-scale notes; TIME labels and grid marks; the 11.6 examples |
| 12 | `models.test.ts`, `reference.test.ts`, `scripts/reference-fixture.test.ts`, `regression.test.ts` | 12.1 checks on the file; equilibrium before kT; INV dip; WF end above start; SHIP equals ORD at every step; the 12.4 arithmetic from the Checked_Model; Property 11; Fixture_Generator; Regression_Test |

### Source check (Requirement 1.2)

`engine/src/purity.test.ts` lists every `.ts` file under `engine/src` except `*.test.ts` and `*.testutil.ts`, and checks each line for: a quoted specifier after `from`, after `import` (`import 'x'`) or inside `import(` that does not start with `./` or `../`; the word `Date` (`/\bDate\b/`); and the text `Math.random`. A failure names the file and the line. The vendored SHA-256 file passes: it has no imports, and its header and the Unlicense text contain neither pattern.

### DT-stability test (Requirement 12.5)

`engine/src/reference.test.ts` runs the Reference_Model twice (SPEC DT, and DT/2 with all else equal), computes D(v) for every Level, Auxiliary and Rate with `dt-stability.testutil.ts`, and expects every value to be at most 0.01; the failure message lists the worst variables. If it fails, the task follows the steps under Reference_Model and never edits the tolerance or the definition of D(v).

### Fixture_Generator tests (Requirements 12.6, 12.10)

`engine/scripts/reference-fixture.test.ts` calls `generateReference` with an output path in a fresh temporary directory, including one whose parent directories do not exist yet. It checks exit status 0; file text equal to `JSON.stringify(result, null, 2) + '\n'` of a fresh run; no byte-order mark, no `\r` and a final `\n`; two writes byte-identical; and output printed for every PLOT and the Run_ID. Failure cases (missing model file, a model with a Diagnostic, a model whose run returns a Run_Error, each written into the temporary directory) return a non-zero status, print the reason and leave no file. No test touches `engine/fixtures/`.

### Regression_Test (Requirements 12.8, 12.9)

`engine/src/regression.test.ts` is added by the last task, after the human step. It reads `engine/fixtures/workforce-inventory.run.json` relative to the test file. A missing file, invalid JSON, or a missing `engineVersion`, `overrides`, `settings` or `seed` fails with the file name, the problem and the command `npm run fixture:reference -w engine`. Otherwise it re-runs the current Reference_Model with the recorded Override_Set, Run_Settings and Seed and compares every field with `compare-run.testutil.ts`. A difference fails with: a statement that a human must review the change and regenerate the Reference_Run; the expected and actual Engine_Semantics_Versions; the first differing field with both values; and, when the Engine_Semantics_Version and Model_Hash both match the recorded ones, the statement that the change alters computed values and the Engine_Semantics_Version must be incremented (10.4). The comparison helper and these messages are unit-tested on synthetic objects in the Fixture_Generator task, before the fixture exists.

### Task order that keeps `npm run verify` green

Each step adds its code together with its tests, so typecheck and every test pass at the end of each one:

1. Toolchain: the two engine tsconfig projects and the root reference, the `fixture:reference` script, `text.ts`, the source check; remove the placeholder.
2. Parser with its example tests and Property 1.
3. Pretty_Printer, AST_Generator and Model_Text_Generator, Properties 2 and 3.
4. Checker passes 1 to 5 with their example tests.
5. Evaluation order, the model generator, Properties 4 and 5.
6. Units with their example tests and Property 6.
7. SHA-256 (vendored), UTF-8 and the known-answer test.
8. Interpreter: options, compilation, built-ins, stages, NOISE, step loop, run identity, Given_Constant listing; Properties 7, 8, 9 and 10.
9. Print data, plot data and auto-scale.
10. Line_Printer and the number format.
11. Reference_Model with its example tests and Property 11.
12. Fixture_Generator, its temporary-directory tests and the comparison helper.
13. Human step: run `npm run fixture:reference -w engine`, review, commit the Reference_Run.
14. Regression_Test.

The Regression_Test comes last because it fails without the fixture; every earlier step is independent of `engine/fixtures/`.
