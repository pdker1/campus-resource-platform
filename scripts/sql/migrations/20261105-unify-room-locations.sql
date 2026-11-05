-- Run through migrate-room-locations.py after its preflight; stop the project backend first.
-- MySQL ALTER TABLE commits independently. Transitional CHECK accepts old and new department locations.
SET NAMES utf8mb4;
SET time_zone = '+00:00';
ALTER TABLE study_room DROP CHECK ck_study_room_ownership,
  ADD CONSTRAINT ck_study_room_ownership CHECK (
    (room_type='PUBLIC' AND building_floor_id IS NOT NULL AND department_id IS NULL)
    OR (room_type='DEPARTMENT' AND department_id IS NOT NULL));
START TRANSACTION;
INSERT INTO building(campus_id,name)
SELECT c.id,'计算机学院教学楼（模拟）' FROM campus c WHERE c.name='邯郸校区'
AND NOT EXISTS(SELECT 1 FROM building b WHERE b.campus_id=c.id AND b.name='计算机学院教学楼（模拟）');
INSERT INTO building(campus_id,name)
SELECT c.id,'数学学院教学楼（模拟）' FROM campus c WHERE c.name='江湾校区'
AND NOT EXISTS(SELECT 1 FROM building b WHERE b.campus_id=c.id AND b.name='数学学院教学楼（模拟）');
INSERT INTO building_floor(building_id,floor_label)
SELECT b.id,'2F' FROM building b JOIN campus c ON c.id=b.campus_id
WHERE c.name='邯郸校区' AND b.name='计算机学院教学楼（模拟）'
AND NOT EXISTS(SELECT 1 FROM building_floor f WHERE f.building_id=b.id AND f.floor_label='2F');
INSERT INTO building_floor(building_id,floor_label)
SELECT b.id,'3F' FROM building b JOIN campus c ON c.id=b.campus_id
WHERE c.name='江湾校区' AND b.name='数学学院教学楼（模拟）'
AND NOT EXISTS(SELECT 1 FROM building_floor f WHERE f.building_id=b.id AND f.floor_label='3F');
UPDATE study_room r JOIN department d ON d.id=r.department_id
JOIN campus c ON c.name='邯郸校区'
JOIN building b ON b.campus_id=c.id AND b.name='计算机学院教学楼（模拟）'
JOIN building_floor f ON f.building_id=b.id AND f.floor_label='2F'
SET r.building_floor_id=f.id
WHERE r.room_type='DEPARTMENT' AND r.name='计算机学院 · 求索实验室' AND d.name='计算机科学技术学院' AND r.building_floor_id IS NULL;
UPDATE study_room r JOIN department d ON d.id=r.department_id
JOIN campus c ON c.name='江湾校区'
JOIN building b ON b.campus_id=c.id AND b.name='数学学院教学楼（模拟）'
JOIN building_floor f ON f.building_id=b.id AND f.floor_label='3F'
SET r.building_floor_id=f.id
WHERE r.room_type='DEPARTMENT' AND r.name='数学学院 · 致远自习室' AND d.name='数学科学学院' AND r.building_floor_id IS NULL;
COMMIT;
ALTER TABLE study_room
  MODIFY building_floor_id BIGINT NOT NULL COMMENT '公共及院系空间所属楼层，逻辑关联 building_floor.id',
  DROP CHECK ck_study_room_ownership,
  ADD CONSTRAINT ck_study_room_ownership CHECK (
    (room_type='PUBLIC' AND department_id IS NULL) OR (room_type='DEPARTMENT' AND department_id IS NOT NULL));
