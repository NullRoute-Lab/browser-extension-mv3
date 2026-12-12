#!/usr/bin/env python3
"""Read-only, idempotent upstream and release discovery; no upstream code runs."""
from __future__ import annotations
import base64
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from common import OFFICIAL, is_sha, patch_digest, relevant_fingerprint, version_ok, write_outputs

API = 'https://api.github.com'
MARKER = re.compile(r'<!-- WSFIX-METADATA (\{[^\r\n]*\}) -->')


class GithubRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlsplit(newurl)
        if target.scheme != 'https' or target.hostname != 'api.github.com':
            raise ValueError('GitHub API redirected outside the trusted origin')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = urllib.request.build_opener(GithubRedirects())


def api(path: str):
    req = urllib.request.Request(API + path, headers={
        'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'windscribe-community-release-check',
        **({'Authorization': 'Bearer ' + os.environ['GH_TOKEN']} if os.getenv('GH_TOKEN') else {}),
    })
    with OPENER.open(req, timeout=35) as res:
        return json.load(res)


def pages(path: str, maximum: int = 20):
    out = []
    for page in range(1, maximum + 1):
        result = api(f'{path}{"&" if "?" in path else "?"}per_page=100&page={page}')
        if not isinstance(result, list):
            raise ValueError('unexpected paginated API response')
        out += result
        if len(result) < 100:
            return out
    raise ValueError('pagination limit reached; refusing incomplete release detection')


def file_json(path: str, sha: str):
    response = api(f'/repos/{OFFICIAL}/contents/{path}?ref={sha}')
    if response.get('encoding') != 'base64':
        raise ValueError('unexpected GitHub content encoding')
    return json.loads(base64.b64decode(response['content'], validate=False))


def release_metadata(body: str):
    match = MARKER.search(body or '')
    if not match:
        return None
    try:
        obj = json.loads(match.group(1))
    except (ValueError, TypeError):
        return None
    return obj if isinstance(obj, dict) else None


def released_patch_digest(tag, meta):
    # wsfix.1 used the digest of the entire publisher as its patch identifier.
    # These values come from the reviewed files at its tag, db56e739. Do not
    # derive the replacement from the working tree: a changed overlay must build.
    if (tag == 'v4.3.1-wsfix.1' and meta.get('upstream_sha') == 'cfb29151334e38707d7cfffa3b52fc87c8de3f3f'
            and meta.get('source_fingerprint') == '608de2c197a30e452397113b89c17efa9aa501c43b10450eb4e71cf8617ea319'
            and meta.get('patch_digest') == '348a77eea90627e2340e21f049b3f437a46af2cfd7a393f065292e6013097e08'):
        return 'c451c09cf7927a7b8c8028d823368ebd4e463e2e642ca3b374b1dd33a09936f1'
    return meta.get('patch_digest')


def choose(releases, tags, version, fingerprint, patches):
    max_rev = 0
    already = None
    previous = ''
    pattern = re.compile(r'^v' + re.escape(version) + r'-wsfix\.(\d+)$')
    for tag in tags:
        match = pattern.fullmatch(tag)
        if match:
            max_rev = max(max_rev, int(match.group(1)))
    for release in releases:
        match = pattern.fullmatch(release.get('tag_name', ''))
        if match:
            max_rev = max(max_rev, int(match.group(1)))
        meta = release_metadata(release.get('body', ''))
        assets = release.get('assets', [])
        expected = {'windscribe-community.zip', 'SHA256SUMS', 'CHANGELOG.md', 'BUILD-INFO.json'}
        complete = (release.get('draft') is False and release.get('prerelease') is True
                    and len(assets) == len(expected) and {a.get('name') for a in assets} == expected
                    and all(a.get('size', 0) > 0 and a.get('state') == 'uploaded'
                            and re.fullmatch(r'sha256:[a-f0-9]{64}', a.get('digest') or '') for a in assets)
                    and meta and is_sha(meta.get('upstream_sha', '')))
        if complete and not previous:
            previous = meta['upstream_sha']
        tag = release.get('tag_name', '')
        if (match and tag in tags and complete and meta and meta.get('version') == version
                and meta.get('source_fingerprint') == fingerprint and released_patch_digest(tag, meta) == patches):
            already = release['html_url']
    tag = f'v{version}-wsfix.{max_rev + 1}'
    return {'should_build': 'false' if already else 'true', 'tag': tag,
            'previous_sha': previous, 'existing_url': already or ''}


def version_key(value):
    parts = [int(x) for x in value.split('.')]
    return tuple(parts + [0] * (4 - len(parts)))


def stable_manifest(manifest, version):
    # A store-only rollout or a numeric manifest with a beta display name
    # cannot qualify as a release of stable public source.
    return manifest.get('version') == version and manifest.get('version_name', version) == version


def select_official_candidate(public_sha, public_version, tags):
    """Prefer a stable numeric tag ahead of public only when both manifests agree."""
    selected_sha, selected_version, selected_ref = public_sha, public_version, 'public'
    candidates = []
    for tag in tags:
        name = tag.get('name', '')
        match = re.fullmatch(r'v?(\d+(?:\.\d+){1,3})', name)
        sha = tag.get('commit', {}).get('sha', '')
        if match and version_ok(match.group(1)) and is_sha(sha):
            candidates.append((version_key(match.group(1)), name, match.group(1), sha))
    for _, name, version, sha in sorted(candidates):
        if version_key(version) < version_key(selected_version):
            continue
        if sha == selected_sha:
            if version != selected_version:
                raise ValueError('official tag version disagrees with the selected source: ' + name)
            continue
        package = file_json('package.json', sha)
        manifest = file_json('src/manifest.json', sha)
        if package.get('version') != version or not stable_manifest(manifest, version):
            raise ValueError('official numeric tag disagrees with its package/manifest: ' + name)
        status = api(f'/repos/{OFFICIAL}/compare/{selected_sha}...{sha}').get('status')
        if status in ('ahead', 'identical'):
            selected_sha, selected_version, selected_ref = sha, version, name
        elif status == 'behind' and version_key(version) == version_key(selected_version):
            continue
        else:
            raise ValueError('official tag is not an unambiguous descendant of the selected source: ' + name)
    return selected_sha, selected_version, selected_ref


def main():
    repo = os.environ['GITHUB_REPOSITORY']
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repo):
        raise ValueError('invalid repository name')
    info = api('/repos/' + OFFICIAL)
    if info.get('default_branch') != 'public':
        raise ValueError('upstream default branch changed; manual review required')
    branches = pages('/repos/' + OFFICIAL + '/branches')
    public = next((x for x in branches if x['name'] == 'public'), None)
    if not public:
        raise ValueError('official public branch missing')
    head = public['commit']['sha']
    if not is_sha(head) or api('/repos/' + OFFICIAL + '/commits/public')['sha'] != head:
        raise ValueError('official public branch changed while checking; retry')
    tags = pages('/repos/' + OFFICIAL + '/tags')
    pkg, manifest = file_json('package.json', head), file_json('src/manifest.json', head)
    version = pkg.get('version')
    if not version_ok(version) or not stable_manifest(manifest, version):
        raise ValueError('official package/manifest versions are invalid or disagree')
    head, version, selected_ref = select_official_candidate(head, version, tags)
    tree = api(f'/repos/{OFFICIAL}/git/trees/{head}?recursive=1')
    if tree.get('truncated') or not isinstance(tree.get('tree'), list):
        raise ValueError('official source tree is incomplete')
    fingerprint = relevant_fingerprint(tree['tree'])
    releases = pages('/repos/' + repo + '/releases')
    existing_tags = [tag['name'] for tag in pages('/repos/' + repo + '/tags')]
    patches = patch_digest()
    choice = choose(releases, existing_tags, version, fingerprint, patches)
    values = {'upstream_sha': head, 'version': version, 'source_fingerprint': fingerprint,
              'patch_digest': patches, **choice}
    write_outputs(os.environ['GITHUB_OUTPUT'], values)
    print('Selected official source:', selected_ref, '; commit:', head, '; version:', version)
    print('Official branches:', json.dumps([{'name': x['name'], 'sha': x['commit']['sha']} for x in branches], ensure_ascii=True))
    print('Branches checked:', len(branches), '; tags checked:', len(tags), '; matching source tags:',
          sum(1 for tag in tags if tag.get('commit', {}).get('sha') == head))
    print('Source fingerprint:', fingerprint, '; build needed:', values['should_build'])
    if choice['existing_url']:
        print('Existing complete release:', choice['existing_url'])


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('Upstream/release detection failed safely:', str(exc), file=sys.stderr)
        sys.exit(1)
