-- 可选登录样例；仅供手动首次装载，不预置预约、违约或处罚历史。
SET NAMES utf8mb4;
SET time_zone = '+00:00';
START TRANSACTION;
INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('STUDENT','2024001001','linzhixia@example.edu','pbkdf2-sha256$600000$cQsIaw+K1m4M7SZnyecYUg==$/BSuCO3rlrh7E9GZDIXwanDArsiAgkDvG1L+zxZpKO4=',1);
INSERT INTO student_profile(account_id,name,department_id) VALUES (LAST_INSERT_ID(),'林知夏',(SELECT id FROM department WHERE name='计算机科学技术学院'));
INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('STUDENT','2024001002','chenyizhou@example.edu','pbkdf2-sha256$600000$Bd3zvxIwnw65RS2puskayw==$49mMAJQZVQQqjt1/PJNRjZvt0O+idIbDEvjfiZLeHRM=',1);
INSERT INTO student_profile(account_id,name,department_id) VALUES (LAST_INSERT_ID(),'陈一舟',(SELECT id FROM department WHERE name='数学科学学院'));
COMMIT;
