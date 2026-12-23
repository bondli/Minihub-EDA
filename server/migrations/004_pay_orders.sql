-- 积分充值：扫码支付订单（内置收款页，二维码对应 qr_token）
CREATE TABLE IF NOT EXISTS mh_pay_orders (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(40) NOT NULL,
  user_id BIGINT NOT NULL,
  package_id VARCHAR(32) NOT NULL,
  package_name VARCHAR(64) NOT NULL,
  amount_cents INT NOT NULL,
  points INT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  qr_token CHAR(48) NOT NULL,
  paid_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_pay_order_no (order_no),
  UNIQUE KEY uniq_pay_qr_token (qr_token),
  KEY idx_pay_orders_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
