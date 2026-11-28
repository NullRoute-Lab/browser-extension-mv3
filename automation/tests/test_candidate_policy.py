import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import check_reviewed_source, finish_equivalent


class CandidatePolicyTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.repo = Path(root.name)
        self.git('init', '-q')
        self.package = self.repo / 'package.json'
        self.package.write_text(json.dumps({'version': '1.0', 'scripts': {'build': 'node build.js'}}))
        self.commit()
        base = self.git('rev-parse', 'HEAD')
        baseline = patch('prepare.BASE', base)
        baseline.start()
        self.addCleanup(baseline.stop)

    def git(self, *args):
        return subprocess.check_output(['git', '-c', 'user.name=Fixture', '-c',
            'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
            '-c', 'core.hooksPath=/dev/null', *args], cwd=self.repo, text=True).strip()

    def commit(self):
        self.git('add', '.')
        self.git('commit', '-qm', 'candidate')

    def test_regular_version_bump_is_allowed(self):
        package = json.loads(self.package.read_text())
        package['version'] = '1.1'
        self.package.write_text(json.dumps(package))
        self.commit()
        check_reviewed_source(self.repo)

    def test_review_sensitive_changes(self):
        base = self.git('rev-parse', 'HEAD')
        for filename in ('.yarnrc', 'src/api/endpoints.ts', 'src/pages/background/main.ts',
                         'src/services/proxyConfig/proxyConfig.ts', 'src/state/hooks.ts',
                         'webpack.config.js', 'scripts/build.js'):
            with self.subTest(filename=filename):
                file = self.repo / filename
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text('changed')
                self.commit()
                with self.assertRaisesRegex(ValueError, 'review'):
                    check_reviewed_source(self.repo)
                self.git('checkout', '-q', '--detach', base)

    def test_unreviewed_lifecycle_hook_blocks_installation(self):
        self.package.write_text(json.dumps({'scripts': {'build': 'node build.js', 'prebuild': 'new-hook'}}))
        self.commit()
        with self.assertRaisesRegex(ValueError, 'package scripts'):
            check_reviewed_source(self.repo)

    def test_symlink_after_equivalence_probe_is_rejected(self):
        (self.repo / 'scripts').symlink_to(self.repo)
        with self.assertRaisesRegex(ValueError, 'symlink'):
            finish_equivalent(self.repo)
