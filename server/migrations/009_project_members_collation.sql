-- 修复 mh_project_members.pid 与 mh_projects.pid 排序规则不一致（老库中成员表建成 utf8mb4_general_ci，而项目表为 utf8mb4_unicode_ci → 关联查询报 ER_CANT_AGGREGATE_2COLLATIONS / Illegal mix of collations）。
-- 以 mh_projects.pid 的实际排序规则为准，把成员表整体转成同一字符集与排序规则（各环境自适应，不写死）。
SET @mh_proj_pid_coll := (SELECT COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mh_projects' AND COLUMN_NAME = 'pid' LIMIT 1);
SET @mh_fix_coll_sql := IF(@mh_proj_pid_coll IS NULL, 'SELECT 1', CONCAT('ALTER TABLE mh_project_members CONVERT TO CHARACTER SET utf8mb4 COLLATE ', @mh_proj_pid_coll));
PREPARE mh_fix_coll_stmt FROM @mh_fix_coll_sql;
EXECUTE mh_fix_coll_stmt;
DEALLOCATE PREPARE mh_fix_coll_stmt;