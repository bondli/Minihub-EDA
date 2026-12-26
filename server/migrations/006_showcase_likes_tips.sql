-- 广场点赞 + 激励（打赏）：点赞表、激励流水表
CREATE TABLE IF NOT EXISTS mh_pub_likes (
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (project_id, user_id),
  KEY idx_pub_likes_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_pub_tips (
  id BIGINT NOT NULL AUTO_INCREMENT,
  project_id INT NOT NULL,
  from_user_id INT NOT NULL,
  to_user_id INT NOT NULL,
  amount INT NOT NULL,
  fee INT NOT NULL,
  net INT NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_pub_tips_project (project_id),
  KEY idx_pub_tips_from (from_user_id),
  KEY idx_pub_tips_to (to_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
