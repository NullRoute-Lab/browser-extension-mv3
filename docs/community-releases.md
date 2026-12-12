# Maintaining community releases

NullRoute-Lab publishes unofficial Chromium prereleases. Users can find the Vivaldi and Chrome installation, in-place update, and rollback instructions in the [README](../README.md). Windscribe develops the upstream extension and operates its service. It has no affiliation with this fork.

## December 12, 2026 source decision

The published community source base remains **4.3.1**. On December 12 the upstream [public branch](https://github.com/Windscribe/browser-extension-mv3/commit/cfb29151334e38707d7cfffa3b52fc87c8de3f3f) had matching 4.3.1 package and manifest versions. [Experimental](https://github.com/Windscribe/browser-extension-mv3/commit/16b86772b47f38b34cf9e83730e24b29e6b76c86) advertised 4.2.1. The repository exposed no other branches, tags or GitHub releases. Neither short build ID below resolved through its commits API. The [older extension repository](https://github.com/Windscribe/browser-extension) and [vendor changelog](https://windscribe.com/changelog) did not establish corresponding MV3 source. [PR #8](https://github.com/Windscribe/browser-extension-mv3/pull/8) remained open. [PR #9](https://github.com/Windscribe/browser-extension-mv3/pull/9) proposes different API fallback behavior and has not been merged.

| Distribution | Observed version | Evidence |
| --- | --- | --- |
| [Chrome stable](https://chromewebstore.google.com/detail/free-vpn-for-chrome-vpn-e/hnmpcagpplmpfojmgmnngilcnanddlhb) | 4.3.2, December 11 | Signed CRX3, debug build ID `eacdf912`, SHA-256 `90d6a788693a2570f82a4b4949457a18a0aa5370c83e5b32c07f33fa349bc80d` |
| [Edge](https://microsoftedge.microsoft.com/addons/detail/windscribe-free-proxy-a/dkkdbpgldnmkhcliffjpajcfdjkcaddf) | 4.3.2, December 8 | Signed CRX3, debug build ID `df84904d`, SHA-256 `daded2e73f4f5a32bd1ff311fde99d1862e86610ad62ced5da91475cf3c84eb4` |
| [Chrome experimental](https://chromewebstore.google.com/detail/fgcngeihbacfndglmmmdkkdlhgndkaaf) | 4.3.9-beta | Store listing only |

The two stable packages came from the vendors' extension update services. Inspection verified the CRX3 proofs and matched the signing key hashes and signed IDs to the listings before unpacking. The comparison used a local build of public 4.3.1 with the original runtime, locked dependencies and public location data. No store package enters the community build.

* Both 4.3.2 builds restrict proxy authentication to active proxy states, 407 proxy challenges and recognized hostnames. They reduce authentication logging. The community overlay independently checks the active route and Autopilot hosts and omits challenge details from the log.
* Both use hostname-based PAC exclusions and clear the proxy setting on disconnect, consistent with [issue #3](https://github.com/Windscribe/browser-extension-mv3/issues/3). The fork retains 4.3.1's allowlist and explicit direct mode. Releasing control could expose another configured proxy on disconnect. This deserves separate compatibility testing.
* Both guard the startup notification fetch with session storage and include a review prompt. The compiled IndexedDB support code changed. Exact dependency and lockfile changes remain unknown. The Chrome package's canvas, font and FingerprintJS wrappers differ in implementation, with similar visible protection logic. No complete equivalence claim is possible from minified code.
* The 4.3.1 worker and hub were byte-identical to their 4.3.2 counterparts. The same probe, check-IP order, primary and backup API hosts, DoH lookup and Redux tab broadcast were visible. Both stores retain the Chromium 122 floor, permission sets, all-host access and uBO build `7ec4565b`. The Chrome ruleset files matched the unpatched source build. Edge uses relative ruleset paths.
* A store update alone cannot justify a source upgrade. Reassess the auth, PAC, filtering, dependencies and worker changes when the corresponding source lands. Keep each reviewed correction until equivalent behavior passes the tests.

## Choosing a candidate

The release workflow lives on the fork's default branch, `public`. GitHub checks on Mondays at 04:31 UTC. Maintainers can also choose **Community patched extension → Run workflow → public** in Actions. The runner uses Windscribe's public source and location feeds. It runs independently of maintainers' computers and requires no Windscribe account. [Workflow](../.github/workflows/community-patch-release.yml) · [Run history](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml)

1. Detection reads Windscribe's `public` HEAD, branches and numeric version tags, and verifies that `package.json` and `src/manifest.json` agree. It may select a newer numeric tag only on an unambiguous descendant. A conflicting display version, including a beta label, stops detection. Experimental and store versions never drive selection. Store comparisons are manually dated because store pages change independently of public source.
2. A fingerprint covers upstream source entries, file modes and submodule pins, excluding documentation. A source change can trigger a build within the same upstream version. The detector compares the source and patch fingerprints with completed releases and reserves existing tag and draft revision numbers.
3. An ordinary run skips a matching published prerelease only if its tag exists and its four distinct, uploaded assets have sizes and SHA-256 metadata. For a rehearsal, select **validate_only**. This exercises the build and release checks even for an already released source. It cannot create a tag or publish assets.
4. A new candidate uses the next available `v<upstream-version>-wsfix.<revision>` tag. The manifest retains the original Windscribe version. The tag identifies the release pipeline commit. The release metadata separately identifies the exact upstream and patch commits.

GitHub can delay scheduled runs and can deactivate a public repository's schedule after 60 days of inactivity. Check the latest scheduled run and workflow state in Actions if a check is overdue. A maintainer can re-enable a disabled workflow there. [GitHub schedule reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Build and verification gates

| Stage | What must pass |
| --- | --- |
| Prepare | Check out the detected upstream SHA in a disposable workspace. Stop on unreviewed dependency or lockfile changes. Confirm reviewed messaging architecture, security-sensitive inputs, submodule origin and exact uBO commit. Apply reviewed compatible overlays. If an independent upstream implementation appears to resolve tab fan-out, run the trusted transport probe against the installed dependency. Ambiguous or failing behavior requires review. |
| Obtain public build data | Fetch fresh free and Pro Chrome server lists from Windscribe's official asset CDN or its approved fallback. Validate their timestamps and agreement after reducing them to location and group IDs, country, time zone and coordinates. An unavailable or inconsistent feed stops the build. |
| Install and audit | Use the frozen dependency lockfile in a constrained container with lifecycle scripts disabled. Yarn’s exit status, advisory rows and summary counts must agree. A missing or incomplete audit, or any critical finding, blocks publication. Counts include the full dependency tree. High-severity advisory identifiers are disclosed in the build information. |
| Build and test | Run Redux and build-location regressions, simulated large-tab tests, lint, TypeScript checks and a production build with network access disabled. Check generated privacy scripts, compiled API and fallback hosts, manifest permissions and filtering resources. The temporary production configuration contains public values only. |
| Browser smoke | Use disposable offline Chrome for Testing 131 and 159 profiles. Verify the newer browser archive against its pinned SHA-256 before extraction and assert each browser version at runtime. Check the production Redux state and enabled filtering rulesets, stop the MV3 worker and verify that a subsequent state request wakes it. |
| Package and publish | Package the complete extension and licenses. Verify the current Actions artifact's identity, run, commit and SHA-256, the inner ZIP and its checksum, manifest and metadata. Only the authorized publisher may create a fresh tag and draft. It verifies each uploaded asset's digest before publishing the prerelease. |

The complete release controls have a separate digest in candidate provenance. Changes to documentation or the publisher alone do not warrant another extension download. When a change outside the overlays alters the extension itself, for example a new build image, production API configuration or location transformation, increment `BUILD_RECIPE_REVISION` in `automation/common.py`. This changes the release fingerprint.

The build runs with read access. The write-capable job is restricted to the canonical repository, organization and release branch. Its identity gate uses numeric GitHub IDs, which survive renames. A transfer to another owner requires an explicit review. Action revisions and container images are pinned. The publisher executes trusted controls and treats the candidate as data.

Every published version has four assets. `windscribe-community.zip` contains `manifest.json` at the archive root. `SHA256SUMS` covers the ZIP. `BUILD-INFO.json` records source, patches, pipeline, audit and test evidence. `CHANGELOG.md` links the upstream changes, build run and installation guide. Existing tags and assets are retained, including older releases whose embedded provenance links use the repository name at the time of publication.

## Runtime overlays

Preparation applies every entry of SOURCE_OVERLAYS in both Redux integration modes. This includes worker hydration, bounded offscreen probes, proxy authentication, API timer cleanup and shortcut throttling. It checks the pinned uBlock resource and re-embeds the changed function in every reviewed readable Chromium ruleset which contains it. The build checks the installed Redux initial-state callback before compiling. Changed code or a changed bundle inventory requires review. The runtime patch files and the embedding code contribute to the release fingerprint. [Runtime investigation](runtime-errors.md)

The browser suite tests the blocker and TradingView scriptlet, tab discard and closure, worker wake, missing offscreen document recovery, proxy 407 authentication, stalled and rejected probes, IP fallback, allowlist behavior, switching, disconnect and reconnect. Three HTTPS loopback routes return distinct documentation IPs. Only a temporary fixture certificate is trusted in the isolated browser. BUILD-INFO.json records the Redux transport counts.

### Dependency exposure and reproducibility

The wsfix.2 release recorded 0 critical, 345 high, 204 moderate and 69 low occurrences across 85 high advisory IDs. A December 12 rerun of its lock returned 0 critical, 355 high, 219 moderate and 69 low across 88 high IDs. The new frozen lock returned **0 critical, 336 high, 205 moderate and 55 low** across **80 high IDs** in the local audit. Consult each release's BUILD-INFO.json for the hosted counts and full list. Registry results change over time.

| Area | Assessment |
| --- | --- |
| Browser detection | Updated ua-parser-js 1.0.32 to 1.0.33 for [GHSA-fhg7-m89q-25r3](https://github.com/advisories/GHSA-fhg7-m89q-25r3). Checked parsing of a Chromium user agent. |
| Newsfeed | Updated DOMPurify 3.4.2 to 3.5.0 for [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j). The newsfeed uses the HTML profile, forbids forms and does not request SAFE_FOR_TEMPLATES. |
| Background | Keyboard shortcuts now import the existing lodash.throttle module. This removes the full Lodash template engine from the shipped worker. [GHSA-r5fr-rjxr-66jc](https://github.com/advisories/GHSA-r5fr-rjxr-66jc) still appears in the tooling graph. |
| Remaining runtime review | Comparing the names of modules in the local webpack chunks against the high list left Zod 3.23.8, used for migration and settings validation. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) concerns oversized constrained collections. The reviewed arrays lack the affected size constraints. No demonstrated exploit here. Moving to 4.6.6 or later requires a separate compatibility review. |
| Build and development | Pinned cross-spawn 7.1.1 and websocket-driver 0.8.3. Verified a process launch and a loopback SockJS exchange. See [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) and [GHSA-mxfr-rg9v-vp3c](https://github.com/advisories/GHSA-mxfr-rg9v-vp3c). Remaining examples include webpack-dev-middleware [GHSA-wr3j-pwj9-hqq6](https://github.com/advisories/GHSA-wr3j-pwj9-hqq6) and [GHSA-g84c-rxfj-3j2c](https://github.com/advisories/GHSA-g84c-rxfj-3j2c). |

The module comparison is a scope check. It cannot prove reachability, cover every copied asset or establish overall security. CI checks the full dependency graph, blocks critical or incomplete results, and records the public location input digest. Rebuilding requires the same sanitized location input, exact source and mirror revisions, overlays, compiler and frozen lock. Live location feeds and audit reports may change. The ZIP uses sorted entries and fixed timestamps. The published checksum applies to the actual hosted ZIP.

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
