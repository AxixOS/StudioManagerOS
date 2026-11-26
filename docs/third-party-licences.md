# Third-party licences

StudioManagerOS installs 937 packages; 631 of them are shipped with the platform, the rest only build or test it. This list is made by `node tools/licences.mjs` from what pnpm installs.

| Licence | Packages | Shipped |
|---|---|---|
| MIT | 681 | 428 |
| Apache-2.0 | 159 | 133 |
| ISC | 32 | 26 |
| BSD-3-Clause | 20 | 16 |
| BSD-2-Clause | 19 | 10 |
| BlueOak-1.0.0 | 11 | 9 |
| MPL-2.0 | 4 | 2 |
| CC0-1.0 | 2 | 1 |
| (Apache-2.0 AND BSD-3-Clause) | 1 | 1 |
| Apache-2.0 AND LGPL-3.0-or-later | 1 | 1 |
| Apache-2.0 AND MIT | 1 | 1 |
| CC-BY-4.0 | 1 | 1 |
| Unlicense | 1 | 1 |
| SEE LICENSE IN LICENSE.md | 1 | 0 |
| FSL-1.1-Apache-2.0 | 1 | 0 |
| 0BSD | 1 | 1 |
| (MIT OR CC0-1.0) | 1 | 1 |

## Not plainly permissive

- `@axe-core/playwright` 4.14.0: MPL-2.0 (build or test only)
- `axe-core` 4.14.0: MPL-2.0 (build or test only)
- `lightningcss` 1.33.0: MPL-2.0 (shipped)
- `lightningcss-win32-x64-msvc` 1.33.0: MPL-2.0 (shipped)
- `@img/sharp-win32-x64` 0.35.5: Apache-2.0 AND LGPL-3.0-or-later (shipped)
- `inngest-cli` 1.52.0: SEE LICENSE IN LICENSE.md (build or test only)
- `sentry` 0.49.0: FSL-1.1-Apache-2.0 (build or test only)

## Services the self-hosted stack runs

- PostgreSQL: the PostgreSQL License.
- The Inngest server: Server Side Public License with delayed publication under Apache-2.0 after three years; the SDK the platform imports is Apache-2.0. Running it for your own studio is not offering it as a service.
- Mailpit, for trying the stack without a mail provider: MIT.
- Models: the platform calls Claude through Anthropic's API with the operator's own key and under the operator's own terms with Anthropic. No model is distributed.
