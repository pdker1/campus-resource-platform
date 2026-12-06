-- Synthetic records for the two private schemas prepared by verify-backup-restore.cjs.
START TRANSACTION;
USE restore_m1;
INSERT INTO department(id,name) VALUES (60,'恢复演练院系');
INSERT INTO campus(id,name) VALUES (1,'恢复演练校区');
INSERT INTO building(id,campus_id,name) VALUES (1,1,'演练楼');
INSERT INTO building_floor(id,building_id,floor_label) VALUES (1,1,'1F');
INSERT INTO login_account(id,account_type,login_name,email,password_hash,must_change_password)
VALUES (61,'STUDENT','restore-student','restore@example.invalid',@fixture_hash,0);
INSERT INTO student_profile(id,account_id,name,department_id) VALUES (62,61,'恢复演练学生',60);
INSERT INTO classroom_applicant(account_id,eligible) VALUES (61,1);
INSERT INTO study_room(id,name,room_type,building_floor_id,location_description,open_hour,close_hour,classroom_booking_enabled)
VALUES (71,'恢复演练教室','PUBLIC',1,'演练楼一层',0,24,1);
INSERT INTO seat(id,study_room_id,seat_code,row_no,column_no,has_power) VALUES (72,71,'A101',1,1,1);
INSERT INTO reservation(id,student_id,study_room_id,seat_id,usage_date,start_at,end_at,status,signed_at,sign_in_source,request_key_hash,request_payload_hash)
VALUES (73,62,71,72,'2026-01-20','2026-01-20 01:00:00','2026-01-20 03:00:00','COMPLETED',
        '2026-01-20 01:00:00','MANUAL',UNHEX(SHA2('synthetic-key',256)),UNHEX(SHA2('synthetic-parameters',256)));
USE fudan_workflow_restore;
SET @start_ms=UNIX_TIMESTAMP('2026-01-20 04:00:00')*1000;
INSERT INTO workflow_classroom_application(application_id,room_id,room_name,purpose,applicant_account_id,applicant_name,
    idempotency_key,request_hash,start_at,end_at,submitted_at,deadline_at,status,result_code,created_at,updated_at)
VALUES (@application_id,71,'恢复演练教室','恢复点内的整室申请',61,'恢复演练学生',
        UUID(),SHA2('synthetic-M2',256),@start_ms,@start_ms+3600000,@start_ms-7200000,@start_ms-3600000,'EXPIRED','DEADLINE_EXCEEDED',@start_ms-7200000,@start_ms-3600000);
INSERT INTO workflow_classroom_event(application_id,event_key,event_type,actor_account_id,actor_name,result_code,occurred_at)
VALUES (@application_id,'CREATE','SUBMITTED',61,'恢复演练学生','SUBMITTED',@start_ms-7200000),
       (@application_id,'EXPIRED','EXPIRED',NULL,'SYSTEM','DEADLINE_EXCEEDED',@start_ms-3600000);
INSERT INTO workflow_repair_order(work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,flow_version,created_at,updated_at)
VALUES (@order_id,71,'恢复点内的灯具工单','演练楼灯具检修',61,'恢复演练学生',UUID(),SHA2('synthetic-M3',256),'CREATED','DISPATCH_V1',@start_ms,@start_ms);
INSERT INTO workflow_repair_event(work_order_id,event_key,event_type,actor_account_id,actor_name,result_code,occurred_at,recorded_at)
VALUES (@order_id,'CREATED','CREATED',61,'恢复演练学生','CREATED',@start_ms,@start_ms);
COMMIT;
