# Health app · v5 implementation brief

Give the coding agent the extracted folder and access to the existing app repository. Keep this folder outside the app’s production asset directories.

## Prompt for the coding agent

> Implement the v5 mobile UI in our existing health app. Read this brief and the relevant sections of `spec/BEHAVIOUR.md` before editing. Inspect the repository instructions, current UI, data sources and tests. Identify what already works, then implement the gaps in the existing stack. Keep existing service contracts, navigation conventions, user data and working flows intact.
>
> Start with the shared day and dark themes and a working path from Health to Sleep, a selectable vital overlay and the stage breakdown. Then finish the remaining Health screens, check Today and Nutrition, and bring Training into visual alignment while preserving completed work. Work through the full scope. Use the supplied fixtures only in tests and previews. Where the app lacks a source, show a truthful unavailable state and document the missing integration.
>
> Compare rendered screens with the matching reference images in both themes. Run the project’s build and tests, add coverage for the behaviours in `checks/ACCEPTANCE.md`, and report changed areas, screenshot evidence, commands and results, unresolved data gaps and deviations. Do not stop at a proposal.

## What to preserve

The product started as a nutrient tracker. Name search, barcode scanning, quantity entry, macros, vitamins and minerals remain core workflows. The app already integrates Health Connect and uses microservices. The owner considers the Training design nearly complete. Check the actual implementation before estimating gaps.

| Area | Design commitment | First state to inspect |
| --- | --- | --- |
| Navigation | Today, Nutrition, Training and Health, in that order. Health opens on its summary. | s10, s12 |
| Sleep | Light day mode with restrained purple accents. Charcoal dark mode with a moonlit header. Five small overnight cards in one row. Select a vital to overlay it on sleep stages. | s41, s52, s57 |
| Health | Separate awake and sleep stress. Distinguish latest vitals, overnight averages and seven-day trends. | s42, s44, s46, s45, s47 |
| Nutrition | Green palette, fast logging from search or scan, editable serving and meal, reversible updates. | s11, s13, s14, s32 |
| Training | Orange accents, workout plans, muscle targeting, logging, rest and progress. | s1, s2, s3, s7, s17 |

## Where to look

1. Open [the offline viewer](reference/viewer.html) in a browser after extracting the whole ZIP. Select **Compare** and **Tap areas**. Choose a state or follow the example links. The external controls, status bar, phone frames and board headings belong to the presentation.
2. [The supplied dark boards](reference/boards.pdf) show 33 views. [The walkthrough](reference/walkthrough.pdf) contains 87 example states per theme. The first 87 pages are dark, the next 87 are day. Both use illustrative data. The walkthrough opens on Sleep to demonstrate the feature.
3. [Screen index](spec/screens.json) maps every state to its walkthrough pages and linked states. Each of the 33 board views also has an unframed 400 × 872 PNG for each theme in `reference/dark/` and `reference/day/`. State IDs denote examples of reusable UI. Never create a route for each screenshot.
4. [Behaviour](spec/BEHAVIOUR.md) covers state transitions, data semantics and review decisions. [Tokens](spec/tokens.json) and [assets](assets/README.md) provide implementation values and source artwork. [Fixtures](spec/fixtures.json) contain reproducible examples. [Acceptance checks](checks/ACCEPTANCE.md) include expected results.
5. The optional command `python3 checks/verify.py` checks the extracted handoff using the Python standard library. The app still needs its own build, functional and visual tests.

## How to resolve differences

Use the attached v5 boards for dark appearance, the corresponding day references for light appearance and the product requirements above for behaviour. Use the repository for implementation details, authentication, permissions, data meaning and persistence. Prototype links sometimes jump past real inputs. Preserve the real operation in those cases. Flag unresolved conflicts in the delivery notes.

There is no application source in this kit. The framework, service routes, permission inventory, metric availability and existing test commands are unverified. Keep changes scoped to the requested UI and its required data bindings. Do not replace the app with the reference HTML or ship the PDFs, mock data, device chrome or reference viewer.
