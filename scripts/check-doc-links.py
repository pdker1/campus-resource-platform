"""Check relative Markdown links and heading anchors across the project, offline."""
from collections import Counter
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote, urlsplit
import json
import re
import subprocess
import sys
import unicodedata


ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r'!?\[[^\]]*\]\((?:<([^>]+)>|([^\s()]+))(?:\s+"[^"]*")?\)')


def prose(text):
    fence = None
    for number, line in enumerate(text.lstrip('\ufeff').splitlines(), 1):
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
    return text_anchors(path.read_text(encoding='utf-8-sig'))


def text_anchors(text):
    result, seen = set(), Counter()
    for _, line in prose(text):
        result.update(re.findall(r'<a\s+(?:name|id)=["\']([^"\']+)["\']', line))
        heading = re.match(r'^#{1,6}\s+(.+?)\s*#*$', line)
        if heading:
            label = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', heading[1]).strip().lower()
            slug = ''.join(c for c in label if c in '-_ ' or unicodedata.category(c)[0] in 'LN').replace(' ', '-')
            ordinal = seen[slug]
            result.add(f'{slug}-{ordinal}' if ordinal else slug)
            seen[slug] += 1
    return result


def relative_links(text):
    for number, line in prose(text):
        for match in LINK.finditer(re.sub(r'`[^`]*`', '', line)):
            target = urlsplit(match[1] or match[2])
            if not target.scheme and not target.netloc:
                yield number, (unquote(target.path), unquote(target.fragment)), match[0]


def check_links(page, links):
    checked = fragments = 0
    failures = []
    for number, (target, fragment), display in links:
        dest = (page.parent / target).resolve() if target else page
        checked += 1
        fragments += bool(fragment)
        if not dest.exists() or (fragment and dest.suffix.lower() == '.md' and fragment not in anchors(dest)):
            failures.append(f'{page.relative_to(ROOT)}:{number}  {display}')
    return checked, fragments, failures


def verify(pages):
    page_count = checked = fragments = 0
    failures = []
    for page, links in pages:
        page_count += 1
        link_count, fragment_count, issues = check_links(page, links)
        checked += link_count
        fragments += fragment_count
        failures.extend(issues)
    for failure in failures:
        print(failure)
    print(f'{page_count} Markdown files, {checked} relative links, {fragments} fragments, {len(failures)} errors')
    return int(bool(failures))


def main():
    listed = subprocess.check_output(['git', 'ls-files', '-co', '--exclude-standard', '-z', '--', '*.md'], cwd=ROOT)
    pages = sorted({ROOT / name for name in listed.decode('utf-8').split('\0') if name and (ROOT / name).is_file()})
    return verify((page, relative_links(page.read_text(encoding='utf-8-sig'))) for page in pages)


def check_changes(before):
    pages = {}
    for name, previous in before.items():
        page = ROOT / name
        if not page.is_file():
            # Remaining Markdown can still reference the deleted or moved page.
            return main()
        current = page.read_text(encoding='utf-8-sig')
        if previous is not None and text_anchors(previous) - text_anchors(current):
            # An incoming reference can be in any Markdown file.
            return main()
        old_links = Counter(target for _, target, _ in relative_links(previous or ''))
        new_links = []
        for reference in relative_links(current):
            target = reference[1]
            if old_links[target]:
                old_links[target] -= 1
            else:
                new_links.append(reference)
        if new_links:
            pages[page] = new_links
    if not pages:
        print('SKIP: no new relative links or removed anchors.')
        return 0
    return verify(pages.items())


if __name__ == '__main__':
    raise SystemExit(check_changes(json.load(sys.stdin.buffer)) if sys.argv[1:] == ['--changed'] else main())
