# Engineering Principles & Code Quality Standards

These principles govern all code written, modified, or refactored in this project. They are intended to ensure that the codebase remains modular, maintainable, readable, extensible, and predictable as it grows.

## 1. Modularity and Separation of Concerns

1. Every module should have a clearly defined responsibility.
2. A module should encapsulate a coherent piece of functionality rather than becoming a dumping ground for unrelated logic.
3. Separate business logic, data access, presentation, validation, orchestration, and infrastructure concerns.
4. Avoid placing unrelated functionality in the same file, class, or function.
5. Modules should expose clear interfaces and hide unnecessary implementation details.
6. Prefer composition of smaller, focused components over large components that handle multiple responsibilities.
7. Avoid circular dependencies. Dependencies should flow in a deliberate, predictable direction.
8. Keep modules loosely coupled and highly cohesive.
9. A change to one feature should not require unrelated parts of the application to change.

## 2. DRY (Don't Repeat Yourself)

1. Never duplicate substantial blocks of logic when a shared implementation is appropriate.
2. Identify repeated logic and consider extracting it into reusable functions, modules, services, or components.
3. Maintain a single source of truth for shared business rules, configuration, constants, and validation logic.
4. Avoid maintaining multiple implementations of the same calculation, transformation, or business rule.
5. Reuse existing utilities and abstractions before introducing new ones.
6. Do not create abstractions prematurely. Two pieces of code that look similar are not necessarily expressing the same underlying concept.
7. Prefer a small amount of intentional duplication over a premature abstraction that introduces unnecessary coupling.

## 3. Function and Component Design

1. Every function should have one clear, understandable responsibility.
2. Keep functions reasonably small. Extract internal steps when doing so improves comprehension or enables reuse.
3. Avoid functions with excessive parameters. Group related parameters into meaningful objects where appropriate.
4. Avoid deeply nested conditionals. Use guard clauses, early returns, and extracted functions to simplify control flow.
5. Functions should have predictable inputs and outputs.
6. Avoid hidden side effects. Functions that modify external state should make this behavior explicit.
7. UI components should focus on presentation and interaction rather than containing substantial business logic.
8. Avoid excessively generic components with numerous configuration options when simpler, purpose-specific components would be clearer.

## 4. Readability and Naming

1. Write code for human comprehension first, machine execution second.
2. Use descriptive names that communicate intent and responsibility.
3. Avoid ambiguous abbreviations, unexplained acronyms, and meaningless names such as `data`, `result`, `temp`, or `helper` when more descriptive alternatives exist.
4. Use consistent naming conventions throughout the project.
5. Prefer straightforward implementations over clever or unnecessarily sophisticated solutions.
6. Avoid excessively long expressions. Break complicated operations into named intermediate steps.
7. Use comments to explain WHY something is done, not merely restate WHAT the code does.
8. Remove outdated, redundant, misleading, or unnecessary comments.
9. Ensure file and directory names accurately reflect their contents and responsibilities.

## 5. Architecture and Dependency Management

1. Respect the established project architecture and existing conventions.
2. Do not introduce new architectural patterns, frameworks, libraries, or abstractions without a clear justification.
3. Keep business rules independent of infrastructure wherever practical.
4. Centralize configuration and avoid scattering hardcoded values throughout the codebase.
5. Use dependency injection or explicit dependency passing where it improves testability and reduces coupling.
6. Avoid unnecessary dependencies. Prefer existing project capabilities when they adequately solve the problem.
7. Define clear boundaries between internal modules and external services.
8. Handle external service integrations through dedicated interfaces or adapters where appropriate.

## 6. Error Handling and Defensive Programming

1. Handle errors explicitly and at the appropriate architectural boundary.
2. Never silently swallow errors.
3. Avoid using exceptions as ordinary control flow.
4. Provide meaningful error messages that communicate what failed and, where appropriate, how to investigate it.
5. Validate external inputs at system boundaries.
6. Never assume external APIs, databases, user inputs, or third-party services will always return valid data.
7. Avoid excessive defensive checks for conditions that are already guaranteed by the application's internal contracts.
8. Preserve useful error context when propagating errors.

## 7. Type Safety and Data Integrity

1. Use the project's type system consistently and effectively.
2. Avoid `any`, unsafe type assertions, and equivalent escape hatches unless absolutely necessary.
3. Define explicit interfaces, schemas, or types for important domain objects and external data structures.
4. Avoid duplicating type definitions across modules.
5. Keep data contracts consistent between application layers.
6. Prefer explicit, predictable data transformations over implicit conversions.
7. Validate untrusted data before allowing it into core business logic.

## 8. Testing and Reliability

1. Write tests for important business logic, edge cases, and critical system behavior.
2. Prefer unit tests for isolated logic and integration tests for interactions between modules.
3. Tests should verify observable behavior rather than implementation details.
4. Avoid duplicating production logic inside tests.
5. Ensure bug fixes include regression tests where practical.
6. Do not modify or remove tests merely to make an implementation pass.
7. Run relevant tests after modifying existing functionality.
8. Treat failing tests as issues to investigate, not obstacles to bypass.

## 9. Codebase Hygiene

1. Remove unused imports, variables, functions, dependencies, and dead code.
2. Avoid leaving commented-out code in the codebase.
3. Avoid unnecessary files, folders, abstractions, and layers.
4. Keep files focused and reasonably sized. Split them when their responsibilities become difficult to understand or maintain.
5. Avoid creating multiple competing implementations of the same feature.
6. Maintain consistent formatting and linting conventions.
7. Avoid introducing technical debt without explicitly understanding and documenting the trade-off.
8. Do not leave unfinished implementations, placeholder logic, or unexplained TODOs.

## 10. Change Management

1. Before modifying code, inspect the relevant existing implementation and understand its dependencies.
2. Prefer modifying and extending existing functionality over creating parallel implementations.
3. Make the smallest coherent change that solves the problem.
4. Avoid unrelated refactoring when implementing a feature or fixing a bug.

## 11. The Behaviour Manifest

1. Everything that shapes how the AI behaves lives in `src/behaviour/`, one file for each part: the models (`models.ts`), the limits (`limits.ts`), the switches (`switches.ts`), and every prompt that a model reads (`prompts/`, one file for each reader: `slides.ts`, `ideas.ts`, `vision.ts`).
2. Put each new prompt, model choice, limit or switch in the file for its part. Never write it in the module that uses it.
3. Import each name from its own file, for example `import { MAX_IDEAS } from "../behaviour/limits.js"`. Never copy a value or a text into a module.
4. A prompt is a template with `{names}`. The calling code fills them in with `fillPrompt` from `src/llm/fill.ts`. The code that builds data for a prompt (the transcript segments, the slot schema, the archetype list) stays in its own module.
5. Each setting has the name of its environment variable, for example `DEEPSEEK_MODEL`. `src/config.ts` merges the default with the environment. The code reads the merged value from `config`.
6. Data that a prompt uses stays with its own code: the archetypes (`archetypes/starters.json` and the `archetypes` table) and the slot schema of each style (`templates/<slug>/schema.json`). `src/behaviour/README.md` says where each one is.
7. No file in `src/behaviour/` imports from the app.
8. When you move or change a prompt, keep its history comments with it. To prove that a move changed no text, run `npm run prompts -- before.json` before the move and `npm run prompts -- after.json` after it. The two fingerprints must be equal.
9. `tests/behaviour.test.ts` checks rules 2, 3 and 7. Do not weaken it to make a change pass.

## 12. Tool-First Feature Design

1. When you add a capability that calls a model or an outside service, first decide if it is a tool of its own (`src/tools/<name>/tool.ts`). Do not add special-case branches to a route, to the pipeline, or to an existing tool.
2. Make a new, single-purpose tool when the capability has its own responsibility, inputs, validation rules, or failure mode. Examples are finding the narrative arcs of a transcript, or making a carousel from one arc. Change an existing tool only to fix a bug or to change that tool's own core responsibility.
3. Keep tools composable. A tool does one clear job. When two tools need the same code, put it in the model layer (`src/llm/`) or in a shared domain module. Do not put it in one of the tools.
4. Every tool follows the contract in `src/tools/contract.ts`. `tests/tool-boundaries.test.ts` enforces it:
   - Define its own `Input` and `Output` types and `async function run(input: Input): Promise<Output>` in `src/tools/<name>/tool.ts`. Register it in `src/tools/registry.ts`.
   - Import only from `src/behaviour/`, `src/config.ts`, `src/types.ts`, `src/llm/`, `src/transcripts/parse.ts`, `src/templates/inject.ts`, `src/templates/archetype.ts`, `src/tools/contract.ts`, and its own folder. Never import another tool, `src/db/`, a store, the server, the pipeline, or `better-sqlite3`.
   - Return `{ ok: true, ... }`, or a `Failure` with an error code and a message. Do not throw to the caller. Do not write to the database.
5. The routes (`src/server/`) and the pipeline (`src/pipeline/variantJob.ts`) call a tool through `TOOLS` in the registry. They save what the tool returns, and they turn each error code into a response.
6. A tool that calls a model has an offline mock in its own folder, so that the app runs with no API key.

## 13. Checks

Run these checks after a change. Each one must pass:

- `npm run typecheck`
- `npm test`: the rules of sections 11 and 12.
- `npm run verify`: the validation layers, the prompts and the mocks.
- `npm run check`: every template follows `TEMPLATE-CONTRACT.md`.

## 14. Deploys

AGENTS.md has the deploy steps: the landing page goes to Cloudflare with `cf deploy`, and the app goes to Render from `main`.

@AGENTS.md
