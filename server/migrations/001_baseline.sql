-- 基线：与现有 Python 服务端线上表结构对齐（IF NOT EXISTS，幂等）。
CREATE TABLE IF NOT EXISTS mh_users (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  pass_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_sessions (
  token_hash CHAR(64) NOT NULL,
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  last_seen_at DATETIME DEFAULT NULL,
  PRIMARY KEY (token_hash),
  KEY idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES mh_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_projects (
  user_id INT NOT NULL,
  pid VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  board LONGTEXT NOT NULL,
  sch LONGTEXT NOT NULL,
  stats LONGTEXT NULL,
  preview LONGTEXT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, pid),
  KEY idx_projects_updated (user_id, updated_at),
  CONSTRAINT fk_projects_user FOREIGN KEY (user_id) REFERENCES mh_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_chats (
  user_id INT NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  data LONGTEXT NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, project_id),
  CONSTRAINT fk_chats_user FOREIGN KEY (user_id) REFERENCES mh_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_library (
  user_id INT NOT NULL,
  data LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_library_user FOREIGN KEY (user_id) REFERENCES mh_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_pub_projects (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  author VARCHAR(64) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT NULL,
  tags VARCHAR(255) DEFAULT NULL,
  doc LONGTEXT NOT NULL,
  sch LONGTEXT NULL,
  preview LONGTEXT NULL,
  allow_download TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_pub_user_name (user_id, name),
  CONSTRAINT fk_pub_user FOREIGN KEY (user_id) REFERENCES mh_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_pub_gerbers (
  id INT NOT NULL AUTO_INCREMENT,
  project_id INT NOT NULL,
  name VARCHAR(160) NOT NULL,
  size INT NOT NULL DEFAULT 0,
  content LONGTEXT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_pub_gerbers_project (project_id),
  CONSTRAINT fk_pub_gerbers_project FOREIGN KEY (project_id) REFERENCES mh_pub_projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_points_accounts (
  user_id BIGINT NOT NULL PRIMARY KEY,
  balance INT NOT NULL DEFAULT 0,
  total_earned INT NOT NULL DEFAULT 0,
  total_spent INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_points_ledger (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  delta INT NOT NULL,
  balance_after INT NOT NULL,
  type VARCHAR(24) NOT NULL,
  ref_id VARCHAR(128) NULL,
  note VARCHAR(255) NULL,
  created_at DATETIME NOT NULL,
  KEY idx_user_id_id (user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_checkins (
  user_id BIGINT NOT NULL,
  checkin_date DATE NOT NULL,
  streak INT NOT NULL,
  reward INT NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, checkin_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_redeem_codes (
  code_hash CHAR(64) NOT NULL PRIMARY KEY,
  code_hint VARCHAR(64) NULL,
  points INT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'unused',
  used_by BIGINT NULL,
  used_at DATETIME NULL,
  batch VARCHAR(64) NULL,
  expires_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mh_ai_usage (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  model VARCHAR(64) NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  KEY idx_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
