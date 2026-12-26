-- 广场发布关联云端源项目：记录发布时选择的项目 id，供「更新到目前项目」定位原项目
ALTER TABLE mh_pub_projects ADD COLUMN source_pid VARCHAR(64) NULL;
