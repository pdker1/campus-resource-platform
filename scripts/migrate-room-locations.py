"""Preview / apply the confirmed two-room location migration in fudan_reservation.

Do not run schema.sql against an existing database. Stop the project backend for --apply.
"""
import argparse
import json
import os
from pathlib import Path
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
    command = [args.mysql, '--host=' + os.environ.get('DB_HOST', '127.0.0.1'), '--port=' + os.environ.get('DB_PORT', '3306'),
               '--user=' + os.environ.get('DB_USERNAME', 'root'), '--database=fudan_reservation',
               '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names']
    environment = dict(os.environ, MYSQL_PWD=os.environ['DB_PASSWORD'])
    def query(sql):
        result = subprocess.run(command, input=sql, text=True, encoding='utf-8', capture_output=True, env=environment)
        if result.returncode:
            raise RuntimeError(result.stderr.strip() + '\nInspect migration state; MySQL DDL is not part of the data transaction. Re-run only after resolving the cause.')
        return result.stdout.strip()
    def rows(sql):
        return [json.loads(line) for line in query(sql).splitlines() if line]
    state = rows("SELECT JSON_OBJECT('id',r.id,'name',r.name,'type',r.room_type,'floorId',r.building_floor_id,'department',d.name,'campus',c.name,'building',b.name,'floor',f.floor_label) FROM study_room r LEFT JOIN department d ON d.id=r.department_id LEFT JOIN building_floor f ON f.id=r.building_floor_id LEFT JOIN building b ON b.id=f.building_id LEFT JOIN campus c ON c.id=b.campus_id ORDER BY r.id;")
    known = {'计算机学院 · 求索实验室': ('计算机科学技术学院','邯郸校区','计算机学院教学楼（模拟）','2F'),
             '数学学院 · 致远自习室': ('数学科学学院','江湾校区','数学学院教学楼（模拟）','3F')}
    for name, expected in known.items():
        found = [row for row in state if row['name'] == name and row['type'] == 'DEPARTMENT' and row['department'] == expected[0]]
        if len(found) != 1:
            raise RuntimeError('Expected one confirmed sample room: ' + name)
        actual_location = tuple(found[0][key] for key in ('campus','building','floor'))
        # The later display-only rename keeps the same math building and floor IDs.
        if name == '数学学院 · 致远自习室' and actual_location[1] == '数学学院教学楼':
            actual_location = (actual_location[0], '数学学院教学楼（模拟）', actual_location[2])
        if found[0]['floorId'] is not None and actual_location != expected[1:]:
            raise RuntimeError('Existing room has another explicit location; no overwrite: ' + name)
    if any(row['floorId'] is None and row['name'] not in known for row in state):
        raise RuntimeError('Another room has no location; confirm its location before migrating.')
    if int(query("SELECT COUNT(*) FROM campus WHERE name IN ('邯郸校区','江湾校区');")) != 2:
        raise RuntimeError('Confirmed campuses are missing.')
    nullable = query("SELECT IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='fudan_reservation' AND TABLE_NAME='study_room' AND COLUMN_NAME='building_floor_id';")
    if nullable == 'NO' and all(row['floorId'] is not None for row in state):
        print('Already migrated; no data or schema changed.')
        return
    print(json.dumps({'database': 'fudan_reservation', 'mode': 'apply' if args.apply else 'preview',
                      'rooms': [row for row in state if row['name'] in known]}, ensure_ascii=False))
    if not args.apply:
        return
    snapshot = root / '.run' / ('room-locations-before-' + datetime.now().strftime('%Y%m%d-%H%M%S') + '.json')
    snapshot.parent.mkdir(parents=True, exist_ok=True)
    snapshot.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
    query((root / 'scripts/sql/migrations/20261105-unify-room-locations.sql').read_text(encoding='utf-8'))
    if int(query('SELECT COUNT(*) FROM study_room WHERE building_floor_id IS NULL;')):
        raise RuntimeError('Incomplete location migration; inspect before restoring the backend.')
    print('Migration complete; existing room/seat/booking IDs preserved. Metadata snapshot: ' + str(snapshot))


if __name__ == '__main__':
    main()
