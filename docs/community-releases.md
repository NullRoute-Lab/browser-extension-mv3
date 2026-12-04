# Maintaining community releases

NullRoute-Lab publishes unofficial Chromium prereleases. Users can find the Vivaldi and Chrome installation, in-place update, and rollback instructions in the [README](../README.md). Windscribe develops the upstream extension and operates its service. It has no affiliation with this fork.

## Choosing a candidate

The release workflow lives on the fork's default branch, `public`. GitHub checks on Mondays at 04:31 UTC. Maintainers can also choose **Community patched extension → Run workflow → public** in Actions. The runner uses Windscribe's public source and location feeds. It runs independently of maintainers' computers and requires no Windscribe account. [Workflow](../.github/workflows/community-patch-release.yml) · [Run history](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml)

1. Detection reads Windscribe's `public` HEAD, branches and numeric version tags, and verifies that `package.json` and `src/manifest.json` agree. It may select a newer tagged descendant with consistent versions. Ambiguous history requires review. The experimental branch is listed for visibility.
2. A fingerprint covers upstream source entries, file modes and submodule pins, excluding documentation. A source change can trigger a build within the same upstream version. The detector compares the source and patch fingerprints with completed releases and reserves existing tag and draft revision numbers.
3. An ordinary run skips a matching complete release. For a rehearsal, select **validate_only**. This exercises the build and release checks even for an already released source. It cannot create a tag or publish assets.
4. A new candidate uses the next available `v<upstream-version>-wsfix.<revision>` tag. The manifest retains the original Windscribe version. The tag identifies the release pipeline commit. The release metadata separately identifies the exact upstream and patch commits.

GitHub can delay scheduled runs and can deactivate a public repository's schedule after 60 days of inactivity. Check the latest scheduled run and workflow state in Actions if a check is overdue. A maintainer can re-enable a disabled workflow there. [GitHub schedule reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Build and verification gates

| Stage | What must pass |
| --- | --- |
| Prepare | Check out the detected upstream SHA in a disposable workspace. Confirm reviewed messaging architecture, security-sensitive inputs, submodule origin and exact uBO commit. Apply reviewed compatible overlays. If an independent upstream implementation appears to resolve tab fan-out, run the trusted transport probe against the installed dependency. Ambiguous or failing behavior requires review. |
| Obtain public build data | Fetch fresh free and Pro Chrome server lists from Windscribe's official asset CDN or its approved fallback. Validate their timestamps and agreement after reducing them to location and group IDs, country, time zone and coordinates. An unavailable or inconsistent feed stops the build. |
| Install and audit | Use the frozen dependency lockfile in a constrained container with lifecycle scripts disabled. Yarn’s exit status, advisory rows and summary counts must agree. A missing or incomplete audit, or any critical finding, blocks publication. Counts include the full dependency tree. High-severity advisory identifiers are disclosed in the build information. |
| Build and test | Run Redux and build-location regressions, simulated large-tab tests, lint, TypeScript checks and a production build with network access disabled. Check generated privacy scripts, compiled API and fallback hosts, manifest permissions and filtering resources. The temporary production configuration contains public values only. |
| Browser smoke | Open the built popup in a disposable, offline Chrome for Testing 131 profile. Check the production Redux state and enabled filtering rulesets, stop the MV3 worker and verify that a subsequent state request wakes it. |
| Package and publish | Package the complete extension and licenses. Verify the current Actions artifact's identity, run, commit and SHA-256, the inner ZIP and its checksum, manifest and metadata. Only the authorized publisher may create a fresh tag and draft. It verifies each uploaded asset's digest before publishing the prerelease. |

The complete release controls have a separate digest in candidate provenance. Changes to documentation or the publisher alone do not warrant another extension download. When a change outside the overlays alters the extension itself, for example a new build image, production API configuration or location transformation, increment `BUILD_RECIPE_REVISION` in `automation/common.py`. This changes the release fingerprint.

The build runs with read access. The write-capable job is restricted to the canonical repository, organization and release branch. Its identity gate uses numeric GitHub IDs, which survive renames. A transfer to another owner requires an explicit review. Action revisions and container images are pinned. The publisher executes trusted controls and treats the candidate as data.

Every published version has four assets. `windscribe-community.zip` contains `manifest.json` at the archive root. `SHA256SUMS` covers the ZIP. `BUILD-INFO.json` records source, patches, pipeline, audit and test evidence. `CHANGELOG.md` links the upstream changes, build run and installation guide. Existing tags and assets are retained, including older releases whose embedded provenance links use the repository name at the time of publication.

## Runtime overlays

Preparation applies the worker hydration and offscreen response patches in both Redux integration modes. It checks the pinned uBlock resource and re-embeds the changed function in every reviewed readable Chromium ruleset which contains it. The build checks the installed Redux initial-state callback before compiling. Changed code or a changed bundle inventory requires review. The runtime patch files and the embedding code contribute to the release fingerprint. [Runtime investigation](runtime-errors.md)

The reviewed security lock pins cross-spawn 7.1.0 and websocket-driver 0.8.0 for the development dependency tree. An ordinary SockJS round trip was tested with the updated WebSocket driver. Publication still requires zero critical audit findings. [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [websocket-driver advisory](https://github.com/advisories/GHSA-v36f-rjg3-3v46)

The offline browser suite configures the blocker in a disposable profile, verifies fetch, cancellation and DNR behavior, then closes and discards tabs during pending responses. It stops the worker and checks the first state reply. Two loopback HTTPS proxies exercise the extension's PAC and HTTP 407 handler, including route switching and disconnect. Only a temporary fixture certificate is trusted in that browser. BUILD-INFO.json records the transport counts at each simulated tab count.

## Reviewing failures and updating overlays

Start with the first failing step in the run. Retry a temporary service or runner failure after availability returns. A failed security, compatibility or audit gate needs investigation before the next publication. The last published release stays available. If publication stopped after reserving a tag or uploading a draft, inspect it in Releases. Preserve it while investigating. Detection accounts for occupied revision numbers on a subsequent run.

For a source update, compare the recorded upstream commits. Inspect new content-script consumers, background messaging, proxy and auth paths, build inputs and manifest capabilities. If uBO changes, review the Windscribe-specific integration checklist before updating a pin. Match any revised overlay to a reviewable commit and update the baseline, policy and behavioral tests together. Keep changes to the upstream PR branch independent of release-control maintenance. [uBO integration](ubo-lite-mirror.md) · [Upstream performance PR](https://github.com/Windscribe/browser-extension-mv3/pull/8)

Run the control tests from the repository root, then use the validation-only workflow on the reviewed revision. The Actions logs give the failing step, upstream SHA and tool results. Keep account details, raw browser logs and profile data out of reports.

```sh
python3 -m unittest discover -s automation/tests -v
actionlint .github/workflows/community-patch-release.yml
```

## Manual validation before relying on a candidate

Use an isolated browser profile and a legitimate test account. Confirm normal sign-in, connection to the selected region, the intended browser route, disconnect/reconnect and behavior after a browser restart. Exercise proxy allowlists, filtering, WebRTC handling and privacy warps relevant to the intended setup. For a performance check, compare the same tab fixture, state updates and trace interval. Record the tag, browser version, OS, steps and aggregate results. Keep IPs, browsing URLs and credentials private.

CI cannot reproduce account-specific location availability, authenticated routing or every privacy setting. Its dependency report includes build and test tools alongside packages that can be bundled into the extension. Assess individual advisories against shipped code and configuration. The checksum detects corruption against the published digest. It supplies no independent signature.
