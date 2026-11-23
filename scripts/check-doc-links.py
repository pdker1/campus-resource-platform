"""Check relative Markdown links and heading anchors across the project, offline."""
from collections import Counter
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote, urlsplit
import re
import subprocess
import unicodedata


ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r'!?\[[^\]]*\]\((?:<([^>]+)>|([^\s()]+))(?:\s+"[^"]*")?\)')


def prose(path):
    fence = None
    for number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        marker = re.match(r'^ {0,3}(`{3,}|~{3,})', line)
        if marker:
            if fence is None:
                fence = marker.group(1)
            elif marker.group(1).startswith(fence):
                fence = None
        elif fence is None:
            yield number, line


@lru_cache(maxsize=None)
def anchors(path):
    result, seen = set(), Counter()
    for _, line in prose(path):
        result.update(re.findall(r'<a\s+(?:name|id)=["\']([^"\']+)["\']', line))
        heading = re.match(r'^#{1,6}\s+(.+?)\s*#*$', line)
        if heading:
            label = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', heading[1]).strip().lower()
            slug = ''.join(c for c in label if c in '-_ ' or unicodedata.category(c)[0] in 'LN').replace(' ', '-')
            ordinal = seen[slug]
            result.add(f'{slug}-{ordinal}' if ordinal else slug)
            seen[slug] += 1
    return result


def main():
    listed = subprocess.check_output(['git', 'ls-files', '-co', '--exclude-standard', '-z', '--', '*.md'], cwd=ROOT)
    pages = sorted({ROOT / n for n in listed.decode('utf-8').split('\0') if n and (ROOT / n).is_file()})
    checked = fragments = 0
    failures = []
    for page in pages:
        for number, line in prose(page):
            for match in LINK.finditer(re.sub(r'`[^`]*`', '', line)):
                target = urlsplit(match[1] or match[2])
                if target.scheme or target.netloc:
                    continue
                dest = (page.parent / unquote(target.path)).resolve() if target.path else page
                fragment = unquote(target.fragment)
                checked += 1
                fragments += bool(fragment)
                if not dest.exists() or (fragment and dest.suffix.lower() == '.md' and fragment not in anchors(dest)):
                    failures.append(f'{page.relative_to(ROOT)}:{number}  {match[0]}')
    for failure in failures:
        print(failure)
    print(f'{len(pages)} Markdown files, {checked} relative links, {fragments} fragments, {len(failures)} errors')
    return int(bool(failures))


if __name__ == '__main__':
    raise SystemExit(main())
