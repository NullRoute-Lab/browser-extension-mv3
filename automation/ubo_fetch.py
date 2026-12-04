"""Re-embed the reviewed scriptlet in the readable Chromium rulesets before webpack."""
from pathlib import Path
import subprocess


def fetch_function(text):
    start = text.index('function preventFetchFn(')
    return text[start:text.index('\nregisterScriptlet(preventFetchFn,', start)]


def rebuild_fetch_scriptlets(ubo):
    resource = ubo / 'chromium/js/resources/prevent-fetch.js'
    before = fetch_function(resource.read_text())
    patch = Path(__file__).with_name('patch-ubo-fetch-abort.diff').resolve()
    subprocess.run(['git', 'apply', '--check', str(patch)], cwd=ubo, check=True)
    subprocess.run(['git', 'apply', str(patch)], cwd=ubo, check=True)
    after = fetch_function(resource.read_text())
    if before == after:
        raise ValueError('prevent-fetch source overlay made no change')

    # The mirror ships the generator output, including the filter lists as
    # compiled hostname/argument tables. Replace only the generator's verbatim
    # function copy. A changed copy or a different inventory requires review.
    copies = []
    for path in (ubo / 'chromium/rulesets/scripting/scriptlet').glob('*/*.js'):
        source = path.read_text()
        if 'function preventFetchFn(' not in source:
            continue
        if source.count(before) != 1 or source.count('function preventFetchFn(') != 1:
            raise ValueError('different embedded prevent-fetch implementation in ' + path.name)
        copies.append((path, source))
    if len(copies) != 20 or not any(p.name == 'ublock-filters.js' for p, _ in copies):
        raise ValueError('pinned Chromium prevent-fetch bundle inventory changed')
    for path, source in copies:
        path.write_text(source.replace(before, after))
