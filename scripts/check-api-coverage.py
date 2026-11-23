"""Read-only check of this repository's Spring annotations against the API baseline.

This checks method/path coverage, not DTOs, permissions or runtime behavior.
"""
from collections import Counter
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
document = (root / 'docs/design/04.API接口设计.md').read_text(encoding='utf-8')
baseline = re.findall(r'^\|\s*([ARBVNLTSC]\d{2})\s*\|\s*(GET|POST|PUT|PATCH|DELETE)\s+([^\s|]+)', document, re.M)
expected = Counter((method, '/api/v1' + path) for _, method, path in baseline)
actual = Counter()
sources = {}
for file in (root / 'server/src/main/java/com/fudan/reservation/controller').rglob('*.java'):
    source = file.read_text(encoding='utf-8')
    # Only class-level prefixes used in this project; /error is infrastructure.
    class_header = source.split('public class', 1)[0]
    prefix = re.search(r'@RequestMapping\("([^"]+)"\)', class_header)
    if not prefix or not prefix.group(1).startswith('/api/v1'):
        continue
    for method, arguments in re.findall(r'@(Get|Post|Put|Patch|Delete)Mapping(?:\(([^)]*)\))?', source):
        paths = re.findall(r'"(/[^"\s]*)"', arguments)
        key = (method.upper(), prefix.group(1) + (paths[0] if paths else ''))
        actual[key] += 1
        sources[key] = str(file.relative_to(root))
problems = []
if len(baseline) != 68 or len({item[0] for item in baseline}) != 68:
    problems.append('API baseline must have 68 unique identifiers; review the design instead of silently changing the expected count.')
for key in expected.keys() | actual.keys():
    if expected[key] != 1 or actual[key] != 1:
        problems.append(f'{key[0]} {key[1]}: baseline={expected[key]}, implementation={actual[key]}')
if problems:
    print('\n'.join(problems))
    sys.exit(1)
print(f'PASS: {len(baseline)} documented APIs match {sum(actual.values())} Spring method/path mappings; no missing, extra or duplicate business routes.')
