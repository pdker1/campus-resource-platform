"""Preview/apply the confirmed department additions and math building display rename.

Only targets fudan_reservation. Existing account, student, resource and history IDs are not rewritten.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
from datetime import datetime


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--mysql', default='mysql')
    args = parser.parse_args()
    if not os.environ.get('DB_PASSWORD'):
        parser.error('Set DB_PASSWORD in this process.')
    root = Path(__file__).resolve().parents[1]
    command = [args.mysql, '--host=' + os.environ.get('DB_HOST', '127.0.0.1'),
               '--port=' + os.environ.get('DB_PORT', '3306'), '--user=' + os.environ.get('DB_USERNAME', 'root'),
               '--database=fudan_reservation', '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names']
    environment = dict(os.environ, MYSQL_PWD=os.environ['DB_PASSWORD'])

    def query(sql):
        result = subprocess.run(command, input=sql, text=True, encoding='utf-8', capture_output=True, env=environment)
        if result.returncode:
            raise RuntimeError(result.stderr.strip())
        return result.stdout.strip()

    def rows(sql):
        return [json.loads(line) for line in query(sql).splitlines() if line]

    seed = (root / 'scripts/sql/base-data.sql').read_text(encoding='utf-8')
    values = re.search(r'INSERT INTO department\(name\) VALUES\s*(.*?);', seed, re.S).group(1)
    expected = [name.replace("''", "'") for name in re.findall(r"'((?:[^']|'')*)'", values)]
    if len(expected) != 48 or len(set(expected)) != 48 or any(len(name) > 100 for name in expected):
        raise RuntimeError('Review the confirmed 48-entry dictionary before applying.')

    department_sql = "SELECT JSON_OBJECT('id',id,'name',name) FROM department ORDER BY id;"
    building_sql = "SELECT JSON_OBJECT('id',b.id,'name',b.name,'campus',c.name) FROM building b JOIN campus c ON c.id=b.campus_id WHERE c.name='江湾校区' AND b.name IN ('数学学院教学楼（模拟）','数学学院教学楼') ORDER BY b.id;"
    math_room_sql = "SELECT JSON_OBJECT('id',r.id,'name',r.name,'floorId',r.building_floor_id,'departmentId',r.department_id) FROM study_room r JOIN department d ON d.id=r.department_id WHERE d.name='数学科学学院' ORDER BY r.id;"
    existing = rows(department_sql)
    buildings = rows(building_sql)
    math_rooms = rows(math_room_sql)
    if len(buildings) != 1:
        raise RuntimeError('Expected one math sample building with its old or new name; do not merge building IDs.')
    if not math_rooms:
        raise RuntimeError('Math sample room is missing; inspect the target database before updating.')
    missing = [name for name in expected if name not in {row['name'] for row in existing}]
    needs_rename = buildings[0]['name'] == '数学学院教学楼（模拟）'
    print(json.dumps({'database':'fudan_reservation', 'mode':'apply' if args.apply else 'preview',
                      'currentDepartments':len(existing), 'missingDepartments':len(missing),
                      'renameMathBuilding':needs_rename}, ensure_ascii=False))
    if not args.apply or not missing and not needs_rename:
        return

    snapshot = root / '.run' / ('department-dictionary-before-' + datetime.now().strftime('%Y%m%d-%H%M%S') + '.json')
    snapshot.parent.mkdir(parents=True, exist_ok=True)
    snapshot.write_text(json.dumps({'departments':existing, 'mathBuilding':buildings, 'mathRooms':math_rooms}, ensure_ascii=False, indent=2), encoding='utf-8')
    query((root / 'scripts/sql/migrations/20261106-departments-and-math-name.sql').read_text(encoding='utf-8'))

    updated = rows(department_sql)
    names = {row['name']:row['id'] for row in updated}
    if any(name not in names for name in expected):
        raise RuntimeError('Dictionary verification failed; inspect the snapshot before another update.')
    if any(names.get(row['name']) != row['id'] for row in existing):
        raise RuntimeError('An existing department ID changed unexpectedly; inspect before continuing.')
    after_buildings = rows(building_sql)
    if after_buildings != [dict(buildings[0], name='数学学院教学楼')]:
        raise RuntimeError('Math building ID/name verification failed.')
    if rows(math_room_sql) != math_rooms:
        raise RuntimeError('Math room location or ownership changed unexpectedly.')
    print(json.dumps({'departments':len(updated), 'added':len(missing), 'mathBuildingId':buildings[0]['id'],
                      'existingIdsPreserved':True, 'snapshot':str(snapshot)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
