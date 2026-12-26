-- 广场个人项目管理：项目浏览数（作者本人查看不计，同一浏览者每天对同一项目只计 1 次）
ALTER TABLE mh_pub_projects ADD COLUMN views INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS mh_pub_views (
  project_id INT NOT NULL,
  viewer_id INT NOT NULL,
  day DATE NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (project_id, viewer_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
