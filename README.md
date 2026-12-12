# Windscribe for large Vivaldi sessions

[![Community release checks](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml/badge.svg?branch=public)](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml)

NullRoute-Lab maintains an unofficial performance fork of Windscribe's Manifest V3 browser extension. A small change to Redux messaging removes work that grew with every open tab. The primary use case is a large Vivaldi session on Linux. The extension provides an HTTPS browser proxy, privacy controls and Windscribe's integration of uBlock Origin Lite. NullRoute-Lab operates independently, without Windscribe affiliation, endorsement or official support.

**Looking for the extension?** Get `windscribe-community.zip` from a community release. GitHub's “Source code” downloads contain the development tree. Automated builds are unsigned **prereleases** and need a manual connection and privacy check before use. [Community releases](https://github.com/NullRoute-Lab/browser-extension-mv3/releases) · [Official upstream](https://github.com/Windscribe/browser-extension-mv3) · [Upstream performance PR #8](https://github.com/Windscribe/browser-extension-mv3/pull/8)

[Installation in Vivaldi](#install-in-vivaldi) · [Chrome and Chromium](#install-in-chrome-and-other-chromium-browsers) · [Updates and rollback](#update-an-existing-unpacked-installation) · [Performance investigation](#why-this-project-exists) · [Release automation](#how-community-releases-are-built) · [Troubleshooting](#troubleshooting)

## December 2026 update

**[v4.3.1-wsfix.3](https://github.com/NullRoute-Lab/browser-extension-mv3/releases/tag/v4.3.1-wsfix.3)** preserves the large-tab fix and bounds the offscreen proxy authentication request. A stalled worker or a lost message can no longer prevent the IP checks from starting indefinitely. The extension restricts proxy credentials to recognized active route hosts. No permissions were added.

Chrome and Edge both distributed 4.3.2 by December 12. Neither signed package's source revision was available on the official MV3 repository. Both still broadcast Redux updates to every tab. The community manifest stays at **4.3.1**. [Store package comparison and source decision](docs/community-releases.md#december-12-2026-source-decision) · [Offscreen investigation and test results](docs/runtime-errors.md)

## Install in Vivaldi

1. Open the [NullRoute-Lab Releases page](https://github.com/NullRoute-Lab/browser-extension-mv3/releases). Choose a tag compatible with your browser and read its changelog, audit results and known limitations. In `v4.3.1-wsfix.1`, **4.3.1** identifies Windscribe's upstream version and **wsfix.1** identifies the first community revision for that version. The 4.3.1 manifest requires Chromium 122 or later. In Vivaldi, `vivaldi://about` shows your Chromium version.
2. Under **Assets**, download `windscribe-community.zip` and `SHA256SUMS` into the same new folder. Also download `BUILD-INFO.json` and `CHANGELOG.md` if you want a local record of the build.
3. Verify the ZIP before extracting it. On Linux, open a terminal in the download folder and run:

   ```sh
   sha256sum --check SHA256SUMS
   ```

   Continue only if the output says `windscribe-community.zip: OK`. On macOS use `shasum -a 256 -c SHA256SUMS`. On Windows use `Get-FileHash -Algorithm SHA256 .\windscribe-community.zip` in PowerShell and compare the full hash with the ZIP entry in `SHA256SUMS`. A matching checksum detects corruption relative to that release. The checksum and ZIP come from the same publisher.
4. Extract the ZIP into a **new, permanent directory** your browser can read. The folder you will select should directly contain `manifest.json`, `popup.html` and the bundled program files. Use your file manager, or run this first-install example from the download folder on Linux:

   ```sh
   install_root="$HOME/.local/share/nullroute-lab"
   mkdir -p -- "$install_root" &&
     mkdir -- "$install_root/windscribe" &&
     unzip -q windscribe-community.zip -d "$install_root/windscribe"
   ```

   If the last directory already exists, use the [update procedure](#update-an-existing-unpacked-installation). On Bluefin and other Fedora Atomic systems, a directory under your home is sufficient. Use a location visible to your browser's file chooser, including for Flatpak. You can keep your current Vivaldi package.
5. For a first trial, use a separate Vivaldi profile created from the profile menu. Enter `vivaldi://extensions` in its address bar and enable **Developer mode**. If this profile already has the official Windscribe extension, disconnect it and turn its toggle **off**. Keep the extension installed so its data and settings remain available.
6. Click **Load unpacked**, then select the extracted directory containing `manifest.json`. Leave the directory in place. In the example above it is `~/.local/share/nullroute-lab/windscribe`. Record the extension ID shown on its card and the absolute directory you selected.
7. Open the extension from the Extensions menu or toolbar and sign in with your own legitimate Windscribe account. A different extension ID has independent storage and sign-in, including when both the official and community editions are installed.
8. Review the proxy allowlist, filtering, WebRTC and fingerprinting settings you use. To check routing, note the public IP reported by a trusted IP-check service in a regular, non-allowlisted tab while disconnected. Select a Windscribe location, connect and refresh the same page. Check that the observed exit IP and location are consistent with the chosen route. Check disconnect/reconnect and repeat after a normal restart before depending on the build. [Vivaldi extension controls](https://help.vivaldi.com/desktop/appearance-customization/extensions/)

## Install in Chrome and other Chromium browsers

1. Choose a compatible community prerelease. Download its ZIP and checksum, verify the hash and extract into a permanent folder using steps 1–4 above. Try a separate profile first. [Community releases](https://github.com/NullRoute-Lab/browser-extension-mv3/releases)
2. In Google Chrome open `chrome://extensions`. Other Chromium browsers may redirect that address to their own Extensions page. Turn on **Developer mode**, disconnect and disable any installed official Windscribe extension in that profile, then click **Load unpacked**. Select the folder with `manifest.json`.
3. Record the ID and folder, open the community extension, sign in and review privacy settings. Compare the browser's observed direct and connected routes as in step 8 above. A managed browser may restrict loading unpacked extensions. [Chrome's unpacked-extension guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

| Browser | Evidence for this fork |
| --- | --- |
| Vivaldi on Linux | The original patched build was tested in native Vivaldi with a restored session, a signed-in connection and a normal restart. Each downloadable prerelease needs its own checks. |
| Chrome for Testing | The wsfix.3 candidate passed offline tests on 131.0.6778.85 and 159.0.8154.59, including the popup, filtering, worker restart and authenticated loopback proxies. |
| Desktop Google Chrome and other compatible Chromium browsers | Expected where the manifest requirements and extension APIs are supported. Signed-in behavior across Chrome Stable, Edge and other Chromium distributions has not been independently verified here. |
| Firefox | The published ZIP targets Chromium. This fork does not distribute a tested Firefox build. |

## Update an existing unpacked installation

**GitHub prepares new downloads. Installing an update is a separate, manual step.** An unpacked extension reads its program files from a local folder outside the Chrome Web Store update service. Sign in to GitHub and select **Watch → Custom → Releases** on this repository to receive notifications instead of checking every day. [Release notifications](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications#configuring-your-watch-settings-for-an-individual-repository)

1. In Vivaldi (`vivaldi://extensions`) or Chrome (`chrome://extensions`), record the current community extension ID, its **exact absolute installation path**, and the release tag. If you installed an earlier community build under a versioned folder, keep that very path for the update. Leave the browser's profile and extension storage alone.
2. Download the new release assets into a fresh download folder. Check `SHA256SUMS` as above and read the changelog, build information and known limitations. Extract into an empty staging folder. When practical, load that candidate in a separate profile and check sign-in, routing and privacy before replacing the working copy.
3. Disconnect and **quit the browser normally**, including any background instance using this installation. Close the test profile too. In your file manager, rename the old extension program folder to an unused backup name beside it. Move the complete staged folder into its place, giving it the original folder name. Keep the backup intact. Replacing the complete directory prevents obsolete files from surviving an upgrade.
4. Restart the browser with the **same profile**. If needed, click **Reload** on the existing community extension card. Confirm the same ID and expected version. Two community revisions may display the same upstream version, so retain the tag and matching build information. Check settings and authentication, then repeat the connection, WebRTC and filtering checks. Leave the backup in place until you are satisfied.
5. **If validation fails**, quit the browser normally. Move the candidate program folder to a fresh unused name. Move the saved original program folder back to its exact previous absolute path, then restart and check the ID and route. This restores program files only. It cannot reverse an account change or a storage migration performed by the new version.

Chromium derives an unpacked extension's ID from its manifest public key when present, or otherwise from its path. Moving the program to a different permanent folder or changing its manifest identity can result in a new ID. The browser will then see a separate extension with separate settings and authentication. Keeping both the path and original manifest identity offers the best chance of retaining access. Existing sessions can also expire independently. Leave release manifests and browser storage as supplied. [Chrome manifest identity](https://developer.chrome.com/docs/extensions/reference/manifest/key)

### Staged atomic updates on Linux

If a local update was prepared with a verified directory-exchange helper, keep the separate program-only backup. Run the helper's `verify` command before activation. At a convenient time, pause sensitive requests, run its `update` command, then immediately click **Reload** once on the existing extension card. A full browser restart is normally unnecessary. Reload can briefly interrupt the proxy. Check the ID, preferences, connection and exit route before resuming activity. For rollback, run the same helper with `rollback` and reload the same card once. Do not remove the extension or clear browser data. The helper is specific to one installation and stays outside the release ZIP.

### Linux terminal alternative for replacing the program directory

For Vivaldi or Chrome, first complete steps 1–2 above and quit the browser. Run the following from the verified download folder. Set **installed** to the actual directory recorded in step 1. Use this example only for a normal, dedicated extension folder on a writable filesystem.

```bash
(
  set -eu
  installed="$HOME/.local/share/nullroute-lab/windscribe"
  test -f "$installed/manifest.json"
  test ! -L "$installed"
  sha256sum --check SHA256SUMS

  # Make a private, unique sibling directory on the same filesystem.
  swap_dir=$(mktemp -d -- "$(dirname -- "$installed")/.windscribe-update.XXXXXXXX")
  mkdir -- "$swap_dir/candidate"
  unzip -q windscribe-community.zip -d "$swap_dir/candidate"
  test -f "$swap_dir/candidate/manifest.json"
  printf 'Keep this backup path for rollback: %s\n' "$swap_dir/previous"

  mv -T -- "$installed" "$swap_dir/previous"
  if ! mv -T -- "$swap_dir/candidate" "$installed"; then
    mv -T -- "$swap_dir/previous" "$installed"
    exit 1
  fi
)
```

Restart and verify as in step 4. For rollback, use step 5 with the printed `previous` backup. The leading dot in the backup's parent folder makes it hidden in most Linux file managers. Use **Show Hidden Files** to find it.

## Why this project exists

The maintainer uses Vivaldi's Workspaces, Tab Stacks and saved sessions to organize thousands of tabs. On a Bluefin/Fedora Atomic desktop running GNOME on Wayland, with a Ryzen 9 7900X3D, RTX 4070 SUPER and 32 GB of RAM, enabling the official Windscribe extension caused severe lag, freezes and instability. The extension worked normally on a separate laptop.

The investigation covered Flatpak versus native RPM, browser and extension conflicts, CPU and memory use, file-descriptor exhaustion, the Manifest V3 service-worker lifecycle, graphics acceleration and Chromium inter-process messaging. Switching to the native Vivaldi RPM did not solve the slowdown once the large session was restored. It returned when Windscribe was enabled. An earlier crash caused by file-descriptor exhaustion was a separate failure.

| Measurement | What it showed |
| --- | --- |
| Original Vivaldi workload, approximately 3,000 tabs | A 45-second trace recorded **18,258 extension-to-tab message channel openings** and approximately **33.6 seconds of aggregate browser-main-thread event time**. The aggregate sums event durations across the trace. |
| Controlled Vivaldi fixture, 1,000 real tabs | Three Redux updates opened **3,000 unnecessary channels before the patch and zero afterward**. This isolates the messaging cost. |
| Restored session with the original patched extension | A signed-in proxy connection routed a test request and survived a normal restart. The maintainer reported improved responsiveness. There was no matched before/after latency benchmark for the whole session. |

These measurements isolate one source of slowdown. Other Windscribe or Vivaldi performance problems need their own investigation. [Original investigation and test results](https://github.com/Windscribe/browser-extension-mv3/pull/8)

### How the fix works

The service worker owns Windscribe's Redux state. The popup and debug-log page receive their initial state and later changes through extension runtime messages. The pinned `webext-redux` wrapper also queried the list of tabs and sent a copy to every tab. Windscribe's content scripts had no Redux subscribers to receive those copies. With *T* tabs and *U* state updates, the redundant loop attempted *T × U* deliveries just for those updates.

The patch removes the tab query and per-tab send inside that state broadcast. It preserves runtime broadcasts, state fetches, action dispatch and unrelated messages to tabs. Regression tests exercise both extension pages, no-op updates and worker recreation. If upstream later adds a content-script subscriber, removing the loop without reviewing the transport could leave that subscriber with stale state. [Performance patch](https://github.com/NullRoute-Lab/browser-extension-mv3/commit/7d3beadc3ae7414f93b0f477c1b408e770899216) · [Transport tests](automation/fixtures/tests/unit/reduxBroadcast.test.cjs)

## How community releases are built

On GitHub Actions, the `public` branch schedules a check every **Monday at 04:31 UTC**. Maintainers can also start a manual run. The workflow reads the official branch and numeric tags, checks that package and manifest versions agree, and picks an exact upstream commit. Fingerprints cover relevant source and the reviewed patch set, so a source change can matter even under the same version. A normal check skips an already published match. GitHub can delay scheduled runs or disable schedules after repository inactivity. [Workflow and run history](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml)

For a new candidate, the pipeline:

1. Checks out the selected upstream revision and checks compatibility with the reviewed performance fix, permission baseline and pinned uBlock Origin Lite integration. A candidate that appears to implement an equivalent transport must pass its behavioral tests.
2. Obtains fresh public Windscribe location metadata for the generated privacy scripts. CI needs no Windscribe login, account-specific export or personal browser data.
3. Installs locked dependencies, audits them, then builds and tests offline in isolation. Checks include the extension-page regression suite, simulated workloads up to 3,000 tabs, lint, TypeScript, generated assets, production API configuration, manifest permissions and filtering resources. Offline Chrome 131 and 159 profiles load the finished extension, stop and wake its MV3 worker and exercise three synthetic proxy routes.
4. Gives a separate publishing job the verified artifact. A new tag and prerelease identify the upstream version and community revision. **Assets** includes the ready-to-extract ZIP, SHA256SUMS, BUILD-INFO.json and CHANGELOG.md. The release identifies the exact source and patch revisions and links to the Actions run.

An incompatible change or a failed required check blocks publication. The previous release stays available for download. Maintainers review failures before changing an overlay or security baseline. [Release controls and maintenance guide](docs/community-releases.md)

### Security and manual validation

The extension can control the browser proxy and has broad host permissions for filtering and privacy features. An HTTPS browser proxy routes eligible browser requests, subject to allowlists and browser behavior. A system-wide VPN operates at the OS networking layer and can cover other applications. Test each route and privacy feature relevant to your use.

The December 12 candidate audit reported 0 critical and 336 high occurrences across 80 high advisory IDs. The report includes development tools. Zod remains in compiled code and needs separate compatibility review. The candidate updates the browser parser and newsfeed sanitizer, removes the full Lodash bundle from the service worker and updates two tool dependencies. A clean critical count cannot establish safety. See the [exposure review](docs/community-releases.md#dependency-exposure-and-reproducibility) and the release's BUILD-INFO.json.

Every automated build is a prerelease because CI runs without user credentials. In a test profile, verify sign-in, exit location, disconnect/reconnect, WebRTC exposure, allowlist behavior, filtering on a controlled test page and the privacy settings you depend on. Repeat after restarting the browser. A successful offline smoke test or IP check cannot establish complete leak protection.

## Troubleshooting

An address-space warning for `nosslscribe.com` in `offscreenHub.html` concerns the extension's authentication probe. The browser may still report that failure. Check whether the subsequent IP verification succeeded and confirm the actual route. Do not disable browser security controls. [Evidence, limits and diagnostics](docs/runtime-errors.md#offscreen-network-errors-and-ip-checks)

A TradingView `Failed to fetch` stack can point at uBlock Lite's generated main-world bundle. The community runtime fix preserves native fetch failures and handles cancellation when a request matches the filter. It also handles a closed port during popup initialization. The first state request wakes the MV3 worker. An inactive worker between events is normal. [Evidence, reproduction steps and limits](docs/runtime-errors.md)


| Symptom | What to check |
| --- | --- |
| Blank popup or loader never finishes | Check that you selected the extracted program directory and that your Chromium version meets the manifest minimum. On the Extensions page open **Errors**, reload the card and reopen the popup. An idle MV3 worker is normal. Reproduce in a separate profile before changing a working installation. |
| Proxy will not connect or the exit IP is unexpected | Check the selected location, allowlist and whether another extension or browser policy controls the proxy. Disconnect and disable competing proxy extensions one at a time. Retest the same regular browser tab. |
| Signed out after updating | Compare the extension ID, browser profile and absolute program path with your records. A new ID uses separate storage. Restore the original path or roll back before attempting a fresh sign-in. With the expected ID, sign in normally and complete any account verification inside the extension. If sign-in still fails, test the same account on Windscribe’s official site to distinguish an account problem from an extension problem. |
| An older build works and the candidate fails | Follow the [rollback procedure](#update-an-existing-unpacked-installation), retain both program folders and record the failing tag. For immediate use of the official extension, disconnect and disable the community card, re-enable the still-installed official card, then check settings and routing. |
| No new release after an upstream change | Check the detection job for an existing release match. If a job failed, open its first failing step. Incompatible patches, changed permissions or filtering components, stale public location data and dependency audit failures require review. Use the previous working release while the failure is investigated. [Actions runs](https://github.com/NullRoute-Lab/browser-extension-mv3/actions/workflows/community-patch-release.yml) |

For a reproducible issue, include the community tag, OS, browser and Chromium versions, approximate tab count, expected result, actual result and minimal steps with test tabs. For a build failure include the public Actions run link. Omit personal browsing URLs, IPs, home paths, credentials, session identifiers and profile contents. Inspect and redact individual error messages before posting them. [Report a fork issue](https://github.com/NullRoute-Lab/browser-extension-mv3/issues)

## Development and attribution

The `public` branch holds the community release controls. The performance branch tracks the change proposed upstream. To work on release logic, clone the canonical repository and run its standalone Python tests. For extension development, consult the upstream build prerequisites and read the submodule notes before updating uBlock Origin Lite.

```sh
git clone https://github.com/NullRoute-Lab/browser-extension-mv3.git
cd browser-extension-mv3
python3 -m unittest discover -s automation/tests -v
```

[Maintainer guide](docs/community-releases.md) · [Architecture and developer documentation](docs/README.md) · [Extension build system](docs/build-system.md) · [uBlock Origin Lite integration](docs/ubo-lite-mirror.md) · [Feature branch](https://github.com/NullRoute-Lab/browser-extension-mv3/tree/fix/redux-tab-broadcast)

Windscribe and its contributors maintain the upstream extension. The repository retains the upstream MIT license and copyright notice. uBlock Origin Lite and bundled third-party components retain their respective licenses and notices. [Repository license](LICENSE) · [Windscribe's uBlock Origin Lite source](https://github.com/Windscribe/ubo-lite)
