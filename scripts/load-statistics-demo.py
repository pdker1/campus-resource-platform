"""Optional historical demo data, separate from first-time initialization.

Preview by default; --apply writes one transaction to fudan_reservation only.
Uses Python standard library and the existing mysql CLI; DB_PASSWORD is external.
"""
import argparse
import base64
import hashlib
import json
import os
import secrets
import subprocess
import uuid
from datetime import datetime, time, timedelta, timezone

BEIJING = timezone(timedelta(hours=8))
DATABASE = 'fudan_reservation'
PREFIX = 'DEMO-STATS-'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--mysql', default='mysql')
    args = parser.parse_args()
    if not os.environ.get('DB_PASSWORD'):
        parser.error('Set DB_PASSWORD in the current process.')
    command = [args.mysql, '--host=' + os.environ.get('DB_HOST', '127.0.0.1'),
               '--port=' + os.environ.get('DB_PORT', '3306'),
               '--user=' + os.environ.get('DB_USERNAME', 'root'),
               '--database=' + DATABASE, '--default-character-set=utf8mb4',
               '--batch', '--raw', '--skip-column-names']
    environment = dict(os.environ, MYSQL_PWD=os.environ['DB_PASSWORD'])

    def mysql(sql):
        result = subprocess.run(command, input=sql, text=True, encoding='utf-8',
                                capture_output=True, env=environment)
        if result.returncode:
            # No --force: an error closes the connection and rolls back this batch.
            raise RuntimeError(result.stderr.strip())
        return result.stdout.strip()

    existing = int(mysql("SELECT COUNT(*) FROM login_account WHERE account_type='STUDENT' AND login_name LIKE 'DEMO-STATS-%';"))
    if existing:
        print(json.dumps({'result': 'already_loaded', 'demoAccounts': existing,
                          'message': 'Existing demo data preserved; no inserts or updates.'}, ensure_ascii=False))
        return

    def rows(sql):
        return [json.loads(line) for line in mysql(sql).splitlines() if line]

    departments = rows("SELECT JSON_OBJECT('id',id) FROM department ORDER BY id;")
    rooms = rows("SELECT JSON_OBJECT('id',id,'name',name,'type',room_type,'department',department_id,'open',open_hour,'close',close_hour) FROM study_room WHERE resource_status='ENABLED' ORDER BY id;")
    seats = rows("SELECT JSON_OBJECT('id',s.id,'room',s.study_room_id,'code',s.seat_code) FROM seat s JOIN study_room r ON r.id=s.study_room_id WHERE s.resource_status='ENABLED' AND r.resource_status='ENABLED' ORDER BY s.id;")
    admin = int(mysql("SELECT id FROM login_account WHERE account_type='ADMIN' ORDER BY id LIMIT 1;"))
    if not departments or not rooms or not seats:
        raise RuntimeError('Load confirmed dictionaries and resources first.')
    now = datetime.now(timezone.utc)
    today = now.astimezone(BEIJING).date()
    batch = PREFIX + today.strftime('%Y%m%d')
    first_day = today - timedelta(days=6)

    def instant(day, hour):
        return datetime.combine(day, time(), BEIJING).astimezone(timezone.utc) + timedelta(hours=hour)

    original = rows("SELECT JSON_OBJECT('seat',seat_id,'start',DATE_FORMAT(start_at,'%Y-%m-%dT%H:%i:%s.%f'),'end',DATE_FORMAT(LEAST(end_at,COALESCE(cancelled_at,end_at)),'%Y-%m-%dT%H:%i:%s.%f')) FROM reservation WHERE usage_date >= DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL 6 DAY);")
    occupied = [(item['seat'], datetime.fromisoformat(item['start']).replace(tzinfo=timezone.utc),
                 datetime.fromisoformat(item['end']).replace(tzinfo=timezone.utc)) for item in original]
    people = [{'number': i + 1, 'department': departments[i % len(departments)]['id']} for i in range(30)]
    plans = []
    for d in range(7):
        day = first_day + timedelta(days=d)
        no_shows = [2*d, 2*d+1]  # Each has one violation, below the suspension threshold.
        available = [i for i in range(23) if i not in no_shows]
        available = available[d:] + available[:d]
        used_seats = set()

        def add(person, start, end, kind, signed=True, reuse=None):
            begin, finish = instant(day, start), instant(day, end)
            if finish > now:
                return None  # Never invent completed future facts, including today's data.
            cancelled = None
            if kind == 'STUDENT':
                cancelled = begin - timedelta(minutes=40)
            elif kind == 'NO_SHOW':
                cancelled = begin + timedelta(minutes=15)
            elif kind == 'RESOURCE_DISABLED':
                cancelled = begin + timedelta(minutes=90)
            elif kind == 'QUALIFICATION_DISABLED':
                cancelled = begin + timedelta(minutes=80)
            cutoff = cancelled or finish
            if reuse:
                room, seat = reuse['room'], reuse['seat']
            else:
                eligible = [r for r in rooms if r['open'] <= start and r['close'] >= end and
                            (r['type'] == 'PUBLIC' or r['department'] == people[person]['department'])]
                offset = (len(plans) + d) % max(1, len(eligible))
                eligible = eligible[offset:] + eligible[:offset]
                choices = [(r, s) for r in eligible for s in seats if s['room'] == r['id'] and s['id'] not in used_seats
                           and not any(s['id'] == old_seat and begin < old_end and cutoff > old_start
                                       for old_seat, old_start, old_end in occupied if old_end > old_start)]
                if not choices:
                    raise RuntimeError('No conflict-free eligible historical seat; no writes performed.')
                room, seat = choices[0]
            used_seats.add(seat['id'])
            plan = dict(person=person, day=day, start=begin, end=finish, kind=kind,
                        signed=begin if signed else None, source='AUTO' if reuse else 'MANUAL',
                        cancelled=cancelled, room=room, seat=seat, revoked=kind == 'NO_SHOW' and d in (0, 4) and person == no_shows[0])
            plans.append(plan)
            occupied.append((seat['id'], begin, cutoff))
            return plan

        previous = add(available[0], 9, 11, 'COMPLETED')
        if previous:
            add(available[0], 11, 13, 'COMPLETED', reuse=previous)
        for i in range(1, 17):
            start = [9, 10, 11, 12, 13, 14, 15][(i+d) % 7]
            add(available[i], start, min(start + (3 if i % 3 == 0 else 2), 18), 'COMPLETED')
        add(available[17], 11, 13, 'STUDENT', signed=False)
        add(available[18], 15, 17, 'STUDENT', signed=False)
        add(no_shows[0], 10, 12, 'NO_SHOW', signed=False)
        add(no_shows[1], 14, 16, 'NO_SHOW', signed=False)
        add(available[19], 12, 15, 'RESOURCE_DISABLED')
        add(23+d, 11, 14, 'QUALIFICATION_DISABLED')

    # Verify generated student intervals and the automatic-sign-in predecessor.
    for i, left in enumerate(plans):
        for right in plans[i+1:]:
            if left['person'] == right['person'] and left['start'] < (right['cancelled'] or right['end']) and right['start'] < (left['cancelled'] or left['end']):
                raise RuntimeError('Overlapping generated student reservations; no writes performed.')
    preview = {'batch': batch, 'from': str(first_day), 'to': str(today), 'accounts': len(people),
               'reservations': len(plans), 'completed': sum(p['kind'] == 'COMPLETED' for p in plans),
               'cancelled': sum(p['kind'] != 'COMPLETED' for p in plans),
               'violations': sum(p['kind'] == 'NO_SHOW' for p in plans),
               'revoked': sum(p['revoked'] for p in plans)}
    print(json.dumps(dict(preview, mode='apply' if args.apply else 'preview'), ensure_ascii=False))
    if not args.apply:
        return

    def value(item):
        if item is None: return 'NULL'
        if isinstance(item, int): return str(item)
        if isinstance(item, bytes): return "X'" + item.hex() + "'"
        if isinstance(item, datetime): item = item.strftime('%Y-%m-%d %H:%M:%S.%f')[:-3]
        return "CONVERT(X'" + str(item).encode('utf-8').hex() + "' USING utf8mb4)"

    sql = ["SET NAMES utf8mb4; SET time_zone='+00:00'; START TRANSACTION;"]

    def insert(table, fields, values):
        sql.append('INSERT INTO ' + table + '(' + ','.join(fields.split()) + ') VALUES(' + ','.join(values) + ');')

    def digest(text): return value(hashlib.sha256(text.encode('utf-8')).digest())

    for i, person in enumerate(people):
        salt = secrets.token_bytes(16)
        derived = hashlib.pbkdf2_hmac('sha256', b'fudan123', salt, 600000)
        password = 'pbkdf2-sha256$600000$' + base64.b64encode(salt).decode() + '$' + base64.b64encode(derived).decode()
        disabled = next((p['cancelled'] for p in plans if p['person'] == i and p['kind'] == 'QUALIFICATION_DISABLED'), None)
        created = instant(first_day - timedelta(days=1), 8)
        insert('login_account', 'account_type login_name email password_hash must_change_password credential_version created_at updated_at',
               [value('STUDENT'), value(batch + '-' + str(i+1).zfill(3)), value('stats-demo-' + str(i+1) + '@example.edu'), value(password), '1', '1' if disabled else '0', value(created), value(disabled or created)])
        sql.append('SET @demo_account_' + str(i) + '=LAST_INSERT_ID();')
        insert('student_profile', 'account_id name department_id qualification_status disabled_at created_at updated_at',
               ['@demo_account_' + str(i), value('统计演示学生' + str(i+1).zfill(2)), value(person['department']), value('DISABLED' if disabled else 'ENABLED'), value(disabled), value(created), value(disabled or created)])
        sql.append('SET @demo_student_' + str(i) + '=LAST_INSERT_ID();')

    def audit(action, object_type, object_id, label, at, key):
        insert('operation_log', 'operator_account_id operation_source action_type object_type object_id object_label reason details event_key occurred_at created_at',
               [str(admin), value('ADMIN'), value(action), value(object_type), object_id, value('统计演示历史 · ' + label), value('统计展示用历史样例，非本次真实业务操作'), value(json.dumps({'demoBatch': batch, 'historical': True}, ensure_ascii=False)), digest(key), value(at), value(at)])

    for index, p in enumerate(plans):
        i = p['person']
        key = batch + ':reservation:' + str(index)
        # 次日预约在前一天晚间创建，晚于当日历史座位停用及恢复场景。
        created = instant(p['day'] - timedelta(days=1), 20)
        terminal = p['cancelled'] or p['end']
        canonical = lambda at: at.strftime('%Y-%m-%dT%H:%M:%S.000Z')
        suffix = '","' + str(p['seat']['id']) + '","' + str(p['day']) + '","' + canonical(p['start']) + '","' + canonical(p['end']) + '"]'
        payload = 'UNHEX(SHA2(CONCAT(' + value('["') + ',CAST(@demo_student_' + str(i) + ' AS CHAR),' + value(suffix) + '),256))'
        insert('reservation', 'student_id study_room_id seat_id usage_date start_at end_at status signed_at sign_in_source cancelled_at cancel_reason request_key_hash request_payload_hash created_at updated_at',
               ['@demo_student_' + str(i), value(p['room']['id']), value(p['seat']['id']), value(p['day']), value(p['start']), value(p['end']), value('COMPLETED' if p['kind'] == 'COMPLETED' else 'CANCELLED'), value(p['signed']), value(p['source'] if p['signed'] else None), value(p['cancelled']), value(None if p['kind'] == 'COMPLETED' else p['kind']), digest(str(uuid.uuid5(uuid.NAMESPACE_URL, key))), payload, value(created), value(terminal)])
        sql.append('SET @demo_reservation=LAST_INSERT_ID();')
        if p['kind'] == 'NO_SHOW':
            revoked = terminal + timedelta(minutes=30) if p['revoked'] else None
            insert('violation_record', 'reservation_id student_id occurred_at revoked_at revoked_by_account_id revocation_reason created_at updated_at',
                   ['@demo_reservation', '@demo_student_' + str(i), value(terminal), value(revoked), value(admin if revoked else None), value('统计演示：误判撤销样例' if revoked else None), value(terminal), value(revoked or terminal)])
            if revoked:
                sql.append('SET @demo_violation=LAST_INSERT_ID();')
                audit('REVOKE_VIOLATION', 'VIOLATION', '@demo_violation', '误判撤销', revoked, key + ':revoke')
        if p['kind'] == 'RESOURCE_DISABLED':
            audit('DISABLE_RESOURCE', 'SEAT', value(p['seat']['id']), p['seat']['code'] + '（历史停用后已恢复）', terminal, key + ':disable-seat')
        if p['kind'] == 'QUALIFICATION_DISABLED':
            audit('DISABLE_STUDENT', 'STUDENT', '@demo_student_' + str(i), '统计演示学生' + str(i+1).zfill(2), terminal, key + ':disable-student')
        events = []
        if p['cancelled'] is None or p['cancelled'] >= p['start'] - timedelta(minutes=15):
            events.append(('BEFORE_REMINDER', p['start'] - timedelta(minutes=15)))
        if p['kind'] == 'NO_SHOW':
            events += [('UNSIGNED_REMINDER', p['start'] + timedelta(minutes=10)), ('NO_SHOW_CANCELLED', terminal)]
        elif p['kind'] == 'RESOURCE_DISABLED': events.append(('RESOURCE_CANCELLED', terminal))
        elif p['kind'] == 'QUALIFICATION_DISABLED': events.append(('QUALIFICATION_CANCELLED', terminal))
        for template, at in events:
            insert('mock_email', 'recipient_account_id recipient_email reservation_id template_code subject body event_key occurred_at created_at',
                   ['@demo_account_' + str(i), value('stats-demo-' + str(i+1) + '@example.edu'), '@demo_reservation', value(template), value('统计演示历史 · ' + template), value('【演示历史】' + p['room']['name'] + ' / ' + p['seat']['code'] + '，预约日期 ' + str(p['day']) + '。' + ('原预约已签到，请结束使用。' if template in ('RESOURCE_CANCELLED', 'QUALIFICATION_CANCELLED') else '本条为配套统计历史样例。')), digest(key + ':' + template), value(at), value(at)])
    sql.append('COMMIT;')
    mysql('\n'.join(sql))
    print('Committed statistics demo data. Existing accounts, resources and bookings were not updated; no active slots were created.')


if __name__ == '__main__':
    main()
