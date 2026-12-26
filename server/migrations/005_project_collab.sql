-- 多人协作：项目协作开关 collab / 团队码 team_code / 成员表 mh_project_members
ALTER TABLE mh_projects ADD COLUMN collab TINYINT NOT NULL DEFAULT 0;
ALTER TABLE mh_projects ADD COLUMN team_code VARCHAR(16) NULL;
ALTER TABLE mh_projects ADD UNIQUE KEY uq_projects_pid (pid);
ALTER TABLE mh_projects ADD UNIQUE KEY uq_projects_team (team_code);
CREATE TABLE IF NOT EXISTS mh_project_members (
  pid VARCHAR(64) NOT NULL,
  user_id INT NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'edit',
  joined_at DATETIME NOT NULL,
  PRIMARY KEY (pid, user_id),
  KEY idx_pm_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
