# Contributing

Thank you for wanting to help. StudioManagerOS is licensed under the AGPL-3.0-only ([LICENSE](LICENSE)). The agreement a contribution is made under is being written, and will be stated here before pull requests are accepted.

Until then:

- **Issues** are welcome: a bug with the steps to reproduce it, or an idea with the problem it solves.
- **Security reports** go privately, as [SECURITY.md](SECURITY.md) describes.

When contributions open, a pull request will need:

- `pnpm verify` green: lint, types, tests, formatting, the build and the smoke suite
- a smoke test for a new feature's main path, and unit tests for its rules
- the rules in [docs/development.md](docs/development.md#rules-the-code-keeps) kept
