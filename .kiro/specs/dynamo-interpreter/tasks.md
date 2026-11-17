# Implementation Plan: dynamo-interpreter

## Overview

These tasks build `engine/` (`@reality-twin/engine`) as design.md describes, following its section "Task order that keeps `npm run verify` green": one top-level task per step, 14 in all, in that order. They use the design's toolchain choices as written: a library tsconfig project plus a project for tests and scripts, Node type stripping for the fixture script, and fast-sha256 1.3.0 vendored for SHA-256. Each subtask adds its code together with the tests that show its criteria. The task-gate hook runs `npm run verify` (typecheck and every test) after each task and subtask, so each one must leave the whole suite passing.

## Fixture rule

Agents never run the Fixture_Generator (`npm run fixture:reference -w engine`) and never create, change, delete, stage or commit anything under `engine/fixtures/`, by any means, including shell commands, scripts and tests. The Test_Suite writes nothing there: a test that writes files uses a directory from `mkdtempSync(join(tmpdir(), ...))`. The protect-fixtures hook blocks only agent write-tool calls, so this rule is the guard against every other way of writing. Only task 13 writes under `engine/fixtures/`, and a human performs it; task 14 only reads the file.

## Tasks

- [x] 1. Set up the engine toolchain, text helpers and the source check
  - Design: "TypeScript projects", "Module layout", "Testing Strategy: Source check (Requirement 1.2)".
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 10.4_
  - [x] 1.1 Split the engine tsconfig projects and replace the scaffold placeholder
    - Rewrite `engine/tsconfig.json` as the library project and add `engine/tsconfig.node.json` for tests and scripts, both as the design's table states; add `{ "path": "engine/tsconfig.node.json" }` to the root `tsconfig.json`.
    - Add the script `"fixture:reference": "node scripts/fixture-reference.ts"` to `engine/package.json`. Its file comes in task 12, and only a human runs it, in task 13.
    - Create `engine/src/version.ts` with `ENGINE_SEMANTICS_VERSION = 1`, make `engine/src/index.ts` re-export it in place of `WORKSPACE_NAME`, and rewrite `engine/src/index.test.ts` to test the export. Library and test files use `.ts` import specifiers.
    - _Requirements: 1.1, 1.3, 10.4_
  - [x] 1.2 Implement `engine/src/text.ts`
    - Normalization (drop one leading U+FEFF, then `replaceAll('\r\n', '\n')`), the line split, trimming of blanks only (space and tab, never `String.prototype.trim`) and `compareCodeUnits`.
    - `text.test.ts`: `\r\r\n` keeps its first `\r`; mixed line endings, with and without a final one; a tab is one column; `compareCodeUnits` puts a prefix first, orders by code unit (`B` before `a`, surrogates by their code units) and ignores locale.
    - _Requirements: 1.4, 2.1_
  - [x] 1.3 Write the source check `engine/src/purity.test.ts`
    - As the design's "Source check": read every library `.ts` file under `engine/src` (not `*.test.ts`, not `*.testutil.ts`) and fail, naming the file and line, on a quoted specifier after `from`, after `import` or inside `import(` that does not start with `./` or `../`, on the word `Date`, and on the text `Math.random`.
    - Also fail when a relative specifier does not end in `.ts` or does not resolve to an existing library file under `engine/src`. A `.js` specifier passes typecheck and Vitest but breaks the Node type stripping that task 13 relies on.
    - _Requirements: 1.1, 1.2_

- [ ] 2. Implement the Parser with its example tests and Property 1
  - Design: "Parser (`parse/`)", "Data Models" (AST, Diagnostic), "Error Handling: Parser Diagnostic codes", "Testing Strategy: Generators".
  - _Requirements: 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 3.1, 3.2, 3.3, 3.4_
  - [ ] 2.1 Create the AST and Diagnostic types and classify lines
    - `engine/src/ast.ts` and `engine/src/diagnostics.ts` with the Data Models types (type unions and `readonly` fields, no enums) and `sortDiagnostics`.
    - `parse/line.ts`: the design's rules for classifying a line (Keyword, Body by the rule of the final space, blank-trimmed Comment, title and note text, Body alphabet) with P_LEADING_BLANK, P_UNKNOWN_KEYWORD, P_MISSING_BODY and P_BAD_CHARACTER.
    - `parse/line.test.ts`: each rule; columns after tabs and non-ASCII characters; `l` and `Spec` are not Keywords; `*` directly followed by text; an empty `NOTE`; a `\r` kept in a Comment but reported as P_BAD_CHARACTER in a Body; P_BAD_CHARACTER in place of any other Diagnostic for its Statement.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [ ] 2.2 Scan Names and literals and parse expressions without recursion
    - `parse/literal.ts` (values by `Number(text)`) and `parse/expression.ts` (the design's two-state operator-precedence table with explicit stacks; `opPos`; implicit multiplication on `)(`; P_UNKNOWN_FUNCTION candidates; the P_BODY_FORM column).
    - `parse/literal.test.ts` and `parse/expression.test.ts`: `.25`, `0.5`, `42600.`, `12E6`, `1.5E-3`, `1.E+2`, `.1`, and `1E400` as Infinity; the groupings of criterion 2.7 (`-A*B`, `A*-B`, `A-B-C`, `(A)(B)(C)`, `X/(A)(B)`, `MIN(A,B)(C)`); `NOISE()` and `MIN()`; an unknown function reported at its Name; the columns that criterion 2.12 gives for `2X`, `1.2.3`, `MIN(A.K,)` and `(A.K+B.K`; a Body of about 2 000 characters of nested parentheses parses without a stack overflow.
    - _Requirements: 2.6, 2.7, 2.8, 2.12, 3.4_
  - [ ] 2.3 Parse Statement Bodies and Units_Declarations
    - `parse/body.ts` (Equation heads, `C` and `T` Signed_Literals, SPEC with `/` or `,`, PRINT names, PLOT entries, symbols, scales and groups, and their form-error columns) and `parse/units-decl.ts` (every `(UNITS:` occurrence, the unit grammar of criterion 2.11 scanned iteratively, the `dimensionless` rule, P_UNITS_FORM and P_SECOND_UNITS).
    - Add `engine/src/testing/deep-equal.testutil.ts` (Deep_Equal, design "Shared helpers").
    - `parse/body.test.ts` and `parse/units-decl.test.ts`: each Equation form of criterion 2.9; the columns for `A Y.Q=1`, `C X=5,6` and `T TB=5`; both SPEC forms give Deep_Equal ASTs; PLOT with several Scale_Groups, negative and -0 limits, and a symbol followed by `(LOW,HIGH)`; the unit forms of criterion 2.11 (`prs/week^2`, `1/week*prs`, blanks around operators, `Dimensionless`, and `dimensionless2` as a Unit_Name); a malformed and a second `(UNITS:` at their `(`, with the quoted text of criterion 3.3.
    - _Requirements: 2.9, 2.10, 2.11, 2.12_
  - [ ] 2.4 Assemble `parse()` and export it
    - `parse/parse.ts`: the line loop, one Diagnostic per Malformed_Statement by the design's candidate rule, P_SECOND_TITLE, Diagnostics in line order, and either the AST with the Normalized_Model_Text or the Diagnostics alone. Export `parse` and the AST and Diagnostic types from `index.ts`.
    - `parse/parse.test.ts`: several defects in one Statement, including the tie of P_BODY_FORM and P_UNKNOWN_FUNCTION at one column; one Diagnostic per Statement over several lines; two Diagnostics share a code exactly when they report the same defect; messages state what was expected and quote the text that criterion 3.3 names; Source_Positions of nodes, PRINT Names and PLOT scales; a leading byte-order mark and mixed line endings; a text without Statements gives an empty AST.
    - _Requirements: 1.3, 2.1, 2.4, 3.1, 3.2, 3.3_
  - [ ] 2.5 Build the AST_Generator and Model_Text_Generator and write the Property 1 test
    - **Property 1: Parser never throws**
    - **Validates: Requirements 3.4**
    - `testing/arb-ast.testutil.ts` and `testing/arb-model-text.testutil.ts` as the design's "Generators": the AST constraints, the test-only variant printer with layout and literal respellings, and the character mixer. The design lists them under step 3; Property 1 needs them here.
    - `parse/parse.property.test.ts`: Property 1 on mixed strings of at most 2 000 code units (`numRuns: 100`, tag comment), and a 100-run check that every Model_Text_Generator text parses with `ok: true`, which Property 3 relies on.
    - _Requirements: 2.1, 2.3, 2.6, 2.10, 3.4_

- [ ] 3. Implement the Pretty_Printer with Properties 2 and 3
  - Design: "Pretty_Printer (`format/`)", "Testing Strategy: Property test oracles".
  - _Requirements: 1.3, 1.4, 1.5, 3.5, 3.6, 3.7, 3.8_
  - [ ] 3.1 Implement `prettyPrint` and the literal text
    - `format/number-text.ts` and `format/pretty-print.ts` as the design states; export `prettyPrint`.
    - `format/pretty-print.test.ts`: every Body from column 7; one space before a non-empty Comment and nothing after an empty one; a Units_Declaration kept in place; `NOTE` alone for an empty note; SPEC always with `/`; parentheses only where the AST records them and `)(` for implicit multiplication; text for -0, `1E21`, `5E-324`, `Number.MAX_VALUE` and Infinity that re-parses to the same double under `Object.is`; `\n` after every line; `\r` only where a Comment, note or title held one; the AST argument unchanged under `deepEqual`.
    - _Requirements: 1.3, 1.4, 1.5, 3.5, 3.6_
  - [ ] 3.2 Write the Property 2 test
    - **Property 2: Parser round trip**
    - **Validates: Requirements 3.7**
    - Add `testing/strip-positions.testutil.ts`. In `format/round-trip.test.ts`, Property 2 on AST_Generator ASTs (`numRuns: 100`, tag comment).
    - In the same file, one example test loops over every `.dyn` file in `engine/models/` with the same check. Write it as one test containing a loop, not `it.each`, so it passes while the folder is empty and covers the Reference_Model from task 11 on.
    - _Requirements: 3.7_
  - [ ] 3.3 Write the Property 3 test
    - **Property 3: Printer idempotence**
    - **Validates: Requirements 3.8**
    - In `format/round-trip.test.ts`, Property 3 on Model_Text_Generator texts (`numRuns: 100`, tag comment).
    - Checkpoint: ensure all tests pass, ask the user if questions arise.
    - _Requirements: 3.8_

- [ ] 4. Implement Checker passes 1 to 5 with their example tests
  - Design: "Checker (`check/`)", "Data Models: Checked_Model", "Error Handling: Checker Diagnostic codes".
  - Write every test model as a valid model apart from the defect under test (see Notes), so that the passes of tasks 5 and 6 add no Diagnostics to it later.
  - _Requirements: 1.3, 1.5, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11_
  - [ ] 4.1 Create the Checked_Model types, the pass driver and pass 1 (definitions)
    - `check/checked-model.ts` (the design's types without `auxiliaryOrder`, `initializationOrder` and `timeUnit`, which tasks 5 and 6 add), `check/check.ts` (runs every pass, sorts Diagnostics by line, column and code with `compareCodeUnits`, and builds the Checked_Model only when there are none) and `check/symbols.ts` (definitions and Kinds, duplicates, disallowed and repeated `N` Equations, Reserved_Names, and exclusion of reported Equations from later passes). Export `check` and the Checked_Model types.
    - `check/symbols.test.ts` and `check/check.test.ts`: C_DUPLICATE; C_INITIAL_NOT_ALLOWED for an Auxiliary, a Table, a Given_Constant, and DELAY1 and DELAY3 Rates; C_INITIAL_DUPLICATE; C_RESERVED; no further Diagnostic for an excluded Equation; the sort order, including the code tiebreak; the argument unchanged under `deepEqual`.
    - _Requirements: 1.3, 1.5, 4.1, 4.2, 4.11_
  - [ ] 4.2 Implement passes 2 to 4: references, form 1L, SPEC, PRINT and PLOT
    - `check/references.ts`: C_UNDEFINED; one Table 1 lookup for C_SUBSCRIPT (with the permitted form) and C_KIND; form 1L matched on the AST (C_LEVEL_FORM) and C_LEVEL_INITIAL; C_SPEC_COUNT; C_OUTPUT_NAME, C_OUTPUT_DUPLICATE, C_PLOT_SYMBOL, C_PLOT_SCALE and C_PLOT_ENTRIES.
    - `check/references.test.ts`: Table 1 as a list of (Equation type, Kind, subscript, verdict) rows covering every cell, with `DT` and Table Names only unsubscripted and Tables only as argument 1 of TABLE or TABHL; form 1L variants (both forms, a leading sign, another Level, missing parentheses, a term that is not a Rate); no SPEC (line 1, column 1) and a second SPEC; each PRINT and PLOT defect at its position; an eleventh PLOT entry; the columns of a reference, a right side and the `(` of an implicit multiplication.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.11_
  - [ ] 4.3 Implement pass 5: built-in usage
    - `check/builtins.ts`: argument counts from one table (C_ARG_COUNT); C_STATEFUL_PLACEMENT and C_STATEFUL_INPUT; Constant_Expression arguments (C_NOT_CONSTANT); C_INITIAL_CALL; TABLE and TABHL checks in the order of criterion 4.10 (C_TABLE_ARGUMENT, C_TABLE_RANGE, C_TABLE_LENGTH).
    - `check/builtins.test.ts`: a wrong count for each Built_In; SMOOTH in parentheses, with a sign and inside a sum; DELAY1 of a `.K` reference; a `TIME.K` time argument; NOISE in an `N` Equation; a parenthesized Table Name and a LOW that is not a Signed_Literal; INC 0, HIGH below LOW, and a range that is not a whole multiple of INC; a Table with the wrong number of entries.
    - _Requirements: 4.7, 4.8, 4.9, 4.10, 4.11_

- [ ] 5. Implement evaluation order with Properties 4 and 5
  - Design: "Evaluation order (`check/order.ts`)", "Testing Strategy: Generators" (Model generator).
  - _Requirements: 4.11, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [ ] 5.1 Implement `check/order.ts` as pass 6
    - The two dependency graphs, Kahn ordering with the earliest-line tie rule, Tarjan components, the shortest cycle by breadth-first search, Name merging and rotation, and C_SIMULTANEOUS and C_INITIAL_CYCLE with the remedies of criterion 5.4. Add `auxiliaryOrder` and `initializationOrder` to the Checked_Model.
    - `check/order.test.ts`: the source-line tie-break; SMOOTH breaking a loop; the Initialization_Order of a model with Given_Constants, Computed_Constants, a Level, Rates with and without `N`, and SMOOTH and DELAY3 calls (`state` before `step0`); an Auxiliary that references itself; cycle Names and lines in cycle order; an initial-value cycle through a Level's `N` Equation, with remedies; a Rate that references itself with `.JK` and has no `N` Equation; a cycle of Auxiliaries not defined by SMOOTH reported once, as C_SIMULTANEOUS.
    - _Requirements: 4.11, 5.1, 5.2, 5.3, 5.4_
  - [ ] 5.2 Build the model generator and write the Property 4 test
    - **Property 4: Auxiliary ordering**
    - **Validates: Requirements 5.5, 5.1**
    - `testing/arb-model.testutil.ts`: the design's model generator without options (unit classes with a Units_Declaration on every Equation, right sides by class, Computed_Constants built from Given_Constants with their dependencies recorded, a random acyclic same-step graph, a random source order). Keep it free of initial-value cycles as well: an acyclic same-step graph does not ensure that, because SMOOTH inputs and `.JK` reads of Rates without an `N` Equation add initial-value dependencies.
    - `check/order.property.test.ts`: every generated model checks with `ok: true`, and `auxiliaryOrder` equals the ordering rule replayed on the generator's dependency list (`numRuns: 100`, tag comment).
    - _Requirements: 5.1, 5.5_
  - [ ] 5.3 Write the Property 5 test
    - **Property 5: Cycle detection**
    - **Validates: Requirements 5.6, 5.3**
    - Add the `insertCycle` option: `+0*Y.K` terms that close same-step cycles between Auxiliaries of equal units, neither of them defined by SMOOTH.
    - In `check/order.property.test.ts`, Property 5 against the Cycle_Groups that the test computes from a transitive closure of the dependency list: one C_SIMULTANEOUS Diagnostic per group and no other, each `cycle` list a cycle of its own group that starts with its earliest listed Auxiliary, and the Diagnostic on that Auxiliary's `A` Equation (`numRuns: 100`, tag comment). Other codes, such as C_INITIAL_CYCLE, are outside this property.
    - _Requirements: 5.3, 5.6_

- [ ] 6. Implement unit checking with Property 6
  - Design: "Units (`check/unit-algebra.ts`, `check/unit-check.ts`)".
  - _Requirements: 4.11, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [ ] 6.1 Implement normalized unit forms in `check/unit-algebra.ts`
    - Normalized forms, their comparison and their written form, as criterion 6.3 and the design state.
    - `check/units.test.ts`: `prs/week`, `PRS*week^-1` and `1/week*prs` are equal and written `prs*week^-1`; `prs/week*day` equals `prs*day/week`; `1`, `Dimensionless` and `prs/prs` are empty and written `1`; signed exponents and nested groups.
    - _Requirements: 6.3_
  - [ ] 6.2 Implement `check/unit-check.ts` as pass 7
    - U_MISSING, U_TIME_UNIT, U_INITIAL_UNITS and the Time_Unit; `derive(node, required)` with Literal_Expressions, equal-unit groups, time arguments, built-in result units and poison; one U_MISMATCH per Equation at its leftmost mismatch, with the suppression rules of criterion 6.6. Add `timeUnit` to the Checked_Model.
    - Extend `check/units.test.ts`: one case per rule of criterion 6.4; the six examples of criterion 6.5; a SPEC declared `items/week`; an `N` Equation whose declaration differs (U_INITIAL_UNITS stating both forms) and one whose right side differs (U_MISMATCH); the leftmost of two mismatches; a mismatch still reported next to an undefined Name; no U_MISMATCH for an Equation that references an undeclared Name or uses `DT` in a model without a SPEC; one `check` call returning the Diagnostics of Requirements 4 to 6 together, sorted.
    - Every earlier test must still pass. If one fails because a test model or the model generator lacks or mismatches units, fix that model or the generator, not the unit rules.
    - _Requirements: 4.11, 6.1, 6.2, 6.4, 6.5, 6.6_
  - [ ] 6.3 Write the Property 6 test
    - **Property 6: Unit mutation is rejected**
    - **Validates: Requirements 6.7**
    - Add the `restricted` option to the model generator. In `check/units.property.test.ts`, Property 6 over the mutation sites that the test enumerates from the AST with Table 1 (`numRuns: 100`, tag comment).
    - Checkpoint: ensure all tests pass, ask the user if questions arise.
    - _Requirements: 6.7_

- [ ] 7. Vendor SHA-256 and add the UTF-8 encoder
  - Design: "Named choices", "Run identity (`run/identity.ts`, `hash/`)".
  - _Requirements: 1.1, 1.2, 10.1, 10.2_
  - [ ] 7.1 Vendor fast-sha256 1.3.0 as `engine/src/hash/sha256.ts`
    - Take `src/sha256.ts` and `LICENSE` at commit `2cee3ccb977bd4b10e8eeb7fa95036b1d08f2529` of https://github.com/dchest/fast-sha256-js, the `gitHead` that npm records for fast-sha256 1.3.0 (raw files under `https://raw.githubusercontent.com/dchest/fast-sha256-js/2cee3ccb977bd4b10e8eeb7fa95036b1d08f2529/`, for example with `Invoke-WebRequest`). Use this commit: the repository has no 1.3.0 tag, the npm tarball holds only compiled JavaScript, and `master` has a later edit of the file.
    - Header: the full Unlicense text from `LICENSE`, the source URL with the commit, and a "changes from upstream" list. Trim as the design states (remove HMAC, HKDF, PBKDF2 and the default export; add `!` to typed-array reads for `noUncheckedIndexedAccess`) and change nothing else. The file has no imports.
    - `hash/sha256.test.ts`, with inputs from Node's `TextEncoder`: `abc` gives `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`, the empty input gives `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`, and `abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq` gives `248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1`. The source check of subtask 1.3 passes on the file.
    - _Requirements: 1.1, 1.2, 10.1_
  - [ ] 7.2 Implement `engine/src/hash/utf8.ts`
    - The design's encoder (a surrogate pair as one 4-byte sequence, an unpaired surrogate as EF BF BD) and `toHex`.
    - `hash/utf8.test.ts`: bytes equal to Node's `TextEncoder` for ASCII, 2-, 3- and 4-byte characters, a lone high surrogate, a lone low surrogate and a reversed pair; `toHex(sha256(utf8('abc')))` gives the known answer.
    - _Requirements: 10.1, 10.2_

- [ ] 8. Implement the Interpreter with Properties 7, 8, 9 and 10
  - Design: "Interpreter (`run/`)", "Run identity", "Given_Constant listing", "Data Models: Run types", "Error Handling: Run_Error codes".
  - _Requirements: 1.3, 1.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 10.2, 10.3, 10.5, 10.6_
  - [ ] 8.1 Create the run types and the pre-run checks of settings, Seed and Override_Set
    - `run/types.ts` (the design's run types; `print` and `plot` come in task 9) and `run/options.ts` (the design's validation steps 1 to 3: effective settings, N and the intervals by `Math.round`, R_SETTINGS listing every failing setting, R_SEED, and R_OVERRIDE for unknown keys first and bad values second; -0 becomes 0).
    - `run/options.test.ts`: each failing case of criterion 7.2 (NaN, Infinity, -Infinity, `"1"`, zero and negative DT or LENGTH, negative PRTPER or PLTPER, non-whole ratios, N above 100 000), and several at once; LENGTH 0.3 with DT 0.1 gives N = 3 and keeps 0.3; R_SEED for `null`, `"5"`, 1.5, -1 and 4 294 967 296; R_OVERRIDE for the keys `devs` (with `DEVS` defined), a Computed_Constant, a Variable, a Table and a Reserved_Name, and for the values `"12"`, `null` and NaN, with the keys in code-unit order and the Given_Constants in source order in the message.
    - _Requirements: 7.1, 7.2, 7.4, 7.8_
  - [ ] 8.2 Implement the NOISE generator `run/noise.ts`
    - mulberry32 exactly as the design's code, one generator per run, built from the Seed.
    - `run/noise.test.ts`: the design's known answers for Seeds 0 and 4 294 967 295; every value in [-0.5, 0.5) over 100 000 draws; ten equal bins, each within 5 percent of 10 000; two generators from one Seed give the same sequence.
    - _Requirements: 9.8_
  - [ ] 8.3 Implement run identity in `run/identity.ts`
    - Model_Hash, and the Run_ID from the canonical serialization of criterion 10.3 (`num(x)` writes -0 as `0`; override lines sorted with `compareCodeUnits`).
    - `run/identity.test.ts`: the example text of criterion 10.3 exactly; the Model_Hash equals `toHex(sha256(utf8(text)))` of the Normalized_Model_Text; -0 written as `0`; override lines in code-unit order (`B` before `a`).
    - _Requirements: 10.2, 10.3_
  - [ ] 8.4 Compile expressions with eager evaluation and run the step loop
    - `run/compile.ts`: closures for literals, references (each subscript as criterion 8.4 states), operators and parentheses; a call evaluates all its arguments, left to right, before it applies its function; MIN, MAX, CLIP and SWITCH; NOISE calls draw from the run's generator; each Equation result is tested with `Number.isFinite`.
    - `run/run.ts`: the checks of subtask 8.1; Given_Constants with the Override_Set applied, then Computed_Constants, in Initialization_Order (R_NON_FINITE at Step 0); the other step-0 items; steps k ≥ 1 with Levels, then the Auxiliary_Order, then Rates; the Run_Result in the design's key order. Export `run` and the run types.
    - TABLE, TABHL, STEP, RAMP and PULSE come in subtask 8.5, and SMOOTH, DELAY1 and DELAY3 in 8.6. Until then no test runs a model that calls them.
    - `run/run.test.ts`: the first failing check's Run_Error before step 0; TIME at every step; LENGTH 0.3 with DT 0.1 gives N = 3 (four TIME values) and keeps LENGTH 0.3 in the Run_Result; a Rate recorded as its `.KL` value; `.JK` at step 0 reads the initial value; the order of criterion 8.3; a Rate without `N` that calls NOISE draws once at step 0; NOISE draws in column order and Equation order, and a second run with the same Seed draws the same values; the X = -1 example of criterion 8.5; `C X=1E400` fails at Step 0 with its Name and line; a division by zero at a later step gives that Step and TIME; `SWITCH(0,X.K/Y.K,Y.K)` with Y = 0 runs; MIN, MAX, CLIP and SWITCH on both sides of their conditions; overrides reach `N` Equations and Computed_Constants, and -0 becomes 0; the Run_Result fields of criterion 10.6, with overrides in code-unit order and units as written; an absent Seed gives the Run_Result and Run_ID of Seed 0; `// @ts-expect-error` on `run(ast)` and `run(text)`; the arguments unchanged under `deepEqual`.
    - _Requirements: 1.3, 1.5, 7.1, 7.2, 7.3, 7.4, 7.7, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 9.1, 9.8, 9.9, 10.6_
  - [ ] 8.5 Add TABLE, TABHL, STEP, RAMP and PULSE
    - In `run/compile.ts` and `run/run.ts`: TABLE and TABHL by the design's index search, with `RunStop` turned into R_TABLE_RANGE or R_TABHL_NAN; `reach(T)` for STEP and RAMP, once per run; PULSE active steps after the constants, with H evaluated at every step; and the PULSE-interval part of the R_STAGE_TIME check, which must run before the active steps are computed (an interval of 0 would never end that loop).
    - `run/builtins.test.ts`: TABLE and TABHL at every breakpoint and between them; TABLE stopping below LOW, above HIGH and at NaN with the fields of criterion 9.3; TABHL holding its end values and stopping at NaN; action times on, just before and just after the DT/2 boundary; RAMP 0 at kT; PULSE values at T + n × I; NOISE draws inside H at steps where STEP and PULSE return 0; an overridden STEP time moving the step; a PULSE interval below DT failing before step 0.
    - _Requirements: 7.5, 7.7, 9.2, 9.3, 9.4, 9.9_
  - [ ] 8.6 Add the SMOOTH, DELAY1 and DELAY3 stages
    - `run/stages.ts` as the design's stage table, wired into `compile.ts` and `run.ts` (`state` items at step 0; updates from the old state and the inputs of step k − 1); the stage-time part of R_STAGE_TIME, listing each affected Variable with its line, stage time and DT next to any PULSE entries. After this subtask every Built_In runs.
    - `run/stages.test.ts`: each Built_In against its recurrence written out in the test, with SMOOTH of a Level, an Auxiliary and a Rate; DELAY3 stage contents at step 0; a stage time below DT after an override failing before step 0, and one that is below DT by less than 1e-9 × DT running.
    - _Requirements: 7.5, 7.7, 9.5, 9.6, 9.7_
  - [ ] 8.7 Implement the Given_Constant listing
    - `check/given-constants.ts`: `listGivenConstants(model)` as the design's "Given_Constant listing"; export it from `index.ts`.
    - `check/given-constants.test.ts`: one entry per `C` Equation in source order with Name, value (-0 included), trimmed units, line, and the description without its Units_Declaration; an empty listing; the argument unchanged under `deepEqual`.
    - _Requirements: 1.3, 1.5, 7.6_
  - [ ] 8.8 Write the Property 7 test
    - **Property 7: Override isolation**
    - **Validates: Requirements 7.9, 1.5**
    - Add the Override_Set, Run_Settings and Seed arbitraries to `testing/arb-model.testutil.ts`. In `run/overrides.property.test.ts`, Property 7 with the design's oracle: `structuredClone` copies compared with `deepEqual`, and the generator's record of which constants depend on which (`numRuns: 100`, tag comment).
    - _Requirements: 1.5, 7.9_
  - [ ] 8.9 Write the Property 8 test
    - **Property 8: Conservation**
    - **Validates: Requirements 8.7**
    - In `run/conservation.property.test.ts`, Property 8 on generated models and Run_Settings, including negative constants so that Rates go negative and Levels over-drain. Each Level is recomputed from the recorded Rates and the signed terms of its `L` Equation, and a Rate written twice counts twice (`numRuns: 100`, tag comment).
    - _Requirements: 8.7_
  - [ ] 8.10 Write the Property 9 test
    - **Property 9: Non-negativity of guarded count levels**
    - **Validates: Requirements 8.8**
    - Add `testing/arb-guarded.testutil.ts` (the design's Guarded_Drain_Model generator). In `run/guarded.property.test.ts`, Property 9 against Negativity_Tolerance (`numRuns: 100`, tag comment).
    - _Requirements: 8.8_
  - [ ] 8.11 Write the Property 10 test
    - **Property 10: Determinism**
    - **Validates: Requirements 10.5**
    - Add the `noise` option to the model generator. In `run/determinism.property.test.ts`, Property 10 with repeats that reuse X's objects and repeats rebuilt from the same Model_Text and values (`numRuns: 100`, tag comment).
    - Checkpoint: ensure all tests pass, ask the user if questions arise.
    - _Requirements: 10.5_

- [ ] 9. Add print data, plot data and auto-scale to the Run_Result
  - Design: "Print data, plot data and auto-scale (`run/output.ts`)".
  - _Requirements: 10.6, 10.7, 10.8, 10.9_
  - [ ] 9.1 Implement print data and plot data
    - `run/output.ts`: print rows at the Print_Steps and plot data at the Plot_Steps, copied from the series, with the five scale values computed in the design's JavaScript form, and empty plot data when PLTPER is 0. Add `print` and `plot` to the Run_Result type and to `run()`, and update the field-order test of subtask 8.4.
    - `run/output.test.ts`: PRINT order across several PRINT Statements; rows at k = 0, p, 2p, … up to N; no rows when PRTPER is 0; values identical to the series under `Object.is`; given scales with their five values; several PLOT Statements and Scale_Groups in order; `{ times: [], plots: [] }` when PLTPER is 0.
    - _Requirements: 10.6, 10.7, 10.8_
  - [ ] 9.2 Implement auto-scale
    - The design's candidate search: the starting exponent, the (M, E) sequence, `near(n)` through BigInt, the rule for all-equal values, and the fallback when max − min is not finite.
    - Extend `run/output.test.ts`: plotted values from 100 to 140.87 give LOW 100 and HIGH 180; all-equal values 0, 5 and -250; a negative range; one case for each M of 1, 2, 2.5 and 5; LOW and HIGH equal to the doubles nearest n × d and (n + 4) × d.
    - _Requirements: 10.8, 10.9_

- [ ] 10. Implement the Line_Printer
  - Design: "Line_Printer (`plot/`)".
  - _Requirements: 1.3, 1.4, 1.5, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_
  - [ ] 10.1 Implement the number format in `plot/plot-number.ts`
    - The design's "Number format" for scale values and TIME labels.
    - `plot/plot-number.test.ts`: the examples of criterion 11.6 (`0.25`, `-7.5`, `999.99`, `2.5T`, `-123.46M`, `999.99B`, `1.5E-4`, `-2.5E13`); 0 and -0 as `0`; halves rounded away from zero; values at and next to 0.001, 1000, 10^6, 10^9 and 10^12; no result longer than 9 characters.
    - _Requirements: 11.6_
  - [ ] 10.2 Implement `linePrint` in `plot/line-printer.ts`
    - The design's column map: title line, legend wrapping, scale lines, rows with TIME labels, grid marks, plot positions, and superposition and off-scale notes; `''` when PLTPER is 0, and `RangeError` for an invalid index otherwise. Export `linePrint`.
    - `plot/line-printer.test.ts`: on every output, lines of at most 132 characters, none ending in a blank, each ended by `\n`; `''` for any index when PLTPER is 0; a title cut to 67 characters, and the Run_ID alone without a title; a legend longer than 132 characters wrapped after a comma; scale values ending in columns 11, 36, 61, 86 and 111; positions at LOW, at HIGH and at a half; a shared position; values below and above the scale with their notes; TIME labels every 10 rows; the Run_Result unchanged under `deepEqual`. Extend `index.test.ts` to check every named export that criterion 1.3 lists.
    - Checkpoint: ensure all tests pass, ask the user if questions arise.
    - _Requirements: 1.3, 1.4, 1.5, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [ ] 11. Add the Reference_Model with its example tests and Property 11
  - Design: "Reference_Model (`engine/models/workforce-inventory.dyn`)", "Testing Strategy: DT-stability test".
  - _Requirements: 3.5, 3.7, 12.1, 12.2, 12.3, 12.4, 12.5, 12.7_
  - [ ] 11.1 Write the Reference_Model and its static tests
    - Create `engine/models/workforce-inventory.dyn` with the design's model text, character for character, with `\n` line endings and a final `\n`.
    - `engine/src/models.test.ts`: the file parses and checks without Diagnostics; each item of criterion 12.1 (at most 50 Equations, the Forrester NOTE, Levels `INV`, `WF` and `VAC`, SMOOTH, DELAY3 and TABHL, no NOISE, the single STEP in `ORD` with a constant height above 0 and 0.1 × LENGTH ≤ T ≤ 0.5 × LENGTH, `SHIP` as the only `-` Rate of `INV` with `INV.K/DT` in its MIN, a PRINT and a PLOT); the arithmetic of criterion 12.4 computed from the Checked_Model; the file equals `prettyPrint` of its AST. The round-trip loop of subtask 3.2 now covers the file too.
    - _Requirements: 3.5, 3.7, 12.1, 12.4_
  - [ ] 11.2 Test the Reference_Model's behaviour
    - `engine/src/reference.test.ts`, with the SPEC settings, no overrides and Seed 0: step-0 values match the design's equilibrium table; each Variable at each step before kT is within Equivalence_Tolerance of its step-0 value, with kT computed from the run's DT by the rule of criterion 9.4 (not written as 160, so that the DT fallback of subtask 11.3 keeps this test valid); `INV` falls below its initial value after kT; `WF` at step N is above its initial value; every Level meets Negativity_Tolerance; `SHIP` equals `ORD` at every step.
    - _Requirements: 12.2, 12.3_
  - [ ] 11.3 Write the Property 11 test
    - **Property 11: DT stability of the Reference_Model**
    - **Validates: Requirements 12.5**
    - Add `testing/dt-stability.testutil.ts` (D(v) as the DT_Stability_Tolerance row defines it). In `reference.test.ts`, one plain Vitest test with the tag comment (there is no generated input): run A at the SPEC DT, run B at DT/2, and D(v) ≤ 0.01 for every Level, Auxiliary and Rate; a failure lists the worst Variables.
    - If the test fails, first compare the engine with the design's step-0 table and the built-in tests: the design expects a largest D(v) near 0.0027, so a value far from it points to an engine bug. Then halve the SPEC DT in the model file and re-run, only while criterion 12.4 still holds: 0.03125, 0.015625, 0.0078125, 0.00390625. If the test still fails at 0.00390625, stop and ask the human to decide on the model, its SPEC DT or DT_Stability_Tolerance.
    - Agents never change DT_Stability_Tolerance, the definition of D(v), or the set of Variables compared.
    - _Requirements: 12.5, 12.7_

- [ ] 12. Implement the Fixture_Generator and the run-comparison helper
  - Design: "Fixture_Generator and Reference_Run lifecycle", "Testing Strategy: Fixture_Generator tests", "Testing Strategy: Regression_Test".
  - _Requirements: 10.4, 12.6, 12.8, 12.9, 12.10_
  - [ ] 12.1 Implement `generateReference` and the command-line entry
    - `engine/scripts/reference-fixture.ts` with `generateReference(paths, io)` as the design states (every computation before the write; `JSON.stringify(result, null, 2) + '\n'`; `mkdirSync(dir, { recursive: true })`; status 0, or the reason through `io.err`, status 1 and no file), and `engine/scripts/fixture-reference.ts` (paths from `import.meta.url`, `process.exitCode`).
    - No test imports `fixture-reference.ts`: its top-level code writes the real Reference_Run.
    - `engine/scripts/reference-fixture.test.ts`, with every output path inside `mkdtempSync(join(tmpdir(), 'rt-fixture-'))`: status 0; file text equal to `JSON.stringify` of a fresh run plus `\n`; no byte-order mark, no `\r`, a final `\n`; two writes byte-identical; missing parent directories created; the Line_Printer text of every PLOT and the Run_ID printed; a missing model file, a model with a Diagnostic and a model whose run returns a Run_Error each giving a non-zero status, the reason and no file.
    - Add one test that spawns `process.execPath` on a small driver module, written into the temporary directory, that imports `scripts/reference-fixture.ts` by file URL and writes its output there. It checks under plain Node the type-stripping import chain that task 13 runs.
    - _Requirements: 12.6, 12.10_
  - [ ] 12.2 Implement the comparison helper and the Regression_Test messages
    - `testing/compare-run.testutil.ts`: the first differing field path with expected and actual values (numbers equal when `a === b`, so 0 equals -0), and the messages of criterion 12.9. File problems (missing file, invalid JSON, missing `engineVersion`, `overrides`, `settings` or `seed`) name the file, the problem and `npm run fixture:reference -w engine`. A difference states that a human must review it and regenerate the Reference_Run, gives both Engine_Semantics_Versions and the first differing field, and, when the Engine_Semantics_Version and Model_Hash both match, states that the Engine_Semantics_Version must be incremented.
    - `testing/compare-run.test.ts`: every message branch, and 0 against -0, on synthetic objects.
    - Checkpoint: ensure all tests pass, ask the user if questions arise.
    - _Requirements: 10.4, 12.8, 12.9_

- [ ] 13. HUMAN STEP, performed by a human and not by an agent: create the Reference_Run
  - An agent that reaches this task stops and asks the human to perform it. The agent does not run the Fixture_Generator, does not write, stage or commit anything under `engine/fixtures/`, and does not mark this task complete.
  - It comes after tasks 1 to 12, which create and change the Engine and the Reference_Model, and before the Regression_Test of task 14.
  - _Requirements: 12.6, 12.7_
  - [ ] 13.1 HUMAN: run the Fixture_Generator, review the output and commit the Reference_Run
    - With tasks 1 to 12 complete and `npm run verify` passing, run in PowerShell at the repository root: `npm run fixture:reference -w engine`.
    - Review the printed plot and Run_ID against design.md, "Reference_Model", expected behaviour: flat lines (equilibrium) until the STEP at week 10, an inventory dip (`INV` near 218 around week 23.6) and a workforce rise (`WF` peaking near 71.5 around week 34.5 and ending near 63.0). If the output differs, do not commit it; investigate first.
    - Commit only the fixture, with a message that explains why it was created, for example `git add engine/fixtures/workforce-inventory.run.json` and then `git commit -m "Add the first Reference_Run of workforce-inventory.dyn (engine semantics version 1), reviewed against the expected equilibrium, inventory dip and workforce rise" -- engine/fixtures/workforce-inventory.run.json`.
    - _Requirements: 12.6, 12.7_

- [ ] 14. Add the Regression_Test
  - This is the last task: it needs the Reference_Run from task 13 and fails without it.
  - _Requirements: 10.4, 12.8, 12.9, 12.10_
  - [ ] 14.1 Write `engine/src/regression.test.ts`
    - As the design's "Regression_Test": read `engine/fixtures/workforce-inventory.run.json` relative to the test file (read only), report file problems with the messages of subtask 12.2, re-run the current Reference_Model with the recorded Override_Set, Run_Settings and Seed, and compare every field with `compare-run.testutil.ts`.
    - If the test fails, leave the fixture alone. With a fixture just written by the same engine, the cause is nondeterminism or a comparison bug: fix it, and ask the human whether the Reference_Run must be regenerated.
    - _Requirements: 10.4, 12.8, 12.9, 12.10_

## Notes

- No task is optional. The property tests are required by the brief, and each example test listed is one that a criterion needs. Every one of the 100 criteria is cited by at least one task.
- Each property test calls `fc.assert(fc.property(...), { numRuns: 100 })` or more runs and starts with `// Feature: dynamo-interpreter, Property N: <title>`. Property 11 has no generated input, so it is a plain Vitest test with the same tag.
- The task-gate hook runs `npm run verify` after every task and subtask and times out after 300 seconds. Run it yourself (PowerShell, repository root) before marking a task complete, and keep generated models and run lengths at the sizes the design gives. `npm test -w engine` runs the engine tests alone.
- Two departures from the design's step list keep tasks green: the AST_Generator and Model_Text_Generator move from step 3 to subtask 2.5, because Property 1 needs them; and each generator option and companion arbitrary (Override_Sets, Run_Settings, Seeds) is added in the subtask whose property first uses it, so no task leaves unused code.
- From task 4 on, every test model is valid apart from the defect under test: one SPEC Statement with a single Unit_Name such as `(UNITS: week)`, a Units_Declaration on every Equation that criterion 6.1 requires, balanced units, an `N` Equation for every Level and no unintended cycle. Otherwise the order pass of task 5 or the unit pass of task 6 adds Diagnostics to tests that passed before.
- Types grow across tasks: the Checked_Model gets `auxiliaryOrder` and `initializationOrder` in subtask 5.1 and `timeUnit` in 6.2, and the Run_Result gets `print` and `plot` in 9.1. Tests assert on the fields they check; 9.1 updates the field-order test of 8.4.
- Tasks 1 to 12 build Engine_Semantics_Version 1 and do not increment it. After task 13, a change that alters a computed value, a NOISE value, a Run_Result field or the canonical serialization increments `ENGINE_SEMANTICS_VERSION` in the same change (criterion 10.4), and a human regenerates the Reference_Run.
- Library files never contain the word `Date` or the text `Math.random`, not even in a comment, because the source check is textual.
- Windows dev machine: write every file with `\n` line endings (`.gitattributes` sets `eol=lf`), sort only with an explicit comparator such as `compareCodeUnits`, and give commands for PowerShell.
- The dependency graph has one subtask per wave. The task-gate hook typechecks and tests the whole working tree after each subtask, so a half-written file from a parallel subtask would fail its neighbour's gate.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2"] },
    { "id": 5, "tasks": ["2.3"] },
    { "id": 6, "tasks": ["2.4"] },
    { "id": 7, "tasks": ["2.5"] },
    { "id": 8, "tasks": ["3.1"] },
    { "id": 9, "tasks": ["3.2"] },
    { "id": 10, "tasks": ["3.3"] },
    { "id": 11, "tasks": ["4.1"] },
    { "id": 12, "tasks": ["4.2"] },
    { "id": 13, "tasks": ["4.3"] },
    { "id": 14, "tasks": ["5.1"] },
    { "id": 15, "tasks": ["5.2"] },
    { "id": 16, "tasks": ["5.3"] },
    { "id": 17, "tasks": ["6.1"] },
    { "id": 18, "tasks": ["6.2"] },
    { "id": 19, "tasks": ["6.3"] },
    { "id": 20, "tasks": ["7.1"] },
    { "id": 21, "tasks": ["7.2"] },
    { "id": 22, "tasks": ["8.1"] },
    { "id": 23, "tasks": ["8.2"] },
    { "id": 24, "tasks": ["8.3"] },
    { "id": 25, "tasks": ["8.4"] },
    { "id": 26, "tasks": ["8.5"] },
    { "id": 27, "tasks": ["8.6"] },
    { "id": 28, "tasks": ["8.7"] },
    { "id": 29, "tasks": ["8.8"] },
    { "id": 30, "tasks": ["8.9"] },
    { "id": 31, "tasks": ["8.10"] },
    { "id": 32, "tasks": ["8.11"] },
    { "id": 33, "tasks": ["9.1"] },
    { "id": 34, "tasks": ["9.2"] },
    { "id": 35, "tasks": ["10.1"] },
    { "id": 36, "tasks": ["10.2"] },
    { "id": 37, "tasks": ["11.1"] },
    { "id": 38, "tasks": ["11.2"] },
    { "id": 39, "tasks": ["11.3"] },
    { "id": 40, "tasks": ["12.1"] },
    { "id": 41, "tasks": ["12.2"] },
    { "id": 42, "tasks": ["13.1"] },
    { "id": 43, "tasks": ["14.1"] }
  ]
}
```
