"""Read-only check of this repository's Spring annotations against the API baseline.

This checks method/path coverage, not DTOs, permissions or runtime behavior.
"""
from collections import Counter
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
API_DOCUMENTS = tuple('docs/design/' + name for name in (
    '公共层/账号与管理API.md',
    '公共层/空间与座位API.md',
    '公共层/通知与审计API.md',
    'M1座位/预约与签到API.md',
    'M1座位/违约与统计API.md',
    'M2整室/整室资格与占用API.md',
    'M3报修/派单候选API.md',
))
CONTROLLERS = 'server/src/main/java/com/fudan/reservation/controller/'
CHANGED_MAPPINGS = 'CHECK: M1 API identifiers or mappings changed.'


def documented_routes(text):
    return re.findall(r'^\|\s*([ARBVNLTSC]\d{2})\s*\|\s*(GET|POST|PUT|PATCH|DELETE)\s+([^\s|]+)', text, re.M)


def implemented_routes(source):
    # Only class-level prefixes used in this project; /error is infrastructure.
    class_header = source.split('public class', 1)[0]
    prefix = re.search(r'@RequestMapping\("([^"]+)"\)', class_header)
    if not prefix or not prefix.group(1).startswith('/api/v1'):
        return
    for method, arguments in re.findall(r'@(Get|Post|Put|Patch|Delete)Mapping(?:\(([^)]*)\))?', source):
        paths = re.findall(r'"(/[^"\s]*)"', arguments)
        yield method.upper(), prefix.group(1) + (paths[0] if paths else '')


def main():
    baseline = [row for name in API_DOCUMENTS for row in documented_routes((ROOT / name).read_text(encoding='utf-8'))]
    expected = Counter((method, '/api/v1' + path) for _, method, path in baseline)
    actual = Counter(route for file in (ROOT / CONTROLLERS).rglob('*.java')
                     for route in implemented_routes(file.read_text(encoding='utf-8')))
    problems = []
    if len(baseline) != 71 or len({item[0] for item in baseline}) != 71:
        problems.append('API baseline must have 71 unique identifiers; review the design instead of silently changing the expected count.')
    for key in expected.keys() | actual.keys():
        if expected[key] != 1 or actual[key] != 1:
            problems.append(f'{key[0]} {key[1]}: baseline={expected[key]}, implementation={actual[key]}')
    if problems:
        print('\n'.join(problems))
        return 1
    print(f'PASS: {len(baseline)} documented APIs match {sum(actual.values())} Spring method/path mappings; no missing, extra or duplicate business routes.')
    return 0


def check_changes(before):
    for name, previous in before.items():
        if name in API_DOCUMENTS:
            routes = documented_routes
        elif name.startswith(CONTROLLERS) and name.endswith('.java'):
            routes = implemented_routes
        else:
            continue
        file = ROOT / name
        # A missing API baseline file is itself an input error, even if it was empty.
        if name in API_DOCUMENTS and not file.is_file():
            print(CHANGED_MAPPINGS)
            print(f'API baseline file is missing: {name}')
            return 1
        current = file.read_text(encoding='utf-8') if file.is_file() else ''
        if Counter(routes(previous or '')) != Counter(routes(current)):
            print(CHANGED_MAPPINGS)
            return main()
    print('SKIP: no changed M1 API identifiers or mappings.')
    return 0


if __name__ == '__main__':
    raise SystemExit(check_changes(json.load(sys.stdin.buffer)) if sys.argv[1:] == ['--changed'] else main())
