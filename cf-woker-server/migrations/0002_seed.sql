-- 0002_seed.sql: seed 4 gói + settings mặc định.
-- Dùng INSERT OR IGNORE để idempotent.

INSERT OR IGNORE INTO plans
(id, code, name, description, price_vnd, duration_days, daily_quota, monthly_quota, rate_limit_per_min, max_api_keys, features, active, sort_order, created_at, updated_at)
VALUES
('plan_trial','trial','Dùng thử','Gói dùng thử 3 ngày',0,3,300,900,30,1,'["300 lượt/ngày","Hỗ trợ cơ bản"]',1,0, (strftime('%s','now')*1000), (strftime('%s','now')*1000)),
('plan_basic','basic','Cơ bản','Gói cơ bản 30 ngày',50000,30,2000,50000,60,1,'["2.000 lượt/ngày","Hỗ trợ Zalo"]',1,1, (strftime('%s','now')*1000), (strftime('%s','now')*1000)),
('plan_pro','pro','Pro','Gói Pro 30 ngày',100000,30,10000,250000,120,2,'["10.000 lượt/ngày","Hỗ trợ ưu tiên"]',1,2, (strftime('%s','now')*1000), (strftime('%s','now')*1000)),
('plan_vip','vip','VIP','Gói VIP 30 ngày',200000,30,50000,1000000,300,3,'["50.000 lượt/ngày","Hỗ trợ VIP"]',1,3, (strftime('%s','now')*1000), (strftime('%s','now')*1000));

INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
('site_name','Captcha SaaS', (strftime('%s','now')*1000)),
('support_contact','', (strftime('%s','now')*1000)),
('announcement','', (strftime('%s','now')*1000)),
('bank_id','MB', (strftime('%s','now')*1000)),
('bank_account_no','', (strftime('%s','now')*1000)),
('bank_account_name','', (strftime('%s','now')*1000)),
('bank_template','compact2', (strftime('%s','now')*1000)),
('registration_enabled','true', (strftime('%s','now')*1000)),
('trial_enabled','true', (strftime('%s','now')*1000)),
('orders_enabled','true', (strftime('%s','now')*1000)),
('order_ttl_minutes','1440', (strftime('%s','now')*1000)),
('sepay_auth_mode','hmac', (strftime('%s','now')*1000)),
('sepay_account_no','', (strftime('%s','now')*1000));
