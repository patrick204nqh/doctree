# Releasing

A `v*` tag publishes `@patrick204nqh/doctree` to npm through `.github/workflows/release.yml`.
Publishing happens **only in CI** (provenance needs GitHub Actions OIDC): never run
`npm publish` locally.

The Chrome Web Store is separate: `npm run package` builds `doctree.zip`.

## One-time setup

- An npm account that owns the `@patrick204nqh` scope.
- The repo secret `NPM_TOKEN`: an npm granular access token with read and write on `@patrick204nqh/doctree`, created at npmjs.com under Access Tokens, then:
  `gh secret set NPM_TOKEN -R patrick204nqh/doctree`
- The token expires. Check its expiry on npmjs.com, and renew it and set the secret again before then.

## Steps

1. `main` is green and the working tree is clean.
2. Move the `CHANGELOG.md` `Unreleased` notes into a new dated version section.
3. Set the same version in `manifest.json` and `package.json` (the Chrome extension and the npm package share one version), then commit:
   `chore: release X.Y.Z`
4. Tag and push:
   ```bash
   git tag vX.Y.Z
   git push && git push --tags
   ```
5. The `release` workflow checks that the tag equals both versions, runs `npm test`, publishes with `--provenance`, and creates the GitHub Release with generated notes. Watch the run; the package page on npm shows the provenance badge.

A tag that does not match `package.json` and `manifest.json` stops the run before anything is published. A version already on npm cannot be published again: bump it and tag a new one.

The workflow can also be started by hand (`workflow_dispatch`) to publish the current `main` without a tag; it then skips the tag check and the GitHub Release.
